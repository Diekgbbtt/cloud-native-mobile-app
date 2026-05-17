# Development Guide

## First-Time Setup

### 1. Install prerequisites

| Tool | Install |
|---|---|
| Docker | https://docs.docker.com/get-docker/ |
| Terraform | `brew install terraform` (macOS) or https://developer.hashicorp.com/terraform/install |
| Node.js ≥ 18 | `brew install node` or https://nodejs.org |
| LocalStack Pro | Requires a Pro auth token from https://app.localstack.cloud |
| Expo CLI | `npm install -g expo-cli` |

> Platform: Linux and macOS are fully supported. Windows requires **Git Bash** or **WSL** — PowerShell and CMD are not supported.

### 2. Clone and install

```bash
git clone https://github.com/asefs26/team-2.git
cd team-2
npm install
```

### 3. Start LocalStack

```bash
export LOCALSTACK_AUTH_TOKEN=<your-token>
bash scripts/start-localstack.sh
```

### 4. Deploy the stack

```bash
cd terraform/environments/dev
terraform init
terraform apply --auto-approve
cd ../../..
```

This takes 3–5 minutes on first run (builds all Docker images). Subsequent applies are faster due to content-hash caching.

### 5. Start the app

```bash
npm start --clear
```

Scan the QR code with **Expo Go** (iOS/Android) or press `i` for iOS simulator / `a` for Android emulator.

**Test login:**
```
Email:    test.user@example.com
Password: TestPass123A
```

---

## Daily Development Workflow

```bash
# 1. Make sure LocalStack is running
docker ps | grep localstack

# 2. If you changed Terraform (new table, Lambda, etc.)
cd terraform/environments/dev && terraform apply --auto-approve && cd ../../..

# 3. If you changed microservice Python code
# Rebuild the affected image and redeploy:
cd terraform/environments/dev && terraform apply --auto-approve && cd ../../..
# (Terraform detects the content hash change and rebuilds automatically)

# 4. Start the frontend
npm start --clear
```

For backend-only changes, you can run a service standalone without Terraform:

```bash
cd microservices/user
pip install -r requirements.txt
DYNAMODB_ENDPOINT=http://localhost:4566 uvicorn main:app --port 3001 --reload
```

---

## Running Tests

### Backend unit tests (no LocalStack needed)

```bash
cd microservices/test
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

pytest                                         # all tests
pytest test_user_service.py -v                 # single service, verbose
pytest test_chat_service.py test_social.py -q  # multiple, quiet
pytest --tb=short                              # shorter tracebacks
```

Tests use `moto` to mock DynamoDB, S3, SQS, and Cognito entirely in-process.

### Frontend unit tests

```bash
npm test                  # watch mode
npm test -- --coverage    # with coverage report
npm test -- --watchAll=false  # single run (CI mode)
```

### Integration tests (LocalStack required)

Integration tests run automatically on the `dev` branch via GitHub Actions. To run locally:

```bash
cd microservices/test
pytest --integration  # requires LocalStack running + terraform apply done
```

---

## Code Conventions

### Backend (Python)

- **FastAPI routes** use Pydantic models for request/response validation — no hand-rolled validation.
- **DynamoDB access** is via direct boto3 calls; no ORM. Access patterns must be explicit.
- **Comments** only on non-obvious logic (DynamoDB conditional expression quirks, Cedar workarounds). No docstrings restating the function name.
- **Error handling** uses FastAPI `HTTPException` with appropriate status codes. Don't catch and swallow exceptions silently.
- **Environment variables** are read at module level from `os.getenv()` with a safe default. Never hardcode endpoints.
- **Logging** uses the standard `logging` module. Use `logger.info` for normal flow, `logger.error` for failures.

### Frontend (TypeScript)

- **No any** — use proper types for API responses. Define interfaces in the file that uses them.
- **Hooks** for all stateful logic — no class components.
- **`authenticatedFetch`** from `utils/apiClient.ts` for all API calls — never raw `fetch` (misses silent refresh).
- **Context** for shared state (auth, notifications, location, toast). Don't pass props through 3+ levels.
- **No inline styles** in JSX — use `StyleSheet.create`.
- **Comments** only for non-obvious invariants (crypto ordering, optimistic-send lifecycle).

---

## Adding a New Screen

1. Create `app/<name>.tsx` (or `app/(tabs)/<name>.tsx` for a tab).
2. Expo Router picks it up automatically — no router config needed.
3. Use `useAuth()` to access the current user.
4. Use `authenticatedFetch` from `utils/apiClient.ts` for API calls.
5. Export the component as `default`.

Example:

```typescript
import { View, Text } from 'react-native';
import { useAuth } from '@/app/context/AuthContext';
import { authenticatedFetch } from '@/utils/apiClient';

export default function MyScreen() {
  const { user } = useAuth();
  return <View><Text>Hello {user?.username}</Text></View>;
}
```

---

## Adding a New Microservice Endpoint

1. Add the route to `microservices/<service>/main.py` using FastAPI's `@router.<method>` decorator.
2. Define request/response Pydantic models in the same file.
3. Add the endpoint to the service's `README.md`.
4. Add the endpoint to `wiki/API-Reference.md`.
5. If a new API Gateway route is needed, add it in `terraform/modules/apigateway/`.

---

## Debugging

### Checking service logs

```bash
# List running ECS containers
docker ps

# Tail logs for a specific service
docker logs <container-id> -f

# Or by container name (set by LocalStack ECS)
docker logs $(docker ps --filter "name=user" -q) -f
```

### Checking DynamoDB data

```bash
# List all items in a table
aws dynamodb scan --table-name Users \
  --endpoint-url http://localhost:4566 \
  --region eu-west-3
```

Or use **NoSQL Workbench** — configure a local connection to `http://localhost:4566`.

### Checking LocalStack logs

```bash
docker logs localstack-main -f
```

### Resetting everything

```bash
cd terraform/environments/dev
terraform destroy --auto-approve
terraform apply --auto-approve
```

Or for a complete reset including LocalStack state:

```bash
docker stop localstack-main
sudo rm -rf .localstack
bash scripts/start-localstack.sh
cd terraform/environments/dev && terraform apply --auto-approve
```

---

## Branch and PR Workflow

| Branch | Purpose |
|---|---|
| `main` | Production-ready; protected; requires PR + CI |
| `dev` | Integration branch; full integration tests run here |
| `feature/<name>` | Feature branches; merge to `dev` |
| `fix/<name>` | Bug fix branches |

1. Branch from `dev`.
2. Make changes with tests.
3. Open PR to `dev` — CI runs linting + unit tests.
4. After review, merge to `dev` — integration tests run.
5. Periodic releases: PR from `dev` to `main`.

---

## Seeding Additional Test Data

Seed data is in `terraform/environments/dev/seed/`. After editing seed files, re-run:

```bash
cd terraform/environments/dev
terraform apply --auto-approve
```

Terraform detects changes to seed files and re-runs the seeding step.

To seed data manually:

```bash
bash scripts/seed-test-users-localstack.sh
```

---

## Useful Scripts

| Script | Purpose |
|---|---|
| `scripts/start-localstack.sh` | Start LocalStack with correct config |
| `scripts/sync-frontend-env.sh` | Regenerate `.env.local` from Terraform outputs |
| `scripts/seed-test-users-localstack.sh` | Seed test users manually |
| `scripts/e2e_notification_foreground.py` | End-to-end notification tests |
| `scripts/e2e_newsletter_*.py` | Newsletter end-to-end orchestration |
