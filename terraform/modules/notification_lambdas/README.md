# notification_lambdas module

Provisions all notification-related Lambda functions, SQS queues, EventBridge scheduled rules, and the REST API Gateway resources that expose notification endpoints to the frontend.

## Resources created

### SQS queues
| Resource | Name | Purpose |
|---|---|---|
| `aws_sqs_queue.newsletter` | `newsletter-queue` | Triggers newsletter dispatch at scheduled time |
| `aws_sqs_queue.events_notification` | `events-notification-queue` | Triggers event ping dispatches via SQS ESM |
| `aws_sqs_queue.newsletter_dlq` | `newsletter-dlq` | DLQ for `newsletter-queue` (`maxReceiveCount = 3`, retention 14d) |
| `aws_sqs_queue.events_notification_dlq` | `events-notification-dlq` | DLQ for `events-notification-queue` (`maxReceiveCount = 3`, retention 14d) |

### Lambda functions
| Resource | Function name | Trigger | Purpose |
|---|---|---|---|
| `notification_query_lambda` | `notification-query-lambda` | API Gateway GET /bff/load and GET /notification/list | Returns pending notifications + WebSocket URL for the client | timeout 10s, memory 256MB |
| `device_token_lambda` | `device-token-lambda` | API Gateway POST /user/device-token | Stores push device token on the Users DynamoDB record | timeout 10s, memory 256MB |
| `newsletter_scheduler` | `newsletter-scheduler` | EventBridge cron(25 8 * * ? *) | Builds newsletter snapshots from Users, SocialGraph, DailyPosts, and Events; writes Newsletters rows; enqueues `{user_id, newsletter_id}` | timeout 120s, memory 512MB |
| `newsletter_dispatcher` | `newsletter-dispatcher` | EventBridge cron(30 8 * * ? *) | Dequeues newsletter references and posts `{type: "NEWSLETTER", reference_id: newsletter_id}` to WebSocket connections | timeout 60s, memory 256MB |
| `event_ping_dispatcher` | `event-ping-dispatcher` | SQS ESM on `events-notification-queue` (batch 10) | Fans out event pings to followers via WebSocket | timeout 30s, memory 256MB |
| `push_receipt_checker` | `push-receipt-checker` | EventBridge rate(5 minutes) | Scans pending push receipts and re-queues failures | timeout 60s, memory 256MB |

### API Gateway routes added
| Method | Path | Lambda | Auth |
|---|---|---|---|
| GET | /bff/load | notification_query_lambda | COGNITO_USER_POOLS |
| GET | /notification/list | notification_query_lambda | COGNITO_USER_POOLS |
| POST | /user/device-token | device_token_lambda | COGNITO_USER_POOLS |

`/user/device-token` is a child of the existing `/user` resource created by the `apigateway` module. This module uses a `data "aws_api_gateway_resource"` source to look it up by path.

## Variables

