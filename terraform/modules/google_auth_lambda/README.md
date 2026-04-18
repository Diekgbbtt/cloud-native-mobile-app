# Module: google_auth_lambda

Deploys the Google OAuth token-exchange Lambda and wires it to an existing
API Gateway REST API via `POST /auth/google` (public — no Cognito authorizer).

This module is environment-agnostic: all environment-specific values (Cognito
pool IDs, endpoints, Google client ID) are passed as variables, making it
reusable across `dev`, `ci`, and `prod`.

---

## Resources created

| Resource | Description |
|---|---|
| `aws_iam_role.lambda_google_auth_role` | Execution role assumed by the Lambda |
| `aws_iam_role_policy_attachment.lambda_google_auth_basic` | Attaches `AWSLambdaBasicExecutionRole` |
| `aws_iam_role_policy.lambda_google_auth_inline` | Inline policy granting Cognito admin actions + DynamoDB PutItem/GetItem on the Users table |
| `aws_lambda_function.google_auth` | Python 3.11 Lambda; handler is `handler.lambda_handler` |
| `aws_api_gateway_resource.auth_root` | `/auth` path resource on the existing REST API |
| `aws_api_gateway_resource.auth_google` | `/auth/google` child resource |
| `aws_api_gateway_method.auth_google_post` | `POST /auth/google` with `authorization = NONE` |
| `aws_api_gateway_integration.auth_google_lambda` | `AWS_PROXY` integration pointing at the Lambda |
| `aws_lambda_permission.apigw_invoke_google_auth` | Grants API Gateway permission to invoke the Lambda |
| `aws_api_gateway_deployment.google_auth_deploy` | Separate deployment triggered by integration changes |
| `aws_api_gateway_stage.google_auth_stage` | Stage for the google_auth deployment (shares `var.stage_name` with the apigateway module) |

---

## Lambda source

The handler lives at `lambda/google_auth/handler.py` inside this module directory.
The `archive_file` data source zips it at plan time using `${path.module}/lambda/google_auth`
as `source_dir`, so the zip is always built relative to the module — not the calling environment.

---

## Variables

| Name | Type | Default | Description |
|---|---|---|---|
| `cognito_user_pool_id` | string | required | Cognito User Pool ID |
| `cognito_user_pool_arn` | string | required | Cognito User Pool ARN (used in IAM policy) |
| `cognito_client_id` | string | required | Cognito App Client ID |
| `google_client_id` | string | required | Google OAuth client ID; set to `"dev-bypass"` in LocalStack dev to skip cryptographic verification |
| `users_table` | string | `"Users"` | DynamoDB table name for user profiles |
| `dynamodb_endpoint` | string | required | DynamoDB endpoint URL |
| `cognito_endpoint` | string | required | Cognito IDP endpoint URL |
| `aws_region` | string | required | AWS region for boto3 clients |
| `rest_api_id` | string | required | REST API ID from the apigateway module |
| `root_resource_id` | string | required | Root resource ID of the REST API |
| `stage_name` | string | required | API Gateway stage name (e.g. `"api"`) |

---

## Outputs

| Name | Description |
|---|---|
| `lambda_function_name` | Name of the deployed Lambda function |
| `lambda_function_arn` | ARN of the Lambda function |
| `lambda_invoke_arn` | Invoke ARN (used by API Gateway integrations) |

---

## Usage (dev environment)

```hcl
module "google_auth_lambda" {
  source = "../../modules/google_auth_lambda"

  cognito_user_pool_id  = module.cognito.cognito_user_pool_id
  cognito_user_pool_arn = module.cognito.cognito_user_pool_arn
  cognito_client_id     = module.cognito.cognito_client_id
  google_client_id      = "***REDACTED***"
  users_table           = "Users"
  dynamodb_endpoint     = "http://host.docker.internal:4566"
  cognito_endpoint      = "http://host.docker.internal:4566"
  aws_region            = "eu-west-3"
  rest_api_id           = module.apigateway.rest_api_id
  root_resource_id      = module.apigateway.root_resource_id
  stage_name            = module.apigateway.dev_stage_name
}
```

---

## Request / Response Contract

### Request body (`POST /auth/google`)

```json
{
  "idToken": "string (required — Google idToken JWT)",
  "location_lat": "number (optional — device latitude, defaults to 0)",
  "location_lon": "number (optional — device longitude, defaults to 0)"
}
```

### Success response (HTTP 200)

```json
{
  "AccessToken": "string",
  "IdToken": "string",
  "RefreshToken": "string",
  "ExpiresIn": 3600,
  "TokenType": "Bearer",
  "user_id": "string (Google sub — stable user ID)",
  "email": "string",
  "first_name": "string (from Google given_name, default \"\")",
  "last_name": "string (from Google family_name, default \"\")",
  "profile_picture_url": "string (from Google picture field — NOT stored in DynamoDB)",
  "is_new_user": "boolean — true if this is a new or incomplete registration (status==DISABLED), false if ENABLED"
}
```

### DynamoDB profile fields (Users table)

On first sign-in, a **DISABLED stub** is written. `profile_picture_url` is intentionally absent —
it is sourced from the Google token on every sign-in and returned in the response only.

