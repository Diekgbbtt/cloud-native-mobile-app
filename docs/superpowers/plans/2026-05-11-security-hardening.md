# Security Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix six security vulnerabilities: open ECS security group, unauthenticated profile-upload-url endpoint, overpermissive IAM on the WebSocket Lambda, missing JWT signature verification in microservices, S3 object key path traversal, and missing API Gateway rate limiting.

**Architecture:** All fixes are independent and target different layers — Terraform network config, API Gateway route config, IAM policy, shared Python auth middleware, microservice input validation, and WAF config. Sequenced from infrastructure layer inward; each task can be committed independently. No new abstractions are introduced beyond what is required.

**Note on CORS (vulnerability c):** The CORS wildcard in the FastAPI microservices is a non-issue. The Expo app exclusively talks to API Gateway; the microservices are only called server-side by API Gateway via `host.docker.internal`. CORS is a browser-enforced mechanism that has no effect on server-to-server calls. Once Task 1 restricts the security group to the VPC CIDR, no external caller can reach the microservice ports at all, making the CORS setting moot. No code change is required.

**Tech Stack:** Terraform (HCL), LocalStack Pro, AWS ECS / API Gateway / DynamoDB / IAM.

---

## File Map

| File | What changes |
|---|---|
| `terraform/environments/dev/main.tf` | Restrict SG ingress CIDR; pass `connections_table_arn` to `websocket_api` module |
| `terraform/modules/microservices/user/main.tf` | `assign_public_ip = false` |
| `terraform/modules/microservices/feed/main.tf` | `assign_public_ip = false` |
| `terraform/modules/microservices/newsletter/main.tf` | `assign_public_ip = false` |
| `terraform/modules/microservices/event/main.tf` | `assign_public_ip = false` |
| `terraform/modules/microservices/chat/main.tf` | `assign_public_ip = false` |
| `terraform/modules/microservices/dailypost/main.tf` | `assign_public_ip = false` |
| `terraform/modules/microservices/social/main.tf` | `assign_public_ip = false` |
| `terraform/modules/microservices/location/main.tf` | `assign_public_ip = false` |
| `terraform/modules/apigateway/apigateway.tf` | Remove `user/media_profile_upload_url/POST` from `public_method_keys` |
| `terraform/modules/dynamodb/dynamodb.tf` | Add `output "connections_table_arn"` |
| `terraform/modules/websocket_api/variables.tf` | Add `connections_table_arn` variable |
| `terraform/modules/websocket_api/main.tf` | Replace `Resource = "*"` with the table ARN |
| `microservices/_shared/authn.py` | Replace base64-only JWT decode with signature-verified `jose.jwt.decode` |
| `microservices/user/requirements.txt` | Add `python-jose[cryptography]` and `httpx` |
| `microservices/feed/requirements.txt` | Add `python-jose[cryptography]` |
| `microservices/event/requirements.txt` | Add `python-jose[cryptography]` |
| `microservices/dailypost/requirements.txt` | Add `python-jose[cryptography]` |
| `microservices/social/requirements.txt` | Add `python-jose[cryptography]` |
| `terraform/environments/dev/main.tf` | Add `COGNITO_JWKS_URL` local + inject into feed, event, dailypost, social modules |
| `microservices/user/main.py` | Sanitize `req.file_name` with `os.path.basename` |
| `microservices/event/main.py` | Sanitize `req.file_name` with `os.path.basename` |
| `terraform/modules/apigateway/apigateway.tf` | Add rate-based WAF rule (priority 4, 100 req/5 min per IP on `/user/`) |

---

## Task 1: Restrict ECS Security Group and Disable Public IPs

**Files:**
- Modify: `terraform/environments/dev/main.tf:344-349`
- Modify: `terraform/modules/microservices/user/main.tf:62`
- Modify: `terraform/modules/microservices/feed/main.tf:62`
- Modify: `terraform/modules/microservices/newsletter/main.tf:62`
- Modify: `terraform/modules/microservices/event/main.tf:62`
- Modify: `terraform/modules/microservices/chat/main.tf:62`
- Modify: `terraform/modules/microservices/dailypost/main.tf:62`
- Modify: `terraform/modules/microservices/social/main.tf:62`
- Modify: `terraform/modules/microservices/location/main.tf:62`

