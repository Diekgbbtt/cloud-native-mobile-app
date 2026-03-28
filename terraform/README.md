# Infrastructure Deployment Guide

This document describes the end-to-end deployment process for the application infrastructure, from spinning up the local cloud emulator to provisioning all AWS-equivalent resources via Terraform.

---

## 1. LocalStack Setup

All environments run against [LocalStack](https://localstack.cloud/), a local AWS cloud emulator. The Pro tier is required for full service coverage.

### 1.1 Starting the Container

The container **must** be named `localstack-main` — the seeding scripts rely on this name to copy files into the container and execute commands inside it.

```bash
docker network create localstack-net >/dev/null 2>&1 || true

docker run --rm -it \
  --network localstack-net \
  -p 127.0.0.1:4566:4566 \
  -p 127.0.0.1:4510-4559:4510-4559 \
  -p 127.0.0.1:443:443 \
  -e LOCALSTACK_AUTH_TOKEN=<your-localstack-auth-token> \
  -e AWS_ACCESS_KEY_ID=NO_CREDENTIAL_REQUIRED \
  -e AWS_SECRET_ACCESS_KEY=NO_CREDENTIAL_REQUIRED \
  -e MAIN_DOCKER_NETWORK=localstack-net \
  -e DISABLE_CORS_CHECKS=1 \
  --name localstack-main \
  -v /var/run/docker.sock:/var/run/docker.sock \
  localstack/localstack-pro
```

> **Note:** `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` are stale placeholder values — LocalStack does not enforce real credentials. `LOCALSTACK_AUTH_TOKEN` is required to activate the Pro features. The `--platform` flag is not needed and should be omitted unless cross-platform emulation is explicitly required.

---

## 2. Terraform Structure

### 2.1 Environments

The `environments/` directory contains one root module per deployment target:

| Environment | Purpose |
|---|---|
| `dev/` | Local development, wired to LocalStack |
| `ci/` | CI pipeline sub-environments (e2e, performance, security) |
| `prod/` | Production target |

Each environment root module declares the AWS provider (pointing its service endpoints at `http://localhost:4566`) and composes the required infrastructure modules.

### 2.2 Modules

Reusable infrastructure components live under `modules/`:

| Module | Responsibility |
|---|---|
| `dynamodb/` | DynamoDB table definitions (Users, SocialGraph, Events, Content, Chat) |
| `apigateway/` | REST API Gateway, resources, methods, and integrations |
| `cognito/` | User Pool, App Client, and API Gateway authorizer |
| `microservices/` | Microservice infrastructure (user, feed, newsletter, event, chat, dailypost) |

---

## 3. Core Configuration Parameters

Each environment's `main.tf` configures the AWS provider with the following key parameters:

- **`region`** — target AWS region (`eu-west-3`).
- **`access_key` / `secret_key`** — stale placeholder values; credential validation is skipped for LocalStack.
- **`skip_credentials_validation`, `skip_metadata_api_check`, `skip_requesting_account_id`** — disable real AWS credential and metadata checks.
- **`endpoints`** — overrides per-service endpoints to route all API calls to the LocalStack port (`4566`).

---

## 4. Extending the Infrastructure

### 4.1 Adding a Module to an Environment

1. Create or extend the module under `modules/<module-name>/`.
2. In the target environment's `main.tf`, add a module block:

```hcl
module "<module-name>" {
  source = "../../modules/<module-name>"
}
```

3. If the module exposes new AWS service endpoints, add the corresponding entry under the `endpoints` block in the provider configuration:

```hcl
endpoints {
  <service> = "http://localhost:4566"
}
```

### 4.2 Adding Mock Seed Data

Seed data files live in `environments/dev/seed/data/`. Each file contains newline-delimited DynamoDB JSON items. To add or modify data:

1. Edit or add a `.json` file under `seed/data/`.
2. Register the table in `seed/seed.sh` by calling `seed_table <TableName> /seed/data/<file>.json`.

The seeding runs automatically on every `terraform apply` — the `null_resource.seed_database` trigger uses `timestamp()`, which always produces a new value, so the seed provisioner is invoked unconditionally on each apply.

---

## 5. Operational Instructions

### 5.1 Terraform Lifecycle

| Command | Effect |
|---|---|
| `terraform init` | Downloads provider plugins and initialises the backend. Run once per environment or after adding a new module. |
| `terraform plan` | Computes and displays the diff between the current state and the desired configuration. No changes are applied. |
| `terraform apply` | Applies the planned changes to the target infrastructure. Also unconditionally re-runs the seed provisioner. |

### 5.2 Deploying Each Environment

Ensure LocalStack is running before executing Terraform commands. Use bash. Navigate to the environment directory and run the standard sequence:

**Development**
```bash
cd environments/dev
terraform init
terraform plan
terraform apply
```

**Production**
```bash
cd environments/prod
terraform init
terraform plan
terraform apply
``` 

> **Reminder:** mock data is seeded on **every `terraform apply`** due to the `timestamp()` trigger on the seed resource. This ensures the DynamoDB tables are always populated with fresh fixture data after any infrastructure change.

---

## 6. Testing

### 6.1 Integration Test Suite (requires LocalStack running)

The full integration test suite provisions the dev environment and asserts deployed resource properties, outputs, and cross-component integration.

```bash
bash terraform/environments/dev/tests/run_tests.sh
```

The script runs `terraform apply` automatically, then executes 15 assertion sections:

| Section | Covers |
|---|---|
| A | DynamoDB tables: existence, key schema, GSI |
| B | DynamoDB seed data integrity |
| C | S3 buckets: existence, CORS, public-read policies, seeded objects |
| D | Cognito: user pool, app client, auth flows, token TTLs, test user |
| E | ECS cluster and services: desired count, CPU/memory (256/512) |
| F | ECS task env var alignment (table names, bucket names, endpoints) |
| G | API Gateway: REST API, stage, Cognito authorizer, route count |
| H | Cognito token acquisition (USER_PASSWORD_AUTH + REFRESH_TOKEN_AUTH) |
| I | Auth guard: all 14 protected routes return 401 without token |
| J | Public routes bypass auth gate |
| K | API Gateway → microservice HTTP integration (all 5 services, authenticated) |
| L | E2E media upload flow (presigned PUT URL → public GET) |
| M | E2E Cognito → API Gateway → DynamoDB |
| N | Frontend `.env.local` sync validation |
| O | Direct microservice health checks (ports 3001–3006) |

**Prerequisites**: LocalStack Pro container named `localstack-main` must be running. See section 1.1.

> **Note on AWS CLI**: All AWS resource inspection in the test script uses `docker exec localstack-main awslocal <command>`. The host machine does not need the AWS CLI installed.

### 6.2 Module Config Tests (no LocalStack required)

Each module has a `.tftest.hcl` file asserting plan-time configuration contracts. Requires Terraform 1.6+.

```bash
cd terraform/modules/dynamodb   && terraform test
cd terraform/modules/cognito    && terraform test
cd terraform/modules/media_storage && terraform test
cd terraform/modules/apigateway && terraform test
cd terraform/modules/microservices/user && terraform test
cd terraform/environments/dev   && terraform test -filter=tests/config_validation.tftest.hcl
```

---

**Windows error handling**
You have to use bash console eg. Git Bash to run terraform apply.
In case you run into "C:/Program Files/Git/seed/seed.sh: No such file or directory" error, then run these 2 lines in **Powershell** (from terraform/environments/dev)
```bash
docker exec -it localstack-main bash -lc "sed -i 's/\r$//' /seed/seed.sh"
docker exec -it localstack-main bash /seed/seed.sh
``` 