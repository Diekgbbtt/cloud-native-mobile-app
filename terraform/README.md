# Infrastructure Deployment Guide

This document describes the end-to-end deployment process for the application infrastructure, from spinning up the local cloud emulator to provisioning all AWS-equivalent resources via Terraform.

---

## 1. LocalStack Setup

All environments run against [LocalStack](https://localstack.cloud/), a local AWS cloud emulator. The Pro tier is required for full service coverage.

### 1.1 Starting the Container

The container **must** be named `localstack-main` — the seeding scripts rely on this name to copy files into the container and execute commands inside it.

Linux & MacOS:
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
  --name localstack-main \
  -v /var/run/docker.sock:/var/run/docker.sock \
  localstack/localstack-pro
```

Windows Powershell:
```bash
docker network create localstack-net 2>$null

docker run --rm -it `
  --network localstack-net `
  -p 127.0.0.1:4566:4566 `
  -p 127.0.0.1:4510-4559:4510-4559 `
  -p 127.0.0.1:443:443 `
  -e LOCALSTACK_AUTH_TOKEN=<your-localstack-auth-token> `
  -e AWS_ACCESS_KEY_ID=NO_CREDENTIAL_REQUIRED `
  -e AWS_SECRET_ACCESS_KEY=NO_CREDENTIAL_REQUIRED `
  -e MAIN_DOCKER_NETWORK=localstack-net `
  --name localstack-main `
  -v //var/run/docker.sock:/var/run/docker.sock `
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
| `microservices/` | Microservice infrastructure |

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

Ensure LocalStack is running before executing Terraform commands. Navigate to the environment directory and run the standard sequence:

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