**Context:** The security group at `terraform/environments/dev/main.tf:344-349` currently allows inbound TCP from `0.0.0.0/0` on all ports, and all microservice ECS task definitions have `assign_public_ip = true`. Together, anyone who discovers a task's public IP can call any microservice port directly without going through API Gateway (and therefore without Cognito auth). Fix: restrict ingress to the VPC CIDR (`10.20.0.0/16`) and set `assign_public_ip = false` so no public IP is assigned in the first place.

- [ ] **Step 1: Restrict security group ingress to VPC CIDR**

In `terraform/environments/dev/main.tf`, locate the `aws_security_group.microservices` resource (lines 340–357) and change the ingress `cidr_blocks` from `["0.0.0.0/0"]` to the VPC CIDR:

```hcl
resource "aws_security_group" "microservices" {
  name   = "dev-microservices"
  vpc_id = aws_vpc.dev.id

  ingress {
    from_port   = 0
    to_port     = 65535
    protocol    = "tcp"
    cidr_blocks = [local.microservice_network.vpc_cidr]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
```

`local.microservice_network.vpc_cidr` is already defined as `"10.20.0.0/16"` at line 56.

- [ ] **Step 2: Set `assign_public_ip = false` in all 8 microservice modules**

In each of the following files, change `assign_public_ip = true` to `assign_public_ip = false`. The relevant block is the `network_configuration` block (around line 59–63 in each file):

```hcl
  network_configuration {
    subnets          = var.subnets
    security_groups  = var.security_groups
    assign_public_ip = false
  }
```

Files to change (same edit in each):
- `terraform/modules/microservices/user/main.tf`
- `terraform/modules/microservices/feed/main.tf`
- `terraform/modules/microservices/newsletter/main.tf`
- `terraform/modules/microservices/event/main.tf`
- `terraform/modules/microservices/chat/main.tf`
- `terraform/modules/microservices/dailypost/main.tf`
- `terraform/modules/microservices/social/main.tf`
- `terraform/modules/microservices/location/main.tf`

- [ ] **Step 3: Format and validate**

```bash
cd terraform/environments/dev
terraform fmt -recursive ../../modules/microservices/
terraform fmt .
terraform validate
```

Expected: `Success! The configuration is valid.`

- [ ] **Step 4: Plan — confirm no unintended destroys**

```bash
cd terraform/environments/dev
terraform plan 2>&1 | grep -E "Plan:|will be|must be"
```

Expected: changes to `aws_security_group.microservices` and the ECS services. No `destroy` on DynamoDB tables, Cognito, or API Gateway resources.

- [ ] **Step 5: Commit**

```bash
git add terraform/environments/dev/main.tf \
        terraform/modules/microservices/user/main.tf \
        terraform/modules/microservices/feed/main.tf \
        terraform/modules/microservices/newsletter/main.tf \
        terraform/modules/microservices/event/main.tf \
        terraform/modules/microservices/chat/main.tf \
        terraform/modules/microservices/dailypost/main.tf \
        terraform/modules/microservices/social/main.tf \
        terraform/modules/microservices/location/main.tf
git commit -m "fix(security): restrict ECS security group to VPC CIDR and disable public IPs"
```

---

## Task 2: Remove profile-upload-url from Public Routes

**Files:**
- Modify: `terraform/modules/apigateway/apigateway.tf:324-332`

**Context:** `terraform/modules/apigateway/apigateway.tf:326` lists `"user/media_profile_upload_url/POST"` in `public_method_keys`, meaning it bypasses the Cognito authorizer. This endpoint issues presigned S3 PUT URLs — anonymous callers can use your S3 bucket for free file storage or malware hosting. The endpoint should require a valid Cognito JWT like all other authenticated routes.

- [ ] **Step 1: Remove the route from `public_method_keys`**

In `terraform/modules/apigateway/apigateway.tf`, find the `public_method_keys` local (lines 324–332) and remove the `media_profile_upload_url` entry:

```hcl
  public_method_keys = toset([
    "user/register/POST",
    "user/check_username/GET",
    "user/send_verification_code/POST",
    "user/verify_code/POST",
    "user/send_password_reset/POST",
    "user/reset_password/POST"
  ])
```

- [ ] **Step 2: Format and validate**

```bash
cd terraform/environments/dev
terraform fmt ../../modules/apigateway/
terraform validate
```

Expected: `Success! The configuration is valid.`

- [ ] **Step 3: Plan — confirm only API Gateway method changes**

```bash
cd terraform/environments/dev
terraform plan 2>&1 | grep -E "aws_api_gateway_method|Plan:"
```