| Name | Type | Default | Description |
|---|---|---|---|
| `dynamodb_endpoint` | string | — | LocalStack DynamoDB endpoint |
| `sqs_endpoint` | string | — | LocalStack SQS endpoint |
| `aws_region` | string | `eu-west-3` | AWS region |
| `connections_table` | string | `Connections` | WebSocket connections table |
| `notifications_table` | string | `Notifications` | Notifications table |
| `users_table` | string | `Users` | Users table |
| `events_table` | string | `Events` | Events table |
| `daily_posts_table` | string | `DailyPosts` | Daily posts table |
| `newsletters_table` | string | `Newsletters` | Newsletter snapshots table |
| `social_graph_table` | string | `SocialGraph` | Social graph table |
| `rest_api_id` | string | — | ID of the existing REST API Gateway |
| `root_resource_id` | string | — | Root resource ID of the REST API (for /bff and /notification) |
| `cognito_authorizer_id` | string | — | Cognito authorizer attached to protected routes |
| `ws_url` | string | — | WebSocket URL sent to clients (ws://...) |
| `ws_execute_api_endpoint` | string | — | HTTP endpoint used by Lambdas for PostToConnection (http://...) |

## Outputs

| Name | Description |
|---|---|
| `newsletter_queue_url` | URL of `newsletter-queue` (pass to other modules if needed) |
| `events_notification_queue_url` | URL of `events-notification-queue` |
| `newsletter_dlq_url` | URL of `newsletter-dlq` |
| `events_notification_dlq_url` | URL of `events-notification-dlq` |

## IAM

Each Lambda has its own IAM role with:
- `AWSLambdaBasicExecutionRole` managed policy (CloudWatch Logs)
- An inline policy scoped to the minimum DynamoDB actions, SQS actions, or `execute-api:ManageConnections` needed

All inline policy `Resource` values are `"*"` for LocalStack compatibility. Tighten to exact ARNs before any production deployment.

## Operational Notes

- **Lambda artifacts**: All `archive_file` data sources write zip artifacts to `${path.module}/build/<name>.zip`. The `build/` directory is gitignored. This avoids `/tmp` collisions across users and CI runners.
- **Lambda sizing**: All functions have explicit `timeout` and `memory_size`. Defaults are not used. See the Lambda functions table above for per-function values. The scheduler is provisioned with the largest envelope (120s / 512MB) because it aggregates across five tables.
- **Dead-letter queues**: `newsletter-queue` and `events-notification-queue` both have `redrive_policy` with `maxReceiveCount = 3` pointing to dedicated DLQs. DLQ retention is 14 days (AWS max).
- **CloudWatch log retention**: Each Lambda has an explicit `aws_cloudwatch_log_group` resource with `retention_in_days = 7`. Without this, AWS auto-creates log groups with infinite retention.
- **Lambda environment credentials**: All functions set `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` to `"NO_CREDENTIALS_REQUIRED"`. LocalStack does not validate credentials, but the boto3 client inside each handler requires non-empty values.
- **SQS ESM for event_ping_dispatcher**: The `aws_lambda_event_source_mapping` resource connects `events-notification-queue` directly to `event_ping_dispatcher`. LocalStack Pro is required for SQS event source mappings to fire automatically.
- **EventBridge schedules**: Cron-based rules (`newsletter_scheduler` at 08:25, `newsletter_dispatcher` at 08:30) and a rate rule (`push_receipt_checker` every 5 minutes) use `aws_cloudwatch_event_rule` + `aws_cloudwatch_event_target` + `aws_lambda_permission`. LocalStack Pro supports EventBridge scheduling. The newsletter scheduler now persists snapshots in `Newsletters` and publishes only `newsletter_id` references for dispatch.
- **API Gateway deployment**: After applying this module, the caller (environment) must trigger a new API Gateway deployment/stage redeployment so the three new routes become active. In `dev/main.tf` this is handled by the existing `aws_api_gateway_deployment` resource with a `triggers` map that should include a hash of this module's route resources.
- **`device_token_lambda` payload schema**: The request body must contain `expo_token` (not `device_token`) and `platform` (`ios` or `android`). Missing either field returns HTTP 400. The Lambda writes a `USER#{sub}` / `DEVICE_TOKEN#{platform}` record to the Users table, where `sub` comes from Cognito JWT claims.
- **`event_ping_dispatcher` credential kwargs**: `_post_to_connection` uses a `_creds_kw` dict (region + credentials only, no `endpoint_url`). This is intentional — the function passes `endpoint_url=_WS_EXECUTE_API_ENDPOINT` as a named argument, so including `endpoint_url` in the kwargs dict would raise `TypeError: got multiple values for keyword argument 'endpoint_url'` and silently drop all NOTIF# writes for that event.

## Testing

### Module config tests (no LocalStack required)

The module ships with a `.tftest.hcl` file that validates plan-time configuration
contracts without requiring LocalStack or any live AWS resources.

**Prerequisite**: OpenTofu 1.8 or later (`tofu` command). The test file uses
`mock_provider` to supply computed ARN defaults for IAM roles, Lambda functions,
EventBridge rules, and SQS queues, and to mock the `aws_api_gateway_resource`
data source that looks up the existing `/user` resource at plan time.

```bash
cd terraform/modules/notification_lambdas
tofu init
tofu test
```

The test file (`tests/notification_lambdas_config.tftest.hcl`) covers 24 assertions
across 16 run blocks:

| Run block | What is asserted |
|---|---|
| `sqs_queue_names_are_correct` | Queue names are `newsletter-queue` and `events-notification-queue` |
| `sqs_queue_retention_is_86400_seconds` | Both queues have `message_retention_seconds = 86400` |
| `lambda_function_names_are_correct` | All 6 function names match README contract |
| `all_lambdas_use_python311_runtime` | All 6 Lambdas use `python3.11` runtime |
| `all_lambdas_use_correct_handler` | All 6 Lambdas use `handler.lambda_handler` entrypoint |
| `notification_query_lambda_env_vars` | `CONNECTIONS_TABLE`, `NOTIFICATIONS_TABLE`, `DYNAMODB_ENDPOINT`, `WS_URL` wired correctly |
| `device_token_lambda_env_vars` | `USERS_TABLE`, `DYNAMODB_ENDPOINT` wired correctly |
| `newsletter_scheduler_env_vars` | `USERS_TABLE`, `SOCIAL_GRAPH_TABLE`, `DAILY_POSTS_TABLE`, `EVENTS_TABLE`, `NEWSLETTERS_TABLE`, `SQS_ENDPOINT` wired correctly |
| `newsletter_dispatcher_env_vars` | `CONNECTIONS_TABLE`, `WS_EXECUTE_API_ENDPOINT`, `NOTIFICATIONS_TABLE` wired correctly |
| `event_ping_dispatcher_env_vars` | `SOCIAL_GRAPH_TABLE`, `CONNECTIONS_TABLE`, `WS_EXECUTE_API_ENDPOINT` wired correctly |
| `push_receipt_checker_env_vars` | `NOTIFICATIONS_TABLE`, `SQS_ENDPOINT` wired correctly |
| `eventbridge_schedule_expressions_are_correct` | Cron/rate expressions match README contract |
| `eventbridge_rule_names_are_correct` | Rule names match `*-rule` naming convention |
| `eventbridge_targets_point_to_correct_lambdas` | Each EventBridge target ARN references the correct Lambda |
| `sqs_event_source_mapping_batch_size_and_enabled` | `batch_size = 10`, `enabled = true` |
| `sqs_event_source_mapping_wires_correct_queue_to_lambda` | ESM connects `events-notification-queue` to `event-ping-dispatcher` |
| `api_gateway_route_authorization_is_cognito` | All 3 routes use `COGNITO_USER_POOLS` with the passed `cognito_authorizer_id` |
| `api_gateway_route_http_methods_are_correct` | `/bff/load` GET, `/notification/list` GET, `/user/device-token` POST |
| `api_gateway_integrations_are_aws_proxy` | All 3 integrations are `AWS_PROXY` type |
| `api_gateway_integrations_use_post_for_lambda_invocation` | All integrations use `integration_http_method = "POST"` |
| `api_gateway_resource_path_parts_are_correct` | `bff`, `load`, `notification`, `list`, `device-token` |
| `lambda_permissions_for_eventbridge_are_correct` | EventBridge Lambda permissions use `events.amazonaws.com` principal |
| `lambda_permissions_for_apigateway_are_correct` | API Gateway Lambda permissions use `apigateway.amazonaws.com` principal |
| `outputs_are_declared_and_non_empty` | `newsletter_queue_url` and `events_notification_queue_url` outputs are non-null |

**Non-obvious behavior — mock_provider ARN defaults**: The AWS provider v6+ validates
ARN format on resources such as `aws_lambda_function.role`, `aws_cloudwatch_event_target.arn`,
and `aws_lambda_permission.source_arn` at plan time. When using `mock_provider`, any
resource that produces an ARN as a computed attribute must have a valid ARN supplied via
`mock_resource { defaults = { arn = "arn:aws:..." } }`, otherwise dependent resources
will fail validation with "invalid ARN: arn: invalid prefix". The test file mocks
`aws_iam_role`, `aws_lambda_function`, `aws_cloudwatch_event_rule`, and `aws_sqs_queue`
for this reason.

### Integration tests (requires LocalStack running)

Run integration tests after `terraform apply` from `terraform/environments/dev`.
LocalStack Pro must be running as `localstack-main`.

The integration test suite covers:
- SQS queues `newsletter-queue` and `events-notification-queue` exist with
  `MessageRetentionPeriod=86400`.
- All 6 Lambda functions (`notification-query-lambda`, `device-token-lambda`,
  `newsletter-scheduler`, `newsletter-dispatcher`, `event-ping-dispatcher`,
  `push-receipt-checker`) are `Active` with runtime `python3.11`.
- Lambda env var alignment: table names, SQS/DynamoDB endpoint URLs, and
  `WS_URL` / `WS_EXECUTE_API_ENDPOINT` match values wired in `dev/main.tf`.
- EventBridge rules: `newsletter-scheduler-rule` (`cron(25 8 * * ? *)`),
  `newsletter-dispatcher-rule` (`cron(30 8 * * ? *)`), and
  `push-receipt-checker-rule` (`rate(5 minutes)`) are `ENABLED` with correct
  targets.
- SQS event source mapping: `events-notification-queue` → `event-ping-dispatcher`
  with `batch_size=10`, state `Enabled`.
- REST API routes: `/bff/load` GET, `/notification/list` GET, and
  `/user/device-token` POST exist in the REST API and use
  `COGNITO_USER_POOLS` authorization.
- Guard tests: all three routes return HTTP 401 without a Bearer token.
- Integration: `device_token_lambda` direct invocation with a correct body
  (`expo_token` + `platform`) returns 200 and writes a `DEVICE_TOKEN#ios`
  record to the Users DynamoDB table.

All AWS CLI assertions use `docker exec localstack-main awslocal <command>`.
The host machine does not need the AWS CLI installed.
