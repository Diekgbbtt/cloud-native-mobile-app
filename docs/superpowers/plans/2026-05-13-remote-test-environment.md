# Remote Test Environment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `terraform/environments/test/` environment that exposes the full Bubble stack on a remote Linux server so external iOS/Android devices can connect and test end-to-end.

**Architecture:** New Terraform environment mirrors `dev/` but overrides localhost-bound values with `var.server_public_ip`. Two shared modules (`monitoring`) are extended with new optional variables whose defaults preserve dev behaviour. Four microservices gain a second S3 client used exclusively for presigned URL generation, so device-facing URLs embed the server's public IP rather than `host.docker.internal`.

**Tech Stack:** Terraform ≥ 1.5, LocalStack Pro, FastAPI (Python 3.11), Expo / React Native, bash

**Spec:** `docs/superpowers/specs/2026-05-13-remote-test-environment-design.md`

---

## File Map

| File | Action | Purpose |
|------|--------|---------|
| `terraform/modules/monitoring/variables.tf` | Modify | Add `bind_address`, `grafana_anonymous_access` |
| `terraform/modules/monitoring/main.tf` | Modify | Use new vars for port binding and Grafana auth |
| `scripts/sync-frontend-env.sh` | Modify | Add `EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT` to `.env.local` |
| `microservices/user/dynamo.py` | Modify | Add `s3_presigned` client |
| `microservices/user/main.py` | Modify | Import and use `s3_presigned` at presigned URL call |
| `microservices/event/dynamo.py` | Modify | Add `s3_presigned` client |
| `microservices/event/main.py` | Modify | Import and use `s3_presigned` at presigned URL call |
| `microservices/dailypost/dynamo.py` | Modify | Add `s3_presigned` client |
| `microservices/dailypost/main.py` | Modify | Import and use `s3_presigned` at presigned URL call |
| `microservices/chat/main.py` | Modify | Add inline `s3_presigned_client`, use at presigned URL call |
| `terraform/environments/test/variables.tf` | Create | `server_public_ip`, `smtp_password`, `geoapify_api_key` |
| `terraform/environments/test/seed.tf` | Create | Copy of dev seed, parameterised with server IP |
| `terraform/environments/test/frontend_env_sync.tf` | Create | Injects `FRONTEND_HOST` into provisioner env |
| `terraform/environments/test/main.tf` | Create | Full module orchestration with test overrides |
| `scripts/localstack-start-remote.sh` | Create | Reference startup script for the remote server |
| `package.json` | Modify | Add `test-server` and `test-server:direct` scripts |
| `.gitignore` | Modify | Exclude `terraform/environments/test/terraform.tfvars` |

---

## Task 1: Extend monitoring module with `bind_address` and `grafana_anonymous_access`

**Files:**
- Modify: `terraform/modules/monitoring/variables.tf`
- Modify: `terraform/modules/monitoring/main.tf`

- [ ] **Step 1: Add two variables to monitoring module**

Append to `terraform/modules/monitoring/variables.tf`:

```hcl
variable "bind_address" {
  description = "Host IP to bind Prometheus and Grafana ports. 127.0.0.1 = local only, 0.0.0.0 = all interfaces."
  type        = string
  default     = "127.0.0.1"
}

variable "grafana_anonymous_access" {
  description = "Whether to enable Grafana anonymous read access. Set to false when publicly exposed."
  type        = string
  default     = "true"
}
```

- [ ] **Step 2: Use bind_address for Prometheus port binding**

In `terraform/modules/monitoring/main.tf`, replace:

```
        -p 127.0.0.1:${var.prometheus_port}:9090 \
```

with:

```
        -p ${var.bind_address}:${var.prometheus_port}:9090 \
```

- [ ] **Step 3: Use bind_address and grafana_anonymous_access in Grafana run**

In `terraform/modules/monitoring/main.tf`, replace:

```
        -p 127.0.0.1:${var.grafana_port}:3000 \
        -e GF_SECURITY_ADMIN_USER=admin \
        -e GF_SECURITY_ADMIN_PASSWORD=admin \
        -e GF_AUTH_ANONYMOUS_ENABLED=true \
```

with:

```
        -p ${var.bind_address}:${var.grafana_port}:3000 \
        -e GF_SECURITY_ADMIN_USER=admin \
        -e GF_SECURITY_ADMIN_PASSWORD=admin \
        -e GF_AUTH_ANONYMOUS_ENABLED=${var.grafana_anonymous_access} \
```

