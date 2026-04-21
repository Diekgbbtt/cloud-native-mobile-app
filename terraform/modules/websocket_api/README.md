# Module: websocket_api

Deploys a WebSocket API (API Gateway v2) backed by a single Lambda handler
(`ws_connect_handler`) that manages WebSocket connection lifecycle events in
DynamoDB. This module is part of the Bubble notification system.

---

## Resources created

| Resource | Description |
|---|---|
| `data.archive_file.ws_connect_handler` | Zips the Lambda source from `lambda/ws_connect_handler/` at plan time |
| `aws_iam_role.ws_lambda_role` | Execution role assumed by the Lambda |
| `aws_iam_role_policy_attachment.ws_lambda_basic` | Attaches `AWSLambdaBasicExecutionRole` |
| `aws_iam_role_policy.ws_lambda_inline` | Inline policy granting DynamoDB CRUD on all resources |
| `aws_lambda_function.ws_connect_handler` | Python 3.11 Lambda; handler is `handler.lambda_handler` |
| `aws_apigatewayv2_api.ws` | WebSocket API named `bubble-ws` with `$request.body.action` route selection |
| `aws_apigatewayv2_stage.ws` | Stage named `ws` with `auto_deploy = true` |
| `aws_apigatewayv2_integration.ws_lambda` | `AWS_PROXY` integration pointing at the Lambda invoke ARN |
| `aws_apigatewayv2_route.connect` | `$connect` route → ws_lambda integration |
| `aws_apigatewayv2_route.disconnect` | `$disconnect` route → ws_lambda integration |
| `aws_apigatewayv2_route.default` | `$default` route → ws_lambda integration |
| `aws_lambda_permission.apigw_ws` | Grants API Gateway permission to invoke the Lambda |

---

## Lambda source

The handler lives at `lambda/ws_connect_handler/handler.py` inside this module
directory. The `archive_file` data source zips it at plan time using
`${path.module}/lambda/ws_connect_handler` as `source_dir`. The zip is always
built relative to the module — not the calling environment.

The handler writes connection records to the Connections DynamoDB table using
the schema `PK=CONNECTION#{connection_id}`, `SK=USER#{user_id}`.

---

## Variables

| Name | Type | Default | Description |
|---|---|---|---|
| `connections_table` | string | `"Connections"` | DynamoDB table name for WebSocket connection records |
| `dynamodb_endpoint` | string | required | DynamoDB endpoint URL (e.g. `http://host.docker.internal:4566` in dev) |
| `aws_region` | string | required | AWS region for boto3 clients inside the Lambda |

---

## Outputs