Expected: updates to the `aws_api_gateway_method` resource for `user/media_profile_upload_url/POST` (authorization type changes from `NONE` to `COGNITO_USER_POOLS`). No other resource types destroyed.

- [ ] **Step 4: Commit**

```bash
git add terraform/modules/apigateway/apigateway.tf
git commit -m "fix(security): require Cognito auth on profile-upload-url endpoint"
```

---

## Task 3: Scope WebSocket Lambda IAM to Connections Table ARN

**Files:**
- Modify: `terraform/modules/dynamodb/dynamodb.tf` — add `output "connections_table_arn"`
- Modify: `terraform/modules/websocket_api/variables.tf` — add `connections_table_arn` variable
- Modify: `terraform/modules/websocket_api/main.tf:32` — replace `Resource = "*"` with the table ARN
- Modify: `terraform/environments/dev/main.tf:255-262` — pass `connections_table_arn` to the `websocket_api` module

**Context:** The WebSocket Lambda's IAM inline policy at `terraform/modules/websocket_api/main.tf:32` grants DynamoDB permissions on `Resource = "*"` — every table in the account. The Lambda only ever touches the `Connections` table (env var `CONNECTIONS_TABLE = var.connections_table`). Fix: pass the specific table ARN in from the caller and scope the policy to that ARN.

- [ ] **Step 1: Add `connections_table_arn` output to the DynamoDB module**

The `Connections` table resource is at `terraform/modules/dynamodb/dynamodb.tf:225`. Append an output at the end of that file:

```hcl
output "connections_table_arn" {
  value = aws_dynamodb_table.connections.arn
}
```

- [ ] **Step 2: Add `connections_table_arn` variable to the websocket_api module**

`terraform/modules/websocket_api/variables.tf` currently has one variable (`connections_table`). Append:

```hcl
variable "connections_table_arn" {
  description = "ARN of the Connections DynamoDB table"
  type        = string
}
```

- [ ] **Step 3: Scope the IAM policy to the specific table ARN**

In `terraform/modules/websocket_api/main.tf`, replace the inline policy statement (lines 29–33):

```hcl
    Statement = [{
      Effect   = "Allow"
      Action   = ["dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:UpdateItem", "dynamodb:GetItem", "dynamodb:Query"]
      Resource = var.connections_table_arn
    }]
```

- [ ] **Step 4: Pass the ARN from the dev environment**

In `terraform/environments/dev/main.tf`, find `module "websocket_api"` (line 255) and add the new argument:

```hcl
module "websocket_api" {
  source     = "../../modules/websocket_api"
  depends_on = [module.dynamodb]

  connections_table     = "Connections"
  connections_table_arn = module.dynamodb.connections_table_arn
  ...
}
```

(`module.dynamodb` already exists; the ARN output is now exposed after Step 1.)

- [ ] **Step 5: Format and validate**

```bash
cd terraform/environments/dev
terraform fmt -recursive ../../modules/dynamodb/ ../../modules/websocket_api/
terraform fmt .
terraform validate
```

Expected: `Success! The configuration is valid.`

- [ ] **Step 6: Plan — confirm only IAM policy changes**

```bash
cd terraform/environments/dev
terraform plan 2>&1 | grep -E "aws_iam_role_policy|Plan:"
```

Expected: in-place update to `aws_iam_role_policy.ws_lambda_inline`. No destroy on Lambda, DynamoDB tables, or API Gateway.

- [ ] **Step 7: Commit**

```bash
git add terraform/modules/dynamodb/dynamodb.tf \
        terraform/modules/websocket_api/variables.tf \
        terraform/modules/websocket_api/main.tf \
        terraform/environments/dev/main.tf
git commit -m "fix(security): scope WebSocket Lambda IAM to Connections table ARN only"
```

---

## Task 4: Add JWT Signature Verification to Microservices

**Files:**
- Modify: `microservices/_shared/authn.py`
- Modify: `microservices/user/requirements.txt`
- Modify: `microservices/feed/requirements.txt`
- Modify: `microservices/event/requirements.txt`
- Modify: `microservices/dailypost/requirements.txt`
- Modify: `microservices/social/requirements.txt`
- Modify: `terraform/environments/dev/main.tf` — add `COGNITO_JWKS_URL` local and env var to feed, event, dailypost, social modules (user already has the Cognito vars)