- [ ] **Step 4: Validate dev environment is unaffected**

The default values (`127.0.0.1`, `"true"`) preserve existing dev behaviour. Verify with:

```bash
cd terraform/environments/dev
terraform validate
```

Expected: `Success! The configuration is valid.`

- [ ] **Step 5: Commit**

```bash
git add terraform/modules/monitoring/variables.tf terraform/modules/monitoring/main.tf
git commit -m "feat(monitoring): add bind_address and grafana_anonymous_access variables"
```

---

## Task 2: Add missing Cognito auth endpoint to sync script

**Files:**
- Modify: `scripts/sync-frontend-env.sh`

- [ ] **Step 1: Add env var to .env.local template**

In `scripts/sync-frontend-env.sh`, find the `cat > "${OUT_FILE}" <<EOF` heredoc block. After the line:

```bash
EXPO_PUBLIC_COGNITO_CLIENT_ID=${COGNITO_CLIENT_ID}
```

add:

```bash
EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT=http://${HOST}:4566
```

The full block after the change should read:

```bash
cat > "${OUT_FILE}" <<EOF
# Generated by scripts/sync-frontend-env.sh
# Do not edit by hand.

EXPO_PUBLIC_LAN_HOST=${HOST}
EXPO_PUBLIC_API_BASE_URL=${API_BASE_URL}
EXPO_PUBLIC_COGNITO_CLIENT_ID=${COGNITO_CLIENT_ID}
EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT=http://${HOST}:4566
EXPO_PUBLIC_COGNITO_REGION=${AWS_REGION}
EXPO_PUBLIC_COGNITO_DOMAIN=${COGNITO_DOMAIN}
EXPO_PUBLIC_COGNITO_ISSUER=${COGNITO_ISSUER}
EXPO_PUBLIC_COGNITO_HOSTED_UI_BASE_URL=${COGNITO_HOSTED_UI_BASE_URL}
EXPO_PUBLIC_COGNITO_REDIRECT_URI=${COGNITO_REDIRECT_URI}
EXPO_PUBLIC_WS_URL=${WS_URL}
EXPO_PUBLIC_BFF_LOAD_URL=${BFF_LOAD_URL}
EOF
```

- [ ] **Step 2: Verify the script produces the correct output**

```bash
FRONTEND_HOST=localhost bash scripts/sync-frontend-env.sh
grep COGNITO_AUTH .env.local
```

Expected output:
```
EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT=http://localhost:4566
```

- [ ] **Step 3: Commit**

```bash
git add scripts/sync-frontend-env.sh
git commit -m "fix(frontend): add missing EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT to env sync script"
```

---

## Task 3: User service — separate presigned URL S3 client

**Files:**
- Modify: `microservices/user/dynamo.py` (after line 18)
- Modify: `microservices/user/main.py` (lines 26–33 import block; line 549 call site)

Per CLAUDE.md, microservice changes require the tdd-micro-test-runner agent for the RED phase.

- [ ] **Step 1: Invoke tdd-micro-test-runner (RED phase)**

Dispatch tdd-micro-test-runner with this input:

```
service: user
feature_description: Add s3_presigned boto3 client to dynamo.py, initialized from S3_PUBLIC_ENDPOINT env var (falls back to S3_ENDPOINT when unset). In main.py, import s3_presigned from dynamo and change the single generate_presigned_url call (currently s3.generate_presigned_url at line ~549) to s3_presigned.generate_presigned_url. When S3_PUBLIC_ENDPOINT differs from S3_ENDPOINT, the presigned URL returned by POST /user/media/profile-upload-url must contain the S3_PUBLIC_ENDPOINT host, not the S3_ENDPOINT host.
affected_files: microservices/user/dynamo.py, microservices/user/main.py
```

Verify tdd-micro-test-runner gate: status PASS, ≥ 2 tests written including at least one for the fallback case.

- [ ] **Step 2: Add `s3_presigned` to `microservices/user/dynamo.py`**

After the existing `s3 = boto3.client(...)` block (ends at line 18), add:

```python
s3_presigned = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_PUBLIC_ENDPOINT") or os.getenv("S3_ENDPOINT"),
    region_name=os.getenv("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)
```