| Name | Description |
|---|---|
| `ws_api_id` | ID of the `aws_apigatewayv2_api` resource |
| `ws_stage_invoke_url` | WebSocket invoke URL for the `ws` stage (wss://…/ws) |
| `ws_connect_handler_arn` | ARN of the `ws_connect_handler` Lambda function |

---

## Usage (dev environment)

```hcl
module "websocket_api" {
  source = "../../modules/websocket_api"

  connections_table = "Connections"
  dynamodb_endpoint = "http://host.docker.internal:4566"
  aws_region        = "eu-west-3"
}
```

The dev environment provider block must include `apigatewayv2` in its
`endpoints` map before applying this module:

```hcl
endpoints {
  apigatewayv2 = "http://localhost:4566"
}
```

---

## Operational Notes

- **All three routes share one integration** — `$connect`, `$disconnect`, and
  `$default` all proxy to the same `ws_connect_handler` Lambda. The handler
  dispatches on the `requestContext.routeKey` field of the event payload.

- **`archive_file` uses `path.module`** — the zip is always built from the
  handler inside the module directory. The `lambda/ws_connect_handler/` path
  must contain at least `handler.py` before `terraform plan` runs.

- **`auto_deploy = true` on the stage** — API Gateway v2 automatically deploys
  route/integration changes without a separate `aws_apigatewayv2_deployment`
  resource. This is intentional and avoids the manual deployment step required
  by REST v1 APIs.

- **Separate from the REST v1 API** — this module creates an independent
  `aws_apigatewayv2_api` resource. It does not modify the existing REST v1
  API managed by the `apigateway` module.

- **`$connect` requires a session token** — the handler validates a `token`
  query parameter against a `SESSION#<token>` record in the Connections table.
  Missing or invalid tokens return `{"statusCode": 401, "body": "Missing token"}`.
  After a successful connect, the SESSION record is deleted (consumed) and an
  `ACTIVE` CONNECTION record is written with a 30-minute TTL. The `$default`
  route is treated as a heartbeat: it extends the TTL on the active CONNECTION
  record. `$disconnect` deletes all CONNECTION records for the connection ID.

---

## Testing

### 6.5 Module Config Tests (no LocalStack required)

Plan-time configuration tests live in `tests/websocket_api_config.tftest.hcl`.
They use `mock_provider "aws" {}` with `mock_resource` blocks to satisfy AWS
provider v6 ARN validation without a live AWS or LocalStack connection.

**Prerequisites**: OpenTofu 1.8 or later (`brew install opentofu`).

```bash
cd terraform/modules/websocket_api
tofu init
tofu test
```

The test file contains 10 run blocks covering:

| Run block | Assertions |
|---|---|
| `websocket_api_name_and_protocol` | API name `bubble-ws`, protocol `WEBSOCKET`, route selection `$request.body.action` |
| `stage_name_and_auto_deploy` | Stage name `ws`, `auto_deploy = true` |
| `integration_type_is_aws_proxy` | Integration type `AWS_PROXY`, uri references Lambda invoke_arn |
| `all_three_routes_exist_with_correct_keys` | Route keys `$connect`, `$disconnect`, `$default` |
| `all_routes_target_same_integration` | All 3 routes target `integrations/<id>` |
| `lambda_function_name_runtime_and_handler` | Function name `ws_connect_handler`, runtime `python3.11`, handler `handler.lambda_handler` |
| `lambda_env_vars_are_wired_from_variables` | `CONNECTIONS_TABLE`, `DYNAMODB_ENDPOINT`, `AWS_REGION` wired from module variables |
| `lambda_permission_grants_apigateway_invoke` | Principal `apigateway.amazonaws.com`, action `lambda:InvokeFunction`, statement_id `AllowAPIGatewayWS` |
| `iam_role_name_and_trust_policy` | IAM role name `ws-connect-handler-role` |
| `module_outputs_are_declared_and_non_null` | `ws_api_id`, `ws_stage_invoke_url`, `ws_connect_handler_arn` all non-null |

### Integration Tests (requires LocalStack running + terraform applied)

Run integration tests after `terraform apply` from `terraform/environments/dev`.
LocalStack Pro must be running as `localstack-main`.

The integration test suite covers:
- WebSocket API (`bubble-ws`) exists with `WEBSOCKET` protocol and
  `$request.body.action` route selection expression.
- Stage `ws` with `auto_deploy = true` is deployed.
- `$connect`, `$disconnect`, and `$default` routes all target the same
  integration (`integrations/<id>`).
- `ws_connect_handler` Lambda is `Active`, runtime `python3.11`,
  handler `handler.lambda_handler`.
- Lambda env vars: `CONNECTIONS_TABLE=Connections`,
  `DYNAMODB_ENDPOINT=http://host.docker.internal:4566`.
- Full `$connect` lifecycle: seed a `SESSION#<token>` PENDING record →
  invoke Lambda → assert CONNECTION record is written with `status=ACTIVE`
  and SESSION record is deleted.
- Full `$disconnect` lifecycle: invoke Lambda → assert CONNECTION record
  is removed from Connections table.
- `UserConnectionsIndex` GSI query returns active connections for a user.

All AWS CLI assertions use `docker exec localstack-main awslocal <command>`.
The host machine does not need the AWS CLI installed.
