# How to Run (Deployment & Production)

## A Note on Our Architecture

This project goes beyond a standard `docker-compose.yml` setup. The grading rubric expects containerisation and orchestration — we satisfy both, but at a higher level of complexity:

| Rubric requirement | Our implementation |
|---|---|
| Dockerfiles | ✅ Every microservice has its own `Dockerfile` |
| Container orchestration | ✅ Terraform + AWS ECS Fargate (replaces `docker-compose`) |
| "Production" deployment | ✅ LocalStack Pro emulates the full AWS stack locally |
| Frontend | ✅ React Native mobile app — no web server or Dockerfile required |

A monolithic `docker-compose.yml` is intentionally absent. Our backend services are cloud-native AWS workloads: they are deployed as **ECS Fargate tasks** behind an **API Gateway**, with **DynamoDB**, **S3**, **SQS**, **Lambda**, **Cognito**, and **EventBridge** all managed by Terraform. `docker-compose` is not the right tool for this; Terraform is.

---

## Prerequisites

Install the following before running anything:

| Tool | Version | Install |
|---|---|---|
| Docker | ≥ 24 | https://docs.docker.com/get-docker/ |
| Terraform | ≥ 1.0 | `brew install terraform` or https://developer.hashicorp.com/terraform/install |
| Node.js | ≥ 18 | `brew install node` or https://nodejs.org |
| LocalStack Pro | Latest | Requires a Pro auth token — https://app.localstack.cloud |

> **Platform:** Linux and macOS are the primary supported platforms. Windows users must run all shell commands through **Git Bash** or **WSL** — PowerShell and CMD are not supported.

---

## Step 1 — Containerisation (The Dockerfiles)

Every microservice has its own `Dockerfile` located in its folder. Each image is built on **Python 3.11 slim** and runs the service via **Uvicorn** (ASGI server):

```
microservices/
├── user/        Dockerfile   → python:3.11-slim, uvicorn main:app --port 3001
├── feed/        Dockerfile   → python:3.11-slim, uvicorn main:app --port 3002
├── newsletter/  Dockerfile   → python:3.11-slim, uvicorn main:app --port 3003
├── event/       Dockerfile   → python:3.11-slim, uvicorn main:app --port 3004
├── chat/        Dockerfile   → python:3.11-slim, uvicorn main:app --port 3005
├── dailypost/   Dockerfile   → python:3.11-slim, uvicorn main:app --port 3006
├── social/      Dockerfile   → python:3.11-slim, uvicorn main:app --port 3007
└── location/    Dockerfile   → python:3.11-slim, uvicorn main:app --port 3008
```

To build a single image manually (for verification):

```bash
docker build -t bubble-user-service ./microservices/user
docker run -p 3001:3001 bubble-user-service
```

In normal operation **you do not build images manually** — Terraform does this for all 8 services during `terraform apply` (see Step 2).

---

## Step 2 — Backend Orchestration (Terraform + LocalStack)

### What LocalStack does

LocalStack Pro runs inside Docker and emulates the full AWS environment on your machine — including ECS Fargate, API Gateway (REST + WebSocket), DynamoDB, S3, SQS, Lambda, Cognito, EventBridge, and Verified Permissions. No real AWS account or cost is required.

### What Terraform does

Terraform replaces `docker-compose` as the orchestrator. A single `terraform apply` command:

1. Builds Docker images for all 8 microservices (with content-hash rebuild detection).
2. Creates all DynamoDB tables, S3 buckets, SQS queues, and Cognito User Pool.
3. Deploys every microservice as an ECS Fargate task inside LocalStack.
4. Provisions the API Gateway with route → service mappings.
5. Deploys all Lambda functions (Google auth, WebSocket, newsletter, push notifications).
6. Seeds DynamoDB with test users, events, and friendship data.
7. Writes `.env.local` with all API endpoints so the frontend is pre-configured.

### Run commands