- [ ] **Step 3: Import `s3_presigned` in `microservices/user/main.py`**

Change the import block at lines 26–33 from:

```python
from dynamo import (
    users_table,
    verification_codes_table,
    s3,
    cognito_client,
    user_media_bucket,
    media_public_base_url,
)
```

to:

```python
from dynamo import (
    users_table,
    verification_codes_table,
    s3,
    s3_presigned,
    cognito_client,
    user_media_bucket,
    media_public_base_url,
)
```

- [ ] **Step 4: Change presigned URL call in `microservices/user/main.py`**

At line ~549, change `s3.generate_presigned_url(` to `s3_presigned.generate_presigned_url(`.

Locate it with: `grep -n "generate_presigned_url" microservices/user/main.py`

- [ ] **Step 5: Run full user service test suite**

```bash
cd microservices/test
source .venv/bin/activate
pytest test_user_service.py -v
```

Expected: all tests PASS including the new presigned URL tests.

- [ ] **Step 6: Commit**

```bash
git add microservices/user/dynamo.py microservices/user/main.py
git commit -m "feat(user): separate internal s3 client from presigned URL client"
```

---

## Task 4: Event service — separate presigned URL S3 client

**Files:**
- Modify: `microservices/event/dynamo.py` (after line 22)
- Modify: `microservices/event/main.py` (import block; line ~1176 call site)

- [ ] **Step 1: Invoke tdd-micro-test-runner (RED phase)**

```
service: event
feature_description: Add s3_presigned boto3 client to dynamo.py, initialized from S3_PUBLIC_ENDPOINT env var (falls back to S3_ENDPOINT when unset). In main.py, import s3_presigned from dynamo and change the single generate_presigned_url call (currently s3.generate_presigned_url at line ~1176) to s3_presigned.generate_presigned_url. When S3_PUBLIC_ENDPOINT differs from S3_ENDPOINT, the presigned URL returned by POST /event/media/upload-url must contain the S3_PUBLIC_ENDPOINT host.
affected_files: microservices/event/dynamo.py, microservices/event/main.py
```

Verify tdd-micro-test-runner gate: status PASS, ≥ 2 tests.

- [ ] **Step 2: Add `s3_presigned` to `microservices/event/dynamo.py`**

After the `s3 = boto3.client(...)` block (ends at line 22), add:

```python
s3_presigned = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_PUBLIC_ENDPOINT") or os.getenv("S3_ENDPOINT") or None,
    region_name=_region,
    aws_access_key_id=_access_key,
    aws_secret_access_key=_secret_key,
)
```

Note: event/dynamo.py uses `_region`, `_access_key`, `_secret_key` locals — match that style.

- [ ] **Step 3: Import `s3_presigned` in `microservices/event/main.py`**

Find the `from dynamo import (` block (starts at line 28). Add `s3_presigned` to it alongside the existing `s3`:

```python
from dynamo import (
    events_table,
    users_table,
    social_graph_table,
    daily_posts_table,
    s3,
    s3_presigned,
    sqs_client,
    event_media_bucket,
    ...  # keep all remaining existing imports
)
```

- [ ] **Step 4: Change presigned URL call**

At line ~1176, change `s3.generate_presigned_url(` to `s3_presigned.generate_presigned_url(`.

Locate with: `grep -n "generate_presigned_url" microservices/event/main.py`

- [ ] **Step 5: Run event service tests**

