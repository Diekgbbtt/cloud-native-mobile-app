# Infrastructure Deployment Guide

This document describes the end-to-end deployment process for the application infrastructure, from spinning up the local cloud emulator to provisioning all AWS-equivalent resources via Terraform.

---

## 1. LocalStack Setup

All environments run against [LocalStack](https://localstack.cloud/), a local AWS cloud emulator. The Pro tier is required for full service coverage.

### 1.1 Starting the Container

The container **must** be named `localstack-main` — the seeding scripts rely on this name to copy files into the container and execute commands inside it.

```bash
export LOCALSTACK_AUTH_TOKEN=<your-localstack-auth-token>
bash scripts/start-localstack.sh
```

The script prunes stale Lambda images, creates the Docker network if needed, then starts LocalStack Pro.

> **Note:** `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` are stale placeholder values — LocalStack does not enforce real credentials. `LOCALSTACK_AUTH_TOKEN` is required to activate the Pro features. The `--platform` flag is not needed and should be omitted unless cross-platform emulation is explicitly required.

### 1.2 Lambda Runtime Image

LocalStack pulls `public.ecr.aws/lambda/python:3.11` on the first Lambda invocation. Pre-pulling it before starting LocalStack avoids slow cold-starts during test runs:

```bash
docker pull public.ecr.aws/lambda/python:3.11
```

After tests, remove stale Lambda layer images accumulated by LocalStack:

```bash
docker image prune -f
```

For local dev via Docker Compose, run once after cloning:

```bash
docker-compose --profile setup pull
```

This is handled automatically in CI (`integration.yml`) as dedicated pre-pull and post-prune steps around the LocalStack container lifecycle.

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

The `dev/` environment also contains environment-specific Terraform files that are not part of any shared module:

| File | Responsibility |
|---|---|
| `main.tf` | Provider, ECS cluster, Docker image builds, module orchestration (including the `google_auth_lambda` module call) |
| `seed.tf` | DynamoDB seeding and Cognito test user provisioning |
| `frontend_env_sync.tf` | Writes `.env.local` for the frontend after apply |

### 2.2 Modules

Reusable infrastructure components live under `modules/`:

| Module | Responsibility |
|---|---|
| `dynamodb/` | DynamoDB table definitions (Users, SocialGraph, Events, Content, Chat) |
| `apigateway/` | REST API Gateway, resources, methods, and integrations |
| `cognito/` | User Pool, App Client, and API Gateway authorizer |
| `media_storage/` | S3 buckets with CORS and public-read policies |
| `microservices/` | Microservice infrastructure (ECS task + service per domain). The `feed` ECS task now also receives `SOCIAL_GRAPH_TABLE`, `EVENTS_TABLE`, and `DAILY_POSTS_TABLE` env vars. The `event` ECS task receives `LOCATION_SERVICE_URL` pointing to `http://host.docker.internal:<location-port>` to enable the `/event/global-search` endpoint to reach the location service. |
| `google_auth_lambda/` | Google OAuth token-exchange Lambda (`POST /auth/google`) and its API Gateway wiring |
| `websocket_api/` | API Gateway v2 WebSocket API (`bubble-ws`) with `$connect`/`$disconnect`/`$default` routes and `ws_connect_handler` Lambda |
| `notification_lambdas/` | 6 notification Lambdas, 2 SQS queues, 3 EventBridge rules, and 3 REST API routes (`/bff/load`, `/notification/list`, `/user/device-token`) |

---

## 2.3 Google Auth Lambda (module)

`terraform/modules/google_auth_lambda/` is a reusable module that provisions a Lambda-backed public API route for Google OAuth token exchange. It is called from `terraform/environments/dev/main.tf` via `module "google_auth_lambda"`.

- **Route**: `POST /auth/google` — public (no Cognito authorizer)
- **Lambda**: `google_auth` (python3.11, handler `handler.lambda_handler`)
- **Source**: `terraform/modules/google_auth_lambda/lambda/google_auth/handler.py` — bundled inside the module so it is usable from any environment
- **Integration type**: `AWS_PROXY` — the Lambda receives the full API Gateway proxy event and returns a proxy response
- **Auth flows**: The Lambda uses `AdminInitiateAuth` with `ADMIN_USER_PASSWORD_AUTH`, which requires `ALLOW_ADMIN_USER_PASSWORD_AUTH` to be in the Cognito app client `explicit_auth_flows`. This was added to the `cognito` module client as part of this feature.
- **IAM**: `aws_iam_role.lambda_google_auth_role` with `AWSLambdaBasicExecutionRole` + inline policy granting `AdminCreateUser`, `AdminSetUserPassword`, `AdminInitiateAuth`, `AdminGetUser` on the Cognito user pool, and `PutItem`/`GetItem` on the `Users` DynamoDB table.
- **Redeployment**: After apply, a `null_resource.api_gateway_redeploy_trigger` in `dev/main.tf` automatically runs `aws apigateway create-deployment` via `local-exec` to register the `/auth/google` route on the shared stage. No manual import is required.
- **LocalStack note**: The Lambda endpoint and IAM endpoint are both pointed at `http://localhost:4566` in the provider `endpoints` block. The Lambda itself reaches Cognito and DynamoDB via `http://host.docker.internal:4566` (from inside the Lambda execution environment, which runs as a container on the host machine).
- **Dev bypass**: Pass `google_client_id = "dev-bypass"` to the module to skip Google JWKS signature verification during local development without a real Google token.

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

Current dev fixtures intentionally include heterogeneous penetration-test coverage:
- `users.json`: mixed `account_type` (`USER`, `INFLUENCER`, `BUSINESS`), mixed `visibility` (`public`, `private`), and mixed locations inside/outside Zurich.
- `friendships.json`: mixed relationship density and status (`FRIENDS`, `CLOSE_FRIENDS`) so users can have none/friend/close-friend graphs.
- `events.json`: mixed personal (`INNER_CIRCLE`, `FRIEND_CIRCLE`) and global (`GLOBAL_BUBBLE`) events, with both metadata and participant rows (`SK = PARTICIPANT#<user_id>`).

The seeding runs automatically on every `terraform apply` — the `null_resource.seed_database` trigger uses `timestamp()`, which always produces a new value, so the seed provisioner is invoked unconditionally on each apply.

---

## 5. Operational Instructions

### 5.1 Terraform Lifecycle

| Command | Effect |
|---|---|
| `terraform init` | Downloads provider plugins and initialises the backend. Run once per environment or after adding a new module. |
| `terraform plan` | Computes and displays the diff between the current state and the desired configuration. No changes are applied. |
| `terraform apply` | Applies the planned changes to the target infrastructure. Also unconditionally re-runs the seed provisioner and regenerates `.env.local` with the current machine's LAN IP. |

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

> **Reminder:** mock data is seeded on **every `terraform apply`** due to the `timestamp()` trigger on the seed resource. This ensures the DynamoDB tables are always populated with fresh fixture data after any infrastructure change. The frontend `.env.local` is also regenerated on every apply — the `always_run = timestamp()` trigger on `null_resource.sync_frontend_env` ensures the detected LAN IP is always current. If you switch networks between applies, the next `terraform apply` will update the URLs automatically.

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
| G | API Gateway: REST API, stage, Cognito authorizer, route count; includes `POST /user/complete-registration` resource, method, and integration assertions |
| H | Cognito token acquisition (USER_PASSWORD_AUTH + REFRESH_TOKEN_AUTH) |
| I | Auth guard: all protected routes return 401 without token (includes `POST /user/complete-registration`) |
| J | Public routes bypass auth gate |
| K | API Gateway → microservice HTTP integration (all 5 services, authenticated) |
| L | E2E media upload flow (presigned PUT URL → public GET) |
| M | E2E Cognito → API Gateway → DynamoDB |
| N | Frontend `.env.local` sync validation |
| O | Direct microservice health checks (ports 3001–3005) |

**Prerequisites**: LocalStack Pro container named `localstack-main` must be running. See section 1.1.

> **Note on AWS CLI**: All AWS resource inspection in the test script uses `docker exec localstack-main awslocal <command>`. The host machine does not need the AWS CLI installed.

### 6.2 Frontend Env Sync Test (requires LocalStack running + terraform applied)

A focused test suite that validates the `sync-frontend-env.sh` LAN IP detection and path-based URL generation introduced in `frontend_env_sync.tf`.

```bash
bash terraform/environments/dev/tests/test_frontend_env_sync.sh
```

The script performs `terraform apply` twice (to verify the `always_run = timestamp()` trigger fires on every apply), then asserts 33 conditions across 6 run blocks:

| Run Block | Covers |
|---|---|
| `env_file_exists` | `.env.local` is written and non-empty after apply |
| `lan_ip_is_non_localhost` | `EXPO_PUBLIC_LAN_HOST` is a LAN IP (192.168.x.x / 10.x.x.x), not `localhost` or `127.0.0.1` |
| `api_base_url_path_based_format` | `EXPO_PUBLIC_API_BASE_URL` uses `http://localhost:4566/_aws/execute-api/<api_id>/<stage>` format (LocalStack v3.8.0+) |
| `cognito_auth_endpoint_uses_lan_ip` | `EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT` is `http://<LAN_IP>:4566`, not `localhost` |
| `cognito_ids_match_terraform_outputs` | `COGNITO_CLIENT_ID` and `COGNITO_USER_POOL_ID` match `terraform output` values |
| `required_env_vars_all_present` | All 10 expected `EXPO_PUBLIC_*` keys are present and non-empty |
| `always_run_trigger_causes_resync_on_second_apply` | `null_resource.sync_frontend_env` fires on a second apply even when no Cognito/API Gateway values changed |
| `api_gateway_reachable_via_localhost_path_url` | REST API ID extracted from `.env.local` reaches API Gateway at `localhost:4566` and returns 401 (authorizer active) |

**Note on LAN IP reachability**: `EXPO_PUBLIC_API_BASE_URL` and `EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT` use the machine's LAN IP (e.g. `192.168.1.27`) so physical mobile devices on the same Wi-Fi network can reach LocalStack. From the host machine itself, LocalStack is only accessible via `localhost:4566` (published as `127.0.0.1:4566` in Docker). The test suite validates the URL structure using `localhost:4566` for actual HTTP calls.

### 6.3 Google Auth Lambda Test (requires LocalStack running + terraform applied)

A focused test suite that validates the Google Auth Lambda and Cognito `ALLOW_ADMIN_USER_PASSWORD_AUTH` changes.

```bash
bash terraform/environments/dev/tests/test_google_auth_lambda.sh
```

The script does not run `terraform apply` — it must be run after a successful apply. It asserts 37 conditions across 8 run blocks:

| Run Block | Covers |
|---|---|
| `A: lambda_existence` | Lambda `google_auth` exists, runtime `python3.11`, handler `handler.lambda_handler`, state `Active`, env vars `COGNITO_USER_POOL_ID`/`COGNITO_CLIENT_ID` match Terraform outputs, `DYNAMODB_ENDPOINT` uses `host.docker.internal` |
| `B: apigateway_auth_google_resource` | `/auth` and `/auth/google` resources exist in API Gateway, POST method has `authorization=NONE`, integration type is `AWS_PROXY`, URI references `google_auth` Lambda |
| `C: cognito_auth_flows` | `ALLOW_ADMIN_USER_PASSWORD_AUTH` present, all 3 prior flows still present, exactly 4 flows total (no extras) |
| `D: seeded_test_user_cognito_auth` | Seeded test user authenticates via `USER_PASSWORD_AUTH` — AccessToken, IdToken, RefreshToken, TokenType=Bearer all present |
| `E: lambda_direct_invocation` | Lambda returns 400 for missing `idToken`, 401 for structurally valid JWT with wrong audience (confirms token verification path), CORS header `Access-Control-Allow-Origin: *` present |
| `F: apigw_route_reachability` | End-to-end HTTP POST to `/auth/google` via API Gateway path URL returns 400 (Lambda body guard) and 401 (token validation); error body confirms Lambda origin not Cognito authorizer |
| `G: guard_protected_routes_unchanged` | Protected routes `/feed/main` and `/user/profile` still return 401 without token; `/user/register` is still publicly accessible |
| `H: cognito_admin_initiate_auth_integration` | `AdminInitiateAuth` with `ADMIN_USER_PASSWORD_AUTH` returns AccessToken and IdToken; IdToken accepted by Cognito authorizer on protected route |

**Prerequisites**: LocalStack Pro container named `localstack-main` must be running. `terraform apply` must have completed successfully in `terraform/environments/dev`.

**Operational note — LocalStack token type behaviour**: The Cognito authorizer in this LocalStack setup accepts the IdToken (not the AccessToken) on protected API Gateway routes. This differs from standard real-AWS behaviour. Run blocks D and H assert with IdToken accordingly. See cognito/README.md section 5.4 for the documented note.

**Operational note — API Gateway redeploy**: The `/auth/google` route is activated by `null_resource.api_gateway_redeploy_trigger` in `dev/main.tf`, which runs automatically after `google_auth_lambda` applies. No manual import or targeted apply is needed. If the route is unreachable after apply, run `npm run sync-env` — the sync script also triggers a redeployment.

### 6.4 WebSocket API + Notification Lambdas Test (requires LocalStack running + terraform applied)

An integration test suite that validates the `websocket_api` and `notification_lambdas` modules.
Run after `terraform apply` has completed in `terraform/environments/dev`.

Tests are executed inline by the `terraform-tester` agent using `docker exec localstack-main awslocal` commands and cover:

| Area | Assertions |
|---|---|
| WebSocket API | `bubble-ws` API exists with `WEBSOCKET` protocol and `$request.body.action` route selection; stage `ws` has `auto_deploy=true`; `$connect`/`$disconnect`/`$default` routes wired to integration |
| ws_connect_handler Lambda | `Active`, runtime `python3.11`, env vars `CONNECTIONS_TABLE`/`DYNAMODB_ENDPOINT` aligned |
| WS lifecycle | SESSION token seeded → `$connect` writes `CONNECTION#<id>` with `status=ACTIVE` and consumes SESSION → `$disconnect` removes record; `UserConnectionsIndex` GSI returns connection |
| SQS queues | `newsletter-queue` and `events-notification-queue` exist, `MessageRetentionPeriod=86400`, events queue ARN confirmed |
| 6 notification Lambdas | All `Active`, runtime `python3.11`, env vars aligned (`CONNECTIONS_TABLE`, `WS_URL`, `WS_EXECUTE_API_ENDPOINT`, table names, queue URLs) |
| EventBridge rules | 3 rules enabled: `cron(25 8 * * ? *)`, `cron(30 8 * * ? *)`, `rate(5 minutes)`; targets confirmed |
| SQS ESM | `events-notification-queue` → `event-ping-dispatcher`, `batch_size=10`, `Enabled` |
| REST API routes | `/bff/load` GET, `/notification/list` GET, `/user/device-token` POST exist with `COGNITO_USER_POOLS` auth |
| Guard tests | All three new routes return HTTP 401 without Bearer token |
| DynamoDB GSIs | `Users.SKIndex` (hash=SK, ALL), `Events.CreatedByTimeIndex` (hash=created_by, range=start_time, ALL), `Connections.UserConnectionsIndex` (hash=SK, ALL) |
| device_token_lambda integration | Direct invocation with `expo_token`+`platform` returns 200 and writes `DEVICE_TOKEN#ios` to Users table |
| Regression | `/auth/google` and `google_auth` Lambda still present and functional |

**Prerequisites**: LocalStack Pro container named `localstack-main` must be running. See section 1.1.

### 6.5 Module Config Tests (no LocalStack required)

Each module has a `.tftest.hcl` file asserting plan-time configuration contracts.

**Prerequisite**: OpenTofu 1.8 or later. Install via `brew install opentofu` (macOS).
The `notification_lambdas` module uses `mock_provider` and `mock_resource` blocks
(available from OpenTofu 1.8 / Terraform 1.7) to mock IAM role ARNs, Lambda ARNs,
EventBridge rule ARNs, SQS queue ARNs, and the `aws_api_gateway_resource` data
source — so no live AWS or LocalStack connection is required.

```bash
cd terraform/modules/dynamodb              && tofu init && tofu test
cd terraform/modules/cognito               && tofu init && tofu test
cd terraform/modules/media_storage         && tofu init && tofu test
cd terraform/modules/apigateway            && tofu init && tofu test
cd terraform/modules/microservices/user    && tofu init && tofu test
cd terraform/modules/notification_lambdas  && tofu init && tofu test
cd terraform/modules/websocket_api         && tofu init && tofu test
cd terraform/environments/dev              && tofu test -filter=tests/config_validation.tftest.hcl
```

| Module | Test file | Run blocks | Key contracts |
|---|---|---|---|
| `dynamodb` | `tests/dynamodb_config.tftest.hcl` | 6 | Table names, PK/SK keys, billing mode, Events GSI |
| `cognito` | `tests/cognito_config.tftest.hcl` | — | User pool, client, auth flows |
| `media_storage` | `tests/media_storage_config.tftest.hcl` | — | Bucket names, CORS, public-read policy |
| `apigateway` | `tests/apigateway_config.tftest.hcl` | 8 | REST API name, stage, Cognito authorizer, route auth, HTTP_PROXY integrations |
| `microservices/user` | `tests/user_service_config.tftest.hcl` | 6 | FARGATE, awsvpc, CPU 256/memory 512, desired_count |
| `notification_lambdas` | `tests/notification_lambdas_config.tftest.hcl` | 24 | SQS names/retention, 6 Lambda names/runtime/handler, env var wiring, EventBridge schedules, SQS ESM batch_size, API Gateway auth/integration |
| `websocket_api` | `tests/websocket_api_config.tftest.hcl` | 10 | API name/protocol/route-selection, stage auto_deploy, AWS_PROXY integration, 3 route keys, Lambda name/runtime/handler, env var wiring, Lambda permission, IAM role name, outputs non-null |

---

**Windows error handling**
You have to use bash console eg. Git Bash to run terraform apply.
In case you run into "C:/Program Files/Git/seed/seed.sh: No such file or directory" error, then run these 2 lines in **Powershell** (from terraform/environments/dev)
```bash
docker exec -it localstack-main bash -lc "sed -i 's/\r$//' /seed/seed.sh"
docker exec -it localstack-main bash /seed/seed.sh
``` 
## Testing

### 6.6 Test Environment Config Tests (no LocalStack required)

The `terraform/environments/test/` environment ships with a static configuration
test suite that runs without LocalStack, terraform plan, or AWS credentials.
The tests parse the `.tf` source files directly and assert structural contracts.

```bash
cd terraform/environments/test/tests
pytest -v
```

**Prerequisites**: Python 3.12+ and pytest (`pip install pytest`). No LocalStack, no
`terraform init`, no AWS credentials required.

| Test file | Run blocks | Key contracts |
|---|---|---|
| `test_server_ip_patches.py` | 8 | All nine server-IP patches: `server_public_ip` variable is required + undefaulted; `media_public_base_url` uses `var.server_public_ip`; S3_PUBLIC_ENDPOINT uses `var.server_public_ip` for user/event/chat/dailypost; SQS URL rewritten localhost→host.docker.internal; websocket_url output uses `var.server_public_ip:4510`; monitoring binds 0.0.0.0 with Grafana auth; seed triggers use `run_once = "true"` not timestamp(); frontend env sync propagates server_public_ip |
| `test_output_wiring.py` | 7 | All 18 expected outputs declared; Cognito/API Gateway/media/websocket/monitoring outputs delegate to correct modules; URL pattern outputs embed both base URL and bucket references; cross-module wiring (notification_lambdas, google_auth_lambda, apigateway ← cognito) |
| `test_microservice_env_vars.py` | 7 | DYNAMODB_ENDPOINT uses host.docker.internal for all 7 services; S3 endpoint split (internal vs public) for S3-enabled services; DynamoDB table name env vars match exact table names; bucket names come from module.media_storage outputs; AVP env vars consistent across enabled services; service-to-service URLs use host.docker.internal + local.microservices port reference; AWS credential placeholders and region consistent |

**What these tests guard against**: accidentally reverting any of the nine patches
that distinguish the test environment from dev (e.g. swapping `var.server_public_ip`
back to `localhost` in media URLs, re-enabling `timestamp()` seeding triggers, or
missing an output declaration after refactoring).

To run the legacy integration test suite (requires LocalStack running):

```bash
bash terraform/environments/dev/tests/run_tests.sh
```

Make sure that `LocalStack` container is running (`docker ps | grep localstack-main`) and `terraform apply` has been run on dev environment before starting the integration tests.
