# Remote Test Environment Design

**Date:** 2026-05-13
**Status:** Awaiting user approval

---

## 1. Overview

Bubble currently runs exclusively on a developer's local machine: LocalStack on `localhost:4566`, eight microservices on host ports 3001–3008, and Expo Metro on `localhost:8081`. This design specifies the changes required to expose the same stack on a remote Linux server so that external iOS/Android devices and simulators can connect and test the app end-to-end.

**Approach:** Create a new `terraform/environments/test/` environment (Approach A). The local `dev/` environment is preserved unchanged. All shared modules are extended non-destructively via new optional variables; their default values keep the existing dev behaviour intact.

---

## 2. Decisions Fixed During Design

| Decision | Value |
|---|---|
| Terraform execution location | On the remote server |
| Expo Metro execution location | On the remote server |
| Server OS | Linux + Docker Engine (not Docker Desktop) |
| Network access | Publicly open, plain HTTP |
| Web browser testing | Out of scope — no CORS changes needed on API Gateway |
| Kubernetes | Dormant, iptables rules left as-is (pass-through for untagged Docker traffic) |

---

## 3. Architecture Delta

The request flow in dev is:

```
Mobile device (simulator, localhost) → localhost:4566 (API Gateway, LocalStack)
                                     → localhost:4510 (WebSocket, LocalStack)
                                     → localhost:8081 (Expo Metro)
```

In test:

```
Mobile device (physical or iOS Simulator on remote Mac)
  → <server_public_ip>:4566  (API Gateway, LocalStack)
  → <server_public_ip>:4510  (WebSocket, LocalStack)
  → <server_public_ip>:8081  (Expo Metro, --tunnel or --host)
```

Inside the server, container-to-host routing continues to use `host.docker.internal` — the same mechanism as dev — but this requires explicit injection on Linux Docker Engine (see §5).

---

## 4. New Terraform Environment: `terraform/environments/test/`

### 4.1 File Structure

```
terraform/environments/test/
├── main.tf                  # module orchestration — mirrors dev with overrides
├── variables.tf             # new: server_public_ip + smtp_password + geoapify_api_key
├── seed.tf                  # copied from dev unchanged
├── frontend_env_sync.tf     # extended: FRONTEND_HOST injected
└── terraform.tfvars         # on server only, not committed: contains server_public_ip
```

### 4.2 Variables (`variables.tf`)

```hcl
variable "server_public_ip" {
  description = "Public IP of the remote test server. Used to construct media URLs and frontend env."
  type        = string
}

variable "geoapify_api_key" {
  description = "Geoapify API key"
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

`terraform.tfvars` on the server (not committed):

```
server_public_ip = "<actual_server_ip>"
smtp_password    = "<value>"
geoapify_api_key = "<value>"
```

### 4.3 `main.tf` — Module Overrides from Dev

The `test/main.tf` is identical to `dev/main.tf` with the following specific changes:

**a) `module.media_storage` — override public base URL:**

```hcl
module "media_storage" {
  source = "../../modules/media_storage"

  user_media_bucket      = "user-media"
  event_media_bucket     = "event-media"
  dailypost_media_bucket = "dailypost-media"
  chat_media_bucket      = "chat-media"
  media_public_base_url  = "http://${var.server_public_ip}:4566"  # override default localhost
}
```

This propagates the server IP through `MEDIA_PUBLIC_BASE_URL` to all microservices that embed media URLs in DynamoDB records.

**b) `module.notification_lambdas` — fix `ws_url` for Linux Lambda containers:**

```hcl
module "notification_lambdas" {
  ...
  ws_url = "ws://host.docker.internal:4510/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
  ws_execute_api_endpoint = "http://host.docker.internal:4566/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
}
```

In dev, `ws_url` uses `localhost:4510`. Inside a Lambda container on Linux Docker Engine, `localhost` refers to the container itself — port 4510 is not there. `host.docker.internal:4510` resolves to the host (provided §5.1 is in place), where LocalStack's WebSocket gateway listens.

**c) Microservice env vars — add `S3_PUBLIC_ENDPOINT`:**

The four microservices that generate presigned URLs (user, event, dailypost, chat) each receive a new env var:

```hcl
S3_PUBLIC_ENDPOINT = "http://${var.server_public_ip}:4566"
```

`S3_ENDPOINT` (used for all internal S3 SDK calls, i.e. `host.docker.internal:4566`) stays unchanged. `S3_PUBLIC_ENDPOINT` is used only when constructing presigned URLs returned to clients — see §7.

**d) SQS queue URL rewrite:**

LocalStack generates SQS queue URLs as `http://localhost:4566/000000000000/<queue>`. When this URL is passed as `EVENTS_NOTIFICATION_QUEUE_URL` to the event microservice's ECS container, `localhost` refers to the container, not the host, causing the SQS publish to fail.