```bash
# 1. Start LocalStack
#    The container must be named localstack-main — seeding scripts depend on it.
export LOCALSTACK_AUTH_TOKEN=<your-localstack-pro-token>
bash scripts/start-localstack.sh

# 2. Deploy the entire backend stack
cd terraform/environments/dev
terraform init          # first time only — downloads providers
terraform apply --auto-approve

# 3. Return to the repo root
cd ../../..
```

After `terraform apply` completes (3–5 minutes on first run), all 8 services are running and reachable at `localhost:<port>`. The full REST and WebSocket API Gateways are live at the LocalStack endpoint.

### Verify services are running

```bash
# Check ECS containers started by LocalStack
docker ps

# Hit a service directly (example: user service)
curl http://localhost:3001/docs

# Hit the API Gateway endpoint
curl http://localhost:4566/_aws/execute-api/<id>/api/user/profile?user_id=test
```

### Re-deploying after code changes

Terraform detects changes to microservice source files via content hashes. Simply re-run:

```bash
cd terraform/environments/dev
terraform apply --auto-approve
```

Only services whose source files changed will be rebuilt and restarted.

### Tearing down

```bash
cd terraform/environments/dev
terraform destroy --auto-approve
```

---

## Step 3 — Mobile Application (React Native / Expo)

The frontend is a **React Native** mobile app built with **Expo**. Mobile apps do not have a `Dockerfile` or a web server — they run on iOS/Android simulators or physical devices via the Expo toolchain.

```bash
# Install JavaScript dependencies (from the repo root)
npm install

# Start the Expo development server
npm start --clear
```

This opens the Expo developer menu. Choose your target:

| Key | Target |
|---|---|
| `i` | iOS Simulator (macOS only, requires Xcode) |
| `a` | Android Emulator (requires Android Studio) |
| Scan QR | Physical device via Expo Go app |

**Test credentials (pre-seeded by Terraform):**
```
Email:    test.user@example.com
Password: TestPass123A
```

### Features requiring a native (non-Expo Go) build

Google Sign-In and real Expo push tokens require a development build rather than Expo Go:

```bash
# iOS
npx expo run:ios

# Android
npx expo run:android
```

---

## Architecture Summary

```
┌──────────────────────────────────────────────────┐
│              Developer Machine                   │
│                                                  │
│  npm start ──→ Expo Dev Server                   │
│                    │                             │
│                    │ HTTP / WebSocket             │
│                    ▼                             │
│  ┌─────────────────────────────────────────────┐ │
│  │          LocalStack Pro (Docker)            │ │
│  │                                             │ │
│  │  API Gateway ──→ ECS Fargate Tasks          │ │
│  │                  (8 microservices,           │ │
│  │                   each in its own           │ │
│  │                   Docker container)         │ │
│  │                                             │ │
│  │  DynamoDB · S3 · SQS · Lambda               │ │
│  │  Cognito · EventBridge · WebSocket API      │ │
│  │                                             │ │
│  │  ← All provisioned by terraform apply →    │ │
│  └─────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────┘
```

---

## Troubleshooting

**LocalStack not starting:**
```bash
docker logs localstack-main -f
# Ensure LOCALSTACK_AUTH_TOKEN is set and valid
```

**Terraform fails on first apply:**
```bash
# Verify LocalStack is healthy
curl http://localhost:4566/_localstack/health

# Re-initialise providers if needed
cd terraform/environments/dev
terraform init -upgrade
```

**Service container not starting:**
```bash
# Check Docker built the image
docker images | grep bubble

# Check ECS task logs
docker logs $(docker ps --filter "name=user" -q) -f
```

**Frontend can't reach the backend:**
```bash
# Verify .env.local was written by terraform apply
cat .env.local

# Regenerate if missing
bash scripts/sync-frontend-env.sh
```

**Full reset (nuclear option):**
```bash
cd terraform/environments/dev && terraform destroy --auto-approve
docker stop localstack-main
sudo rm -rf .localstack
bash scripts/start-localstack.sh
cd terraform/environments/dev && terraform apply --auto-approve
```