| Field | Source | Default |
|---|---|---|
| `PK` | `USER#{google_sub}` | — |
| `SK` | `PROFILE` | — |
| `username` | Google `name` or email prefix (placeholder) | — |
| `email` | Google JWT `email` | — |
| `first_name` | Google JWT `given_name` | `""` |
| `last_name` | Google JWT `family_name` | `""` |
| `location_lat` | request body | `Decimal("0")` |
| `location_lon` | request body | `Decimal("0")` |
| `event_discovery_radius_km` | hardcoded | `20` |
| `account_type` | hardcoded placeholder | `"NORMAL"` |
| `status` | hardcoded | `"DISABLED"` (becomes `"ENABLED"` after `POST /user/complete-registration`) |
| `ttl` | `int(time.time()) + 3600` | — (removed by `complete-registration`) |
| `auth_provider` | hardcoded | `"google"` |
| `google_sub` | Google JWT `sub` | — |
| `created_at` | auto-generated | UTC ISO timestamp |

On subsequent sign-ins with an existing item, the stub is **never overwritten**. The handler returns
`is_new_user=True` if `status == "DISABLED"`, `is_new_user=False` if `status == "ENABLED"`.

---

## Operational Notes

- **`archive_file` uses `path.module`** — the zip is always built from the handler inside the
  module directory, not from the calling environment. The old dev-environment copy under
  `terraform/environments/dev/lambda/` is no longer used and can be removed.

- **Separate API Gateway deployment and stage** — this module creates its own
  `aws_api_gateway_deployment` and `aws_api_gateway_stage` targeting the same `api` stage name
  used by the `apigateway` module. On the very first `terraform apply` after adding this module
  to an environment, the stage already exists (created by the `apigateway` module), so Terraform
  will fail with `ConflictException: Stage already exists`. This is a one-time issue — resolve
  it by importing the existing stage, then re-applying:
  ```bash
  REST_API_ID=$(cd terraform/environments/dev && terraform output -raw api_gateway_url | grep -oP 'restapis/\K[^/]+')
  terraform import module.google_auth_lambda.aws_api_gateway_stage.google_auth_stage "$REST_API_ID/api"
  terraform apply
  ```
  After the import, subsequent applies work without intervention.

- **`source_arn` uses `var.aws_region`** — the Lambda permission `source_arn` is constructed
  as `arn:aws:execute-api:<region>:000000000000:<rest_api_id>/*/*` where `000000000000` is the
  LocalStack dummy account ID. For real AWS deployments, this will need updating to use a data
  source for the account ID.

- **`google_client_id = "dev-bypass"`** — the handler reads `GOOGLE_CLIENT_ID` from the
  environment. When its value is literally `"dev-bypass"`, the handler skips cryptographic
  Google JWKS signature verification. This is intentional for LocalStack dev. Set a real
  Google OAuth client ID in `ci` and `prod`.

---

## Testing

The integration test suite for this module lives at
`terraform/environments/dev/tests/test_google_auth_lambda.sh`.

### Prerequisites

- LocalStack Pro container named `localstack-main` must be running.
- `terraform apply` must have been run successfully in `terraform/environments/dev/`.

### How to run

```bash
bash terraform/environments/dev/tests/test_google_auth_lambda.sh
```

### What the tests cover

| Run Block | Assertions | Scope |
|---|---|---|
| A: lambda_existence | 7 | Lambda name, runtime, handler, state, env vars (COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID, DYNAMODB_ENDPOINT) |
| B: apigateway_auth_google_resource | 5 | /auth and /auth/google resources exist, POST method has NONE auth, AWS_PROXY integration, URI references Lambda |
| C: cognito_auth_flows | 5 | ALLOW_ADMIN_USER_PASSWORD_AUTH present, existing flows unchanged, exactly 4 flows |
| D: seeded_test_user_cognito_auth | 5 | USER_PASSWORD_AUTH flow returns AccessToken/IdToken/RefreshToken/Bearer — regression guard |
| E: lambda_direct_invocation | 5 | 400 for missing idToken, correct error message, 401 for invalid audience, error field present, CORS header |
| F: apigw_route_reachability | 4 | API Gateway → Lambda proxy (400 and 401 paths), confirms public route (no Cognito authorizer block) |
| G: guard_protected_routes_unchanged | 3 | /feed/main and /user/profile return 401 without token, /user/register not blocked |
| H: cognito_admin_initiate_auth_integration | 3 | AdminInitiateAuth returns AccessToken+IdToken, IdToken accepted by Cognito authorizer on protected route |

Total: 37 assertions across 8 run blocks.

### Unit tests (moto)

Unit tests live at `microservices/test/test_google_auth_lambda.py` (48 tests). Run with:

```bash
cd microservices/test && source .venv/bin/activate
pytest test_google_auth_lambda.py -v
```

Key test classes for the enriched profile feature:
- `TestNewUserProfileFields` — first_name/last_name are persisted from Google payloads
- `TestLocationFromRequestBody` — location passthrough and default-to-zero
- `TestEnrichedResponse` — response includes email, names, and picture
- `TestExistingUserProfileFieldsReturned` — legacy profiles and conflict paths remain covered