Fix in `test/main.tf` at the point where the output is consumed:

```hcl
module "microservice_event" {
  ...
  environment = {
    ...
    EVENTS_NOTIFICATION_QUEUE_URL = replace(
      module.notification_lambdas.events_notification_queue_url,
      "localhost",
      "host.docker.internal"
    )
    ...
  }
}
```

The Terraform `replace()` function rewrites the URL at plan time. No module change is needed.

**e) `module.monitoring` — bind to all interfaces:**

```hcl
module "monitoring" {
  source         = "../../modules/monitoring"
  repo_root      = local.repo_root
  image_build_id = null_resource.build_microservice_images.id
  bind_address   = "0.0.0.0"   # new variable — see §5.1
}
```

**f) `output "websocket_url"` — corrected:**

Dev currently outputs `ws://localhost:4566/...` (wrong port). Test corrects this:

```hcl
output "websocket_url" {
  value = "ws://${var.server_public_ip}:4510/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
}
```

### 4.4 `frontend_env_sync.tf` — Inject `FRONTEND_HOST`

The provisioner's `environment` block gains one entry:

```hcl
environment = {
  TF_COGNITO_CLIENT_ID    = module.cognito.cognito_client_id
  TF_COGNITO_USER_POOL_ID = module.cognito.cognito_user_pool_id
  TF_COGNITO_DOMAIN       = module.cognito.cognito_domain
  TF_API_GATEWAY_URL      = module.apigateway.api_gateway_url
  TF_API_GATEWAY_ID       = module.apigateway.rest_api_id
  TF_WS_API_ID            = module.websocket_api.ws_api_id
  FRONTEND_HOST           = var.server_public_ip   # new — was missing, defaulted to localhost
}
```

Without this, the sync script writes `localhost`-based URLs into `.env.local`, which external devices cannot reach.

---

## 5. Module Changes

### 5.1 `terraform/modules/monitoring/` — `bind_address` variable

**`variables.tf`** — add:

```hcl
variable "bind_address" {
  description = "Host IP to bind monitoring container ports. Use 127.0.0.1 for local-only access, 0.0.0.0 to expose publicly."
  type        = string
  default     = "127.0.0.1"
}
```

**`main.tf`** — substitute the hardcoded `127.0.0.1` binding in Prometheus and Grafana:

```hcl
# Prometheus — was: -p 127.0.0.1:${var.prometheus_port}:9090
-p ${var.bind_address}:${var.prometheus_port}:9090

# Grafana — was: -p 127.0.0.1:${var.grafana_port}:3000
-p ${var.bind_address}:${var.grafana_port}:3000
```

Blackbox and cAdvisor already use `0.0.0.0` bindings — no change.

Default of `127.0.0.1` means the existing `dev/` environment is unaffected.

**Security note:** With `bind_address = "0.0.0.0"` and Grafana's `GF_AUTH_ANONYMOUS_ENABLED=true`, the monitoring dashboard is publicly readable. The test environment's `main.tf` must add `GF_AUTH_ANONYMOUS_ENABLED=false` to the Grafana container environment. This is passed via the monitoring module as an additional variable or directly in the `docker run` command within `main.tf`.

---

## 6. Script Changes

### 6.1 `scripts/sync-frontend-env.sh` — Add missing Cognito auth endpoint

The `.env.local` template gains one line:

```bash
EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT=http://${HOST}:4566
```

**Location:** after the existing `EXPO_PUBLIC_COGNITO_CLIENT_ID` line.

`AuthContext.tsx:35` reads:
```typescript
process.env.EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT ?? 'http://localhost:4566'
```

Without this env var, the Cognito SDK falls back to `localhost:4566` — which on a remote device refers to the device itself, not the server. The fix applies to both `dev` and `test` environments (it is also correct in dev since `HOST` defaults to `localhost`).

---

## 7. Microservice Changes — Presigned URL S3 Client

**Affected files:**
- `microservices/user/dynamo.py`
- `microservices/event/dynamo.py`
- `microservices/dailypost/` — the file that initialises the S3 client (`dynamo.py` or `main.py`; grep `generate_presigned_url` to locate the call site)
- `microservices/chat/main.py` (S3 client initialised inline)

**Problem:** All four use a single S3 client initialized with `endpoint_url=os.getenv("S3_ENDPOINT")` (= `http://host.docker.internal:4566`). `generate_presigned_url()` embeds the client's `endpoint_url` in the URL it returns. External devices receive a URL pointing at `host.docker.internal:4566`, which they cannot resolve.

**Fix pattern (identical across all four services):**