**Context:** `microservices/_shared/authn.py` — `sub_from_bearer` decodes the JWT payload by base64-splitting without verifying the signature. Any caller that can reach a microservice directly can craft a token with any `sub` value and bypass the ownership checks. Fix: replace the decode with `python-jose` signature verification against the Cognito JWKS endpoint. The user service already receives `COGNITO_USER_POOL_ID` and `COGNITO_ENDPOINT`; the other four services need a new `COGNITO_JWKS_URL` env var. A `COGNITO_JWKS_URL` local in `dev/main.tf` builds the URL once from `module.cognito.cognito_user_pool_id`.

> **Note for execution:** This task modifies Python microservice code. Per CLAUDE.md, delegate to `tdd-micro-test-runner` before implementing. Input contract: `service=user, feature_description="JWT signature verification in _shared/authn.py using python-jose against COGNITO_JWKS_URL", affected_files=["microservices/_shared/authn.py"]`.

- [ ] **Step 1: Add `python-jose[cryptography]` to all five service requirements files**

In each file listed below, append the following line:
```
python-jose[cryptography]==3.3.0
```

Files:
- `microservices/feed/requirements.txt`
- `microservices/event/requirements.txt`
- `microservices/dailypost/requirements.txt`
- `microservices/social/requirements.txt`

For `microservices/user/requirements.txt`, append both (user service has no httpx yet):
```
python-jose[cryptography]==3.3.0
httpx==0.27.2
```

- [ ] **Step 2: Add `COGNITO_JWKS_URL` local to `terraform/environments/dev/main.tf`**

In `terraform/environments/dev/main.tf`, find the `locals` block (line 53) and add a new key:

```hcl
locals {
  microservice_network = { ... }  # existing, keep as-is

  cognito_jwks_url = "http://host.docker.internal:4566/${module.cognito.cognito_user_pool_id}/.well-known/jwks.json"
}
```

- [ ] **Step 3: Inject `COGNITO_JWKS_URL` into the four services that lack it**

The user module already has `COGNITO_USER_POOL_ID` and `COGNITO_ENDPOINT` at line 382. For the user service, add instead:
```hcl
    COGNITO_JWKS_URL = local.cognito_jwks_url
```

For `module "microservice_feed"` (line 394), `module "microservice_event"` (line 445), `module "microservice_dailypost"` (line 502), and `module "microservice_social"` (line 532), add inside their `environment` blocks:
```hcl
    COGNITO_JWKS_URL = local.cognito_jwks_url
```

- [ ] **Step 4: Rewrite `microservices/_shared/authn.py`**

Replace the entire file with:

```python
import os
from functools import lru_cache

import httpx
from fastapi import Header, HTTPException
from jose import JWTError, jwt


@lru_cache(maxsize=1)
def _jwks() -> dict:
    url = os.environ["COGNITO_JWKS_URL"]
    resp = httpx.get(url, timeout=5)
    resp.raise_for_status()
    return resp.json()


def get_caller_id(authorization: str = Header(..., alias="Authorization")) -> str:
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Invalid or missing authorization token")
    token = authorization[7:]
    try:
        payload = jwt.decode(token, _jwks(), algorithms=["RS256"])
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or missing authorization token")
    sub = payload.get("sub")
    if not sub:
        raise HTTPException(status_code=401, detail="Token missing sub claim")
    return sub
```

`sub_from_bearer` is removed — it was only used internally and is replaced entirely by `jose.jwt.decode`.

- [ ] **Step 5: Run existing unit tests to confirm no regressions**

The unit tests in `microservices/test/` mock DynamoDB but call routes that depend on `get_caller_id`. They pass a hardcoded `Authorization` header. After this change, the test fixtures must also set `COGNITO_JWKS_URL` and either mock `_jwks()` or use a real test token. Check how existing tests handle the auth header:

```bash
cd microservices/test
source .venv/bin/activate
pytest -x -q 2>&1 | tail -20
```

If tests fail with `KeyError: COGNITO_JWKS_URL` or JWKS fetch errors, the `conftest.py` needs a monkeypatch for `_jwks`. Add to `microservices/test/conftest.py`:

```python
import pytest
from unittest.mock import patch

@pytest.fixture(autouse=True)
def mock_jwks():
    # Tests don't verify signatures; patch _jwks to return an empty key set.
    # Routes that call get_caller_id receive a pre-decoded Authorization header
    # via the test client — the jose.jwt.decode path is not exercised in unit tests.
    with patch("_shared.authn._jwks", return_value={"keys": []}):
        yield
```

If the existing test clients pass raw JWT strings (not signed), also patch `jose.jwt.decode` to return the decoded payload directly:

```python
import base64, json

def _fake_decode(token, *args, **kwargs):
    payload_b64 = token.split(".")[1]
    padding = (4 - len(payload_b64) % 4) % 4
    return json.loads(base64.urlsafe_b64decode(payload_b64 + "=" * padding))

@pytest.fixture(autouse=True)
def mock_jwks():
    with patch("_shared.authn._jwks", return_value={"keys": []}), \
         patch("_shared.authn.jwt.decode", side_effect=_fake_decode):
        yield
```

Re-run after adding the fixture:
```bash
pytest -x -q 2>&1 | tail -10
```
Expected: all tests pass.

- [ ] **Step 6: Format and validate Terraform**

```bash
cd terraform/environments/dev
terraform fmt .
terraform validate
```

Expected: `Success! The configuration is valid.`

- [ ] **Step 7: Commit**

```bash
git add microservices/_shared/authn.py \
        microservices/user/requirements.txt \
        microservices/feed/requirements.txt \
        microservices/event/requirements.txt \
        microservices/dailypost/requirements.txt \
        microservices/social/requirements.txt \
        terraform/environments/dev/main.tf
git commit -m "fix(security): verify JWT signature via Cognito JWKS in all microservices"
```

---

## Task 5: Sanitize S3 Object Key Filenames

**Files:**
- Modify: `microservices/user/main.py:529`
- Modify: `microservices/event/main.py:1143`

**Context:** Both presigned URL endpoints build the S3 object key by interpolating a user-supplied `file_name` directly: `f"{req.user_id}/{req.file_name}"`. A caller can send `file_name = "../other_user_id/profile.jpg"` to write into another user's S3 prefix. `os.path.basename` strips all directory components, leaving only the final filename.

> **Note for execution:** This task modifies Python microservice code. Per CLAUDE.md, delegate to `tdd-micro-test-runner` before implementing. Input contract: `service=user, feature_description="sanitize req.file_name with os.path.basename in profile_upload_url endpoint to prevent path traversal", affected_files=["microservices/user/main.py"]`.

- [ ] **Step 1: Fix `user/main.py`**

At line 529 in `microservices/user/main.py`, change:

```python
    object_key = f"{req.user_id}/{req.file_name}"
```

to:

```python
    object_key = f"{req.user_id}/{os.path.basename(req.file_name)}"
```

`os` is not imported at module level in `user/main.py` (it is only imported inside function bodies). Add at the top of the file, after the existing imports (after line 16):

```python
import os
```

- [ ] **Step 2: Fix `event/main.py`**

At line 1143 in `microservices/event/main.py`, change:

```python
    object_key = f"{req.event_id}/{req.file_name}"
```

to:

```python
    object_key = f"{req.event_id}/{os.path.basename(req.file_name)}"
```

Check whether `import os` exists at module level in `event/main.py`; add it if absent.

- [ ] **Step 3: Run unit tests**

```bash
cd microservices/test
source .venv/bin/activate
pytest -x -q 2>&1 | tail -10
```

Expected: all tests pass.

- [ ] **Step 4: Commit**

```bash
git add microservices/user/main.py microservices/event/main.py
git commit -m "fix(security): sanitize presigned URL filenames to prevent S3 path traversal"
```

---

## Task 6: Add WAF Rate-Based Rule on User Endpoints

**Files:**
- Modify: `terraform/modules/apigateway/apigateway.tf` — add a rate-based rule after the existing four rules (priority 4)

**Context:** The WAF has four managed rule groups but no rate limiting. The `/user/` path group covers all auth endpoints (login, send_verification_code, reset_password, etc.) and is the highest-value brute-force target. Fix: add a `rate_based_statement` rule that blocks IPs sending more than 100 requests in a 5-minute window to any `/user/` path.

**LocalStack note:** LocalStack WAF stores the rule in state correctly but does not enforce rate-based rules at runtime. The rule has no behavioral effect in the dev environment. It will enforce in real AWS.

- [ ] **Step 1: Add the rate-based rule to `terraform/modules/apigateway/apigateway.tf`**

In `aws_wafv2_web_acl.aws_api_gateway_waf` (line 399 in `dev/main.tf`, but the resource is defined in `apigateway.tf`), add this rule block after the last existing rule (after the closing `}` of `AWS-AWSManagedRulesAmazonIpReputationList`, before the closing `}` of the web ACL resource):