```bash
cd microservices/test
source .venv/bin/activate
pytest test_event_service.py -v
```

Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add microservices/event/dynamo.py microservices/event/main.py
git commit -m "feat(event): separate internal s3 client from presigned URL client"
```

---

## Task 5: Dailypost service — separate presigned URL S3 client

**Files:**
- Modify: `microservices/dailypost/dynamo.py` (after line 18)
- Modify: `microservices/dailypost/main.py` (import block; line ~452 call site)

- [ ] **Step 1: Invoke tdd-micro-test-runner (RED phase)**

```
service: dailypost
feature_description: Add s3_presigned boto3 client to dynamo.py, initialized from S3_PUBLIC_ENDPOINT env var (falls back to S3_ENDPOINT when unset). In main.py, import s3_presigned from dynamo and change the single generate_presigned_url call (currently s3.generate_presigned_url at line ~452) to s3_presigned.generate_presigned_url. When S3_PUBLIC_ENDPOINT differs from S3_ENDPOINT, the presigned URL returned by the media upload-url endpoint must contain the S3_PUBLIC_ENDPOINT host.
affected_files: microservices/dailypost/dynamo.py, microservices/dailypost/main.py
```

Verify tdd-micro-test-runner gate: status PASS, ≥ 2 tests.

- [ ] **Step 2: Add `s3_presigned` to `microservices/dailypost/dynamo.py`**

After the `s3 = boto3.client(...)` block (ends at line 18), add:

```python
s3_presigned = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_PUBLIC_ENDPOINT") or os.getenv("S3_ENDPOINT"),
    region_name=os.getenv("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)
```

- [ ] **Step 3: Import `s3_presigned` in `microservices/dailypost/main.py`**

Find `from dynamo import (` at line 27. Add `s3_presigned` alongside `s3`:

```python
from dynamo import (
    daily_posts_table,
    dailypost_media_bucket,
    media_public_base_url,
    event_service_url,
    social_service_url,
    user_service_url,
    s3,
    s3_presigned,
    ...  # keep all remaining existing imports
)
```

- [ ] **Step 4: Change presigned URL call**

At line ~452, change `s3.generate_presigned_url(` to `s3_presigned.generate_presigned_url(`.

Locate with: `grep -n "generate_presigned_url" microservices/dailypost/main.py`

- [ ] **Step 5: Run dailypost service tests**

```bash
cd microservices/test
source .venv/bin/activate
pytest test_dailypost_service.py -v
```

Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add microservices/dailypost/dynamo.py microservices/dailypost/main.py
git commit -m "feat(dailypost): separate internal s3 client from presigned URL client"
```

---

## Task 6: Chat service — separate presigned URL S3 client

**Files:**
- Modify: `microservices/chat/main.py` (lines 39–45 S3 client block; line ~785 call site)

Chat initialises its S3 client inline in `main.py` (not in `dynamo.py`), so both changes are in `main.py`.

- [ ] **Step 1: Invoke tdd-micro-test-runner (RED phase)**

```
service: chat
feature_description: Add s3_presigned_client boto3 client inline in main.py (after existing s3_client at lines 39–45), initialized from S3_PUBLIC_ENDPOINT env var (falls back to S3_ENDPOINT when unset). Change the single generate_presigned_url call (currently s3_client.generate_presigned_url at line ~785) to s3_presigned_client.generate_presigned_url. When S3_PUBLIC_ENDPOINT differs from S3_ENDPOINT, the presigned URL returned by the media upload-url endpoint must contain the S3_PUBLIC_ENDPOINT host.
affected_files: microservices/chat/main.py
```

Verify tdd-micro-test-runner gate: status PASS, ≥ 2 tests.

- [ ] **Step 2: Add `s3_presigned_client` in `microservices/chat/main.py`**

After the existing `s3_client = boto3.client(...)` block (ends at line 45), add:

```python
s3_presigned_client = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_PUBLIC_ENDPOINT") or os.getenv("S3_ENDPOINT") or None,
    region_name=_region,
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)
```

- [ ] **Step 3: Change presigned URL call**

At line ~785, change `s3_client.generate_presigned_url(` to `s3_presigned_client.generate_presigned_url(`.

Locate with: `grep -n "generate_presigned_url" microservices/chat/main.py`

- [ ] **Step 4: Run chat service tests**

```bash
cd microservices/test
source .venv/bin/activate
pytest test_chat_service.py -v
```

Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add microservices/chat/main.py
git commit -m "feat(chat): separate internal s3 client from presigned URL client"
```

---

## Task 7: Create test environment variables file and .gitignore entry

**Files:**
- Create: `terraform/environments/test/variables.tf`
- Modify: `.gitignore`

- [ ] **Step 1: Create `terraform/environments/test/variables.tf`**

```bash
mkdir -p terraform/environments/test
```

Create `terraform/environments/test/variables.tf` with this exact content:

```hcl
variable "server_public_ip" {
  description = "Public IP of the remote test server. Used to construct media URLs, presigned URLs, and frontend env vars."
  type        = string
}

variable "geoapify_api_key" {
  description = "Geoapify API key for the location service"
  type        = string
  sensitive   = true
  default     = ""
}

variable "smtp_password" {
  description = "Gmail App Password for bubbleapp001.noreply@gmail.com"
  type        = string
  sensitive   = true
  default     = ""
}
```

- [ ] **Step 2: Add terraform.tfvars to .gitignore**

In `.gitignore`, add:

```
terraform/environments/test/terraform.tfvars
```

- [ ] **Step 3: Commit**

```bash
git add terraform/environments/test/variables.tf .gitignore
git commit -m "feat(test-env): add variables.tf and gitignore for test environment"
```

---

## Task 8: Create test/seed.tf

**Files:**
- Create: `terraform/environments/test/seed.tf`

The test seed is identical to dev with one change: the hardcoded `http://localhost:4566` in profile picture URLs is replaced with the server's public IP via Terraform interpolation.

- [ ] **Step 1: Copy dev seed.tf**

```bash
cp terraform/environments/dev/seed.tf terraform/environments/test/seed.tf
```

- [ ] **Step 2: Parameterise the profile picture URL**

In `terraform/environments/test/seed.tf`, find the line (inside the `null_resource.seed_cognito_test_user` heredoc):

```
          \"profile_picture_url\":{\"S\":\"http://localhost:4566/user-media/$pic\"},
```

Replace with:

```
          \"profile_picture_url\":{\"S\":\"http://${var.server_public_ip}:4566/user-media/$pic\"},
```

`${var.server_public_ip}` is Terraform interpolation (evaluated before the script runs). `$pic` is a bash variable in the script (remains as-is).

- [ ] **Step 3: Review seed.sh for additional localhost references**

The seed also runs `bash /seed/seed.sh` from within the LocalStack container. Check for localhost references:

```bash
grep -r "localhost" terraform/environments/dev/seed/
```

If any media URLs appear there, apply the same substitution pattern. If the file does not reference localhost for media URLs, no change is needed.

- [ ] **Step 4: Commit**

```bash
git add terraform/environments/test/seed.tf
git commit -m "feat(test-env): add seed.tf with parameterised media base URL"
```

---

## Task 9: Create test/frontend_env_sync.tf

**Files:**
- Create: `terraform/environments/test/frontend_env_sync.tf`

- [ ] **Step 1: Create `terraform/environments/test/frontend_env_sync.tf`**

```hcl
resource "null_resource" "sync_frontend_env" {
  triggers = {
    cognito_client_id    = module.cognito.cognito_client_id
    cognito_user_pool_id = module.cognito.cognito_user_pool_id
    cognito_domain       = module.cognito.cognito_domain
    api_gateway_url      = module.apigateway.api_gateway_url
    ws_api_id            = module.websocket_api.ws_api_id
    server_public_ip     = var.server_public_ip
    always_run           = timestamp()
  }

  provisioner "local-exec" {
    interpreter = ["bash", "-c"]
    environment = {
      TF_COGNITO_CLIENT_ID    = module.cognito.cognito_client_id
      TF_COGNITO_USER_POOL_ID = module.cognito.cognito_user_pool_id
      TF_COGNITO_DOMAIN       = module.cognito.cognito_domain
      TF_API_GATEWAY_URL      = module.apigateway.api_gateway_url
      TF_API_GATEWAY_ID       = module.apigateway.rest_api_id
      TF_WS_API_ID            = module.websocket_api.ws_api_id
      FRONTEND_HOST           = var.server_public_ip
    }
    command = "${path.root}/../../../scripts/sync-frontend-env.sh"
  }

  depends_on = [
    null_resource.serialization_barrier,
    null_resource.build_microservice_images,
    null_resource.seed_database,
    null_resource.seed_cognito_test_user,
    null_resource.api_gateway_redeploy_trigger,
    module.cognito,
    module.apigateway,
    module.websocket_api
  ]
}
```

- [ ] **Step 2: Commit**

```bash
git add terraform/environments/test/frontend_env_sync.tf
git commit -m "feat(test-env): add frontend_env_sync.tf with server IP injection"
```

---

## Task 10: Create test/main.tf

**Files:**
- Create: `terraform/environments/test/main.tf`

- [ ] **Step 1: Copy dev main.tf as the baseline**

```bash
cp terraform/environments/dev/main.tf terraform/environments/test/main.tf
```

- [ ] **Step 2: Patch — media_storage: add public base URL override**

Find:

```hcl
module "media_storage" {
  source = "../../modules/media_storage"

  user_media_bucket      = "user-media"
  event_media_bucket     = "event-media"
  dailypost_media_bucket = "dailypost-media"
  chat_media_bucket      = "chat-media"
}
```

Replace with:

```hcl
module "media_storage" {
  source = "../../modules/media_storage"

  user_media_bucket      = "user-media"
  event_media_bucket     = "event-media"
  dailypost_media_bucket = "dailypost-media"
  chat_media_bucket      = "chat-media"
  media_public_base_url  = "http://${var.server_public_ip}:4566"
}
```

- [ ] **Step 3: Patch — notification_lambdas: fix ws_url for Linux Lambda containers**

Find:

```hcl
  ws_url = "ws://localhost:4510/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
```

Replace with:

```hcl
  ws_url = "ws://host.docker.internal:4510/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
```

- [ ] **Step 4: Patch — monitoring: add bind_address and disable anonymous Grafana access**

Find:

```hcl
module "monitoring" {
  source         = "../../modules/monitoring"
  repo_root      = local.repo_root
  image_build_id = null_resource.build_microservice_images.id

  depends_on = [null_resource.build_microservice_images]
}
```

Replace with:

```hcl
module "monitoring" {
  source         = "../../modules/monitoring"
  repo_root      = local.repo_root
  image_build_id = null_resource.build_microservice_images.id
  bind_address             = "0.0.0.0"
  grafana_anonymous_access = "false"

  depends_on = [null_resource.build_microservice_images]
}
```

- [ ] **Step 5: Patch — user microservice: add S3_PUBLIC_ENDPOINT**

In the `module "microservice_user"` block, inside the `environment = {` map, add:

```hcl
    S3_PUBLIC_ENDPOINT       = "http://${var.server_public_ip}:4566"
```

Place it directly after the existing `S3_ENDPOINT` line.

- [ ] **Step 6: Patch — event microservice: add S3_PUBLIC_ENDPOINT and rewrite SQS URL**

In the `module "microservice_event"` block's `environment = {` map:

Add after `S3_ENDPOINT`:
```hcl
    S3_PUBLIC_ENDPOINT            = "http://${var.server_public_ip}:4566"
```

Change:
```hcl
    EVENTS_NOTIFICATION_QUEUE_URL = module.notification_lambdas.events_notification_queue_url
```

to:
```hcl
    EVENTS_NOTIFICATION_QUEUE_URL = replace(module.notification_lambdas.events_notification_queue_url, "localhost", "host.docker.internal")
```

- [ ] **Step 7: Patch — dailypost microservice: add S3_PUBLIC_ENDPOINT**

In `module "microservice_dailypost"`, add after `S3_ENDPOINT`:

```hcl
    S3_PUBLIC_ENDPOINT       = "http://${var.server_public_ip}:4566"
```

- [ ] **Step 8: Patch — chat microservice: add S3_PUBLIC_ENDPOINT**

In `module "microservice_chat"`, add after `S3_ENDPOINT`:

```hcl
    S3_PUBLIC_ENDPOINT       = "http://${var.server_public_ip}:4566"
```

- [ ] **Step 9: Patch — fix websocket_url output**

Find:

```hcl
output "websocket_url" {
  description = "WebSocket URL for frontend clients"
  value       = "ws://localhost:4566/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
}
```

Replace with:

```hcl
output "websocket_url" {
  description = "WebSocket URL for frontend clients"
  value       = "ws://${var.server_public_ip}:4510/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
}
```

- [ ] **Step 10: Commit**

```bash
git add terraform/environments/test/main.tf
git commit -m "feat(test-env): add main.tf with remote server overrides"
```

---

## Task 11: Validate test Terraform environment

**Files:** None (validation only)

- [ ] **Step 1: Initialise the test environment**

```bash
cd terraform/environments/test
terraform init
```

Expected: `Terraform has been successfully initialized!`

- [ ] **Step 2: Run format check**

```bash
terraform fmt -check -recursive
```

If format errors appear, run `terraform fmt -recursive` to fix them, then re-check.

- [ ] **Step 3: Validate configuration**

Create a minimal `terraform.tfvars` for validation only (do not commit):

```bash
cat > /tmp/test-validate.tfvars <<'EOF'
server_public_ip = "1.2.3.4"
EOF
terraform validate -var-file=/tmp/test-validate.tfvars
```

Expected: `Success! The configuration is valid.`

- [ ] **Step 4: Run terraform plan (dry run)**

```bash
terraform plan -var-file=/tmp/test-validate.tfvars
```

Expected: plan output with no errors. You do not need LocalStack running for validate; plan will fail on data sources but fmt/validate are the real checks here.

- [ ] **Step 5: Commit**

No files to commit — validation only. If `terraform fmt` made changes:

```bash
git add terraform/environments/test/
git commit -m "fix(test-env): terraform fmt"
```

---

## Task 12: Create LocalStack remote startup script

**Files:**
- Create: `scripts/localstack-start-remote.sh`

- [ ] **Step 1: Create the script**

```bash
#!/usr/bin/env bash
# LocalStack startup script for the remote test server.
# Run this on the server before terraform apply.
# Requires: Docker Engine >= 20.10, LocalStack Pro auth token set in LOCALSTACK_AUTH_TOKEN.

set -euo pipefail

if [[ -z "${LOCALSTACK_AUTH_TOKEN:-}" ]]; then
  echo "ERROR: LOCALSTACK_AUTH_TOKEN is not set. Export it before running this script."
  exit 1
fi

docker rm -f localstack-main 2>/dev/null || true

docker run -d \
  --name localstack-main \
  --add-host host.docker.internal:host-gateway \
  -e LOCALSTACK_AUTH_TOKEN="${LOCALSTACK_AUTH_TOKEN}" \
  -e ECS_DOCKER_FLAGS="--add-host host.docker.internal:host-gateway" \
  -p 0.0.0.0:4566:4566 \
  -p 0.0.0.0:4510:4510 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  localstack/localstack-pro:latest

echo "Waiting for LocalStack to be ready..."
until docker exec localstack-main awslocal s3 ls >/dev/null 2>&1; do
  sleep 2
done
echo "LocalStack is ready."
```

Save to `scripts/localstack-start-remote.sh` and make executable:

```bash
chmod +x scripts/localstack-start-remote.sh
```

- [ ] **Step 2: Commit**

```bash
git add scripts/localstack-start-remote.sh
git commit -m "feat(ops): add LocalStack startup script for remote server"
```

---

## Task 13: Add npm test-server scripts

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Add scripts to package.json**

In `package.json`, inside the `"scripts"` object, add after the `"device"` entry:

```json
"test-server": "npx expo start --tunnel",
"test-server:direct": "npx expo start --host $SERVER_PUBLIC_IP"
```

The full scripts block should include these two new entries. `test-server` uses Expo's ngrok tunnel (works on any cloud VM regardless of NAT). `test-server:direct` uses a direct IP binding (only works if the server's public IP is assigned to a local interface).

- [ ] **Step 2: Commit**

```bash
git add package.json
git commit -m "feat(frontend): add test-server npm scripts for remote Expo dev server"
```

---

## Self-Review Checklist

Ran against spec `docs/superpowers/specs/2026-05-13-remote-test-environment-design.md`:

| Spec requirement | Covered by |
|---|---|
| §4.1 test/ environment structure (4 files) | Tasks 7, 8, 9, 10 |
| §4.2 server_public_ip variable | Task 7 |
| §4.3a media_storage public URL override | Task 10 step 2 |
| §4.3b notification_lambdas ws_url fix | Task 10 step 3 |
| §4.3c S3_PUBLIC_ENDPOINT for 4 microservices | Tasks 3–6 (Python), Task 10 steps 5–8 (Terraform) |
| §4.3d SQS queue URL rewrite | Task 10 step 6 |
| §4.3e monitoring bind_address | Task 1 + Task 10 step 4 |
| §4.3f websocket_url output fix | Task 10 step 9 |
| §4.4 FRONTEND_HOST in frontend_env_sync.tf | Task 9 |
| §5.1 monitoring bind_address + grafana_anonymous_access | Task 1 |
| §6.1 EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT | Task 2 |
| §7 s3_presigned client in 4 services | Tasks 3–6 |
| §8 LocalStack startup flags | Task 12 |
| §9 Expo Metro test-server scripts | Task 13 |
| §10 .gitignore for terraform.tfvars | Task 7 step 2 |
| seed.tf profile_picture_url parameterisation | Task 8 step 2 |