```python
import os
import boto3

_aws_kwargs = dict(
    region_name=os.getenv("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)

# Internal client: used for all SDK operations (GetObject, PutObject, etc.)
s3 = boto3.client("s3", endpoint_url=os.getenv("S3_ENDPOINT") or None, **_aws_kwargs)

# Presigned URL client: endpoint becomes the base of URLs returned to clients.
# S3_PUBLIC_ENDPOINT defaults to S3_ENDPOINT when not set (preserves dev behaviour).
_s3_public_endpoint = os.getenv("S3_PUBLIC_ENDPOINT") or os.getenv("S3_ENDPOINT") or None
s3_presigned = boto3.client("s3", endpoint_url=_s3_public_endpoint, **_aws_kwargs)
```

All calls to `generate_presigned_url()` are changed from `s3.generate_presigned_url(...)` to `s3_presigned.generate_presigned_url(...)`. All other S3 calls (`put_object`, `head_object`, etc.) remain on the internal `s3` client.

In dev, `S3_PUBLIC_ENDPOINT` is not set, so `s3_presigned` falls back to `S3_ENDPOINT` (`host.docker.internal:4566`) — which works for the iOS simulator on `localhost` because `sync-frontend-env.sh` already remaps the host IP. In test, `S3_PUBLIC_ENDPOINT=http://<server_public_ip>:4566` and presigned URLs are externally reachable.

**Variable naming per service in `test/main.tf`:**

| Service | Existing env key | New env key |
|---------|-----------------|-------------|
| user | `S3_ENDPOINT = "http://host.docker.internal:4566"` | `S3_PUBLIC_ENDPOINT = "http://${var.server_public_ip}:4566"` |
| event | `S3_ENDPOINT = "http://host.docker.internal:4566"` | `S3_PUBLIC_ENDPOINT = "http://${var.server_public_ip}:4566"` |
| dailypost | `S3_ENDPOINT = "http://host.docker.internal:4566"` | `S3_PUBLIC_ENDPOINT = "http://${var.server_public_ip}:4566"` |
| chat | `S3_ENDPOINT = "http://host.docker.internal:4566"` | `S3_PUBLIC_ENDPOINT = "http://${var.server_public_ip}:4566"` |

---

## 8. LocalStack Container Startup (Outside Terraform)

These changes are not managed by Terraform. They must be applied to the `docker run` command or `docker-compose.yml` used to start LocalStack on the server. The container must be named `localstack-main` (existing convention).

**Required additions:**

```bash
docker run -d \
  --name localstack-main \
  --add-host host.docker.internal:host-gateway \          # (1)
  -e ECS_DOCKER_FLAGS="--add-host host.docker.internal:host-gateway" \  # (2)
  -e LOCALSTACK_AUTH_TOKEN=<token> \
  -p 0.0.0.0:4566:4566 \                                 # (3)
  -p 0.0.0.0:4510:4510 \                                 # (4)
  -v /var/run/docker.sock:/var/run/docker.sock \
  localstack/localstack-pro:latest
```

| Flag | Purpose |
|------|---------|
| `(1) --add-host host.docker.internal:host-gateway` | Enables LocalStack itself (API Gateway HTTP_PROXY integrations, Lambda env) to resolve `host.docker.internal` to the host. Requires Docker Engine ≥ 20.10. |
| `(2) ECS_DOCKER_FLAGS` | Propagated by LocalStack to every ECS task container it spawns. All 8 microservice containers resolve `host.docker.internal` for DynamoDB, Cognito, S3, inter-service calls. Also applies to Lambda containers (Google Auth, WS handler, notification Lambdas). |
| `(3) 0.0.0.0:4566` | Binds the API/REST/S3/Cognito port to all interfaces. Without this, only `localhost` can reach it. |
| `(4) 0.0.0.0:4510` | Binds the WebSocket gateway port to all interfaces. |

**Note on `host-gateway`:** On Linux Docker Engine ≥ 20.10, `host-gateway` is a special alias that resolves to the host's Docker bridge gateway IP (typically `172.17.0.1`). If the Docker version on the server is older, replace `host-gateway` with the explicit gateway IP from `ip route show | grep docker0`.

---

## 9. Expo Metro Server

The Metro bundler must run on the server and be reachable from external devices. There are two viable options depending on whether the server's public IP is assigned to a local network interface or is NAT'd by the cloud provider.

**Option A — Direct host binding (public IP on a local interface):**

```bash
npx expo start --host <server_public_ip>
```

Works when `ip addr show` lists the public IP on an interface. Port 8081 must be reachable from external IPs.