```hcl
  rule {
    name     = "RateLimitUserEndpoints"
    priority = 4

    action {
      block {}
    }

    statement {
      rate_based_statement {
        limit              = 100
        aggregate_key_type = "IP"

        scope_down_statement {
          byte_match_statement {
            search_string = "/user/"
            field_to_match {
              uri_path {}
            }
            text_transformation {
              priority = 0
              type     = "LOWERCASE"
            }
            positional_constraint = "STARTS_WITH"
          }
        }
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = false
      metric_name                = "rate-limit-user-endpoints"
      sampled_requests_enabled   = false
    }
  }
```

Note: rate-based rules use `action { block {} }` (not `override_action`) because they are not managed rule groups.

- [ ] **Step 2: Format and validate**

```bash
cd terraform/environments/dev
terraform fmt ../../modules/apigateway/
terraform validate
```

Expected: `Success! The configuration is valid.`

- [ ] **Step 3: Plan — confirm only WAF ACL changes**

```bash
cd terraform/environments/dev
terraform plan 2>&1 | grep -E "aws_wafv2_web_acl|Plan:"
```

Expected: in-place update to `aws_wafv2_web_acl.aws_api_gateway_waf`. No other resource types destroyed.

- [ ] **Step 4: Commit**

```bash
git add terraform/modules/apigateway/apigateway.tf
git commit -m "fix(security): add WAF rate-based rule — 100 req/5 min per IP on /user/ endpoints"
```

---

## Task 7: End-to-End Validation

**Context:** Run `terraform apply` against LocalStack to deploy all infrastructure fixes and verify the app still functions correctly. The microservice changes (Tasks 4 and 5) take effect after the Docker images are rebuilt by `terraform apply`.

- [ ] **Step 1: Ensure LocalStack is running**

```bash
docker ps --filter "name=localstack-main" --format "{{.Status}}"
```

Expected output contains `Up`. If not, start LocalStack Pro before proceeding.

- [ ] **Step 2: Apply**

```bash
cd terraform/environments/dev
terraform apply -auto-approve 2>&1 | tail -20
```

Expected: `Apply complete! Resources: N added, M changed, 0 destroyed.` No errors.

- [ ] **Step 3: Verify profile-upload-url now requires auth**

```bash
curl -s -o /dev/null -w "%{http_code}" \
  -X POST \
  "$(terraform output -raw api_gateway_url)/user/media/profile-upload-url"
```

Expected: `401` (Cognito authorizer rejects the unauthenticated request).

- [ ] **Step 4: Verify authenticated upload URL still works**

```bash
ACCESS_TOKEN=$(aws --endpoint-url=http://localhost:4566 cognito-idp initiate-auth \
  --auth-flow USER_PASSWORD_AUTH \
  --client-id "$(terraform output -raw cognito_client_id)" \
  --auth-parameters USERNAME=test.user@example.com,PASSWORD=TestPass123A \
  --query 'AuthenticationResult.AccessToken' --output text)

curl -s -o /dev/null -w "%{http_code}" \
  -X POST \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  "$(terraform output -raw api_gateway_url)/user/media/profile-upload-url"
```

Expected: `200`.

- [ ] **Step 5: Smoke-test the main feed (verifies Cognito auth still works end-to-end)**

```bash
curl -s -o /dev/null -w "%{http_code}" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  "$(terraform output -raw api_gateway_url)/feed/main"
```

Expected: `200`.

- [ ] **Step 6: Final commit (update READMEs if affected)**

Check if any module READMEs need updating (security posture notes, operational changes). If any were changed, stage and commit them:

```bash
git add <any changed README files>
git commit -m "docs: update READMEs for security hardening changes"
```

---

## Self-Review

**Spec coverage:**
- (a) Open security group + public IPs → Task 1 ✅
- (b) `media_profile_upload_url` public → Task 2 ✅
- (c) CORS wildcard → non-issue, explained in Architecture note above ✅
- (d) Overpermissive IAM `Resource = "*"` → Task 3 ✅
- JWT signature not verified → Task 4 ✅
- S3 path traversal via `file_name` → Task 5 ✅
- No rate limiting on auth endpoints → Task 6 ✅
- E2E validation → Task 7 ✅

**Placeholder scan:** No TBD/TODO present. All code blocks contain exact content.

**Type consistency:** Terraform references consistent across tasks. `local.cognito_jwks_url` defined in Task 4 Step 2 and referenced in Task 4 Step 3. `var.connections_table_arn` / `module.dynamodb.connections_table_arn` / `aws_dynamodb_table.connections.arn` consistent across Task 3 Steps 1–4. `os.path.basename` used identically in both Task 5 files.