**Option B — Expo tunnel / ngrok (NAT'd public IP, recommended for cloud VMs):**

```bash
npx expo start --tunnel
```

Uses ngrok via Expo's tunnel infrastructure. The bundle URL is a public ngrok address; no port binding to the public IP is needed. Requires an Expo account with tunnel access. This is the safe default for any cloud VM where the public IP is NAT'd (AWS EC2, GCP GCE, etc.).

**New npm script to add (`package.json`):**

```json
"test-server": "npx expo start --tunnel",
"test-server:direct": "npx expo start --host $SERVER_PUBLIC_IP"
```

The `.env.local` API/WS URLs (pointing at the server IP on port 4566/4510) are independent of how Metro delivers the JS bundle — they are baked into the bundle at start time and remain correct regardless of whether `--tunnel` or `--host` is used.

---

## 10. Server Prerequisites

Before running `terraform apply`:

```
Docker Engine ≥ 20.10
Node.js ≥ 18 (for Expo)
Terraform ≥ 1.5
LocalStack Pro running (see §8)
Ports 4566, 4510, 8081 reachable from the internet (iptables INPUT policy ACCEPT confirmed)
```

**Terraform state:** The state file will live at `terraform/environments/test/terraform.tfstate` on the server. This server must not be treated as ephemeral. If the server is a cloud VM, back up the state file to object storage (e.g. S3 bucket or GCS) by adding a `terraform { backend "s3" { ... } }` block before first use, or accept the risk of manual state recovery on VM loss.

---

## 11. Feature Support Matrix

| Feature | Test Environment | Notes |
|---------|-----------------|-------|
| Email/password auth | ✅ Full | No change |
| Registration + email verification | ✅ Full | SMTP port 587 outbound confirmed open |
| Password reset via email | ✅ Full | |
| Google Sign-In | ✅ Full (native dev build) | DEV_BYPASS accepts real Google tokens, real payload extracted |
| Google Sign-In | ❌ Not supported (Expo Go) | Pre-existing native module constraint |
| Feed, events, social graph, chats | ✅ Full | All behind API Gateway |
| Media upload (presigned PUT URLs) | ✅ Full (after §7 applied) | `S3_PUBLIC_ENDPOINT` fix required |
| Media read (public S3 URLs) | ✅ Full (after §4.3a applied) | `MEDIA_PUBLIC_BASE_URL` must use server IP |
| WebSocket connection (client → server) | ✅ Full | Port 4510 publicly exposed |
| WebSocket server push (notifications) | ⚠️ Partially reliable | Connection IDs in DynamoDB go stale on mobile network changes; no retry/recovery mechanism |
| Monitoring (Prometheus, Grafana) | ✅ Full (after §5.1 applied) | Grafana anonymous access disabled in test |
| Location / Geoapify | ✅ Full | External API, server has internet access |
| E2EE key infrastructure | ✅ Full | Backend-agnostic |

---

## 12. Port Reference

| Port | Service | Binding in test | Public? |
|------|---------|----------------|---------|
| 4566 | LocalStack (API Gateway, Cognito, S3, DynamoDB) | `0.0.0.0:4566` | Yes |
| 4510 | LocalStack WebSocket gateway | `0.0.0.0:4510` | Yes |
| 8081 | Expo Metro bundler | `0.0.0.0:8081` or ngrok tunnel | Yes |
| 9090 | Prometheus | `0.0.0.0:9090` | Yes (monitoring access) |
| 3000 | Grafana | `0.0.0.0:3000` | Yes (anonymous access disabled) |
| 9115 | Blackbox exporter | `0.0.0.0:9115` | Yes (internal tool) |
| 8080 | cAdvisor | `0.0.0.0:8080` | Yes (runs on Linux only) |
| 3001–3008 | Microservices (ECS tasks) | host-bound | **No** — internal only, behind API Gateway |

---

## 13. Change Inventory by Artifact

| Artifact | Change | Breaking dev? |
|----------|--------|--------------|
| `terraform/environments/test/` | New environment (4 files) | No |
| `terraform/modules/monitoring/variables.tf` | Add `bind_address` variable (default `127.0.0.1`) | No |
| `terraform/modules/monitoring/main.tf` | Use `var.bind_address` for Prometheus/Grafana port binding | No |
| `scripts/sync-frontend-env.sh` | Add `EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT` to `.env.local` template | No (correct in dev too) |
| `microservices/user/dynamo.py` | Add `s3_presigned` client using `S3_PUBLIC_ENDPOINT` | No |
| `microservices/event/dynamo.py` | Add `s3_presigned` client using `S3_PUBLIC_ENDPOINT` | No |
| `microservices/dailypost/main.py` | Add `s3_presigned` client using `S3_PUBLIC_ENDPOINT` | No |
| `microservices/chat/main.py` | Add `s3_presigned` client using `S3_PUBLIC_ENDPOINT` | No |
| `package.json` | Add `test-server` and `test-server:direct` scripts | No |
| LocalStack docker run (server) | Add `--add-host`, `ECS_DOCKER_FLAGS`, public port bindings | N/A |
