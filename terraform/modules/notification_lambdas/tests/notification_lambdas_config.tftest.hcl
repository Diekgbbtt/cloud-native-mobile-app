# =============================================================================
# notification_lambdas_config.tftest.hcl
#
# OpenTofu native tests for the notification_lambdas module.
# Run via: tofu test  (from terraform/modules/notification_lambdas/)
# Requires OpenTofu 1.8+ (mock_provider support).
#
# Validates:
#   - SQS queue names and retention periods are correct.
#   - All 6 Lambda function names are correct.
#   - All Lambdas use python3.11 runtime and handler.lambda_handler entrypoint.
#   - All Lambdas pass required environment variables.
#   - EventBridge schedule expressions match README contract.
#   - SQS event source mapping has batch_size = 10 and enabled = true.
#   - API Gateway method authorization is COGNITO_USER_POOLS for all 3 routes.
#   - API Gateway integrations are AWS_PROXY type.
#   - Module outputs are declared and non-empty.
# =============================================================================

mock_provider "aws" {
  # Mock the data source lookup for the existing /user API Gateway resource.
  # Only computed output fields can be set here; input arguments (path, rest_api_id)
  # are not allowed in mock defaults — they are passed as real variables.
  mock_data "aws_api_gateway_resource" {
    defaults = {
      id = "mock-user-resource-id"
    }
  }

  # Supply a valid ARN pattern for IAM roles so aws_lambda_function role
  # validation passes. The mock provider otherwise returns random strings
  # which fail ARN format checks in the AWS provider.
  mock_resource "aws_iam_role" {
    defaults = {
      arn = "arn:aws:iam::000000000000:role/mock-lambda-role"
    }
  }

  # Supply valid ARNs for Lambda functions so aws_cloudwatch_event_target
  # and aws_lambda_event_source_mapping ARN validations pass.
  mock_resource "aws_lambda_function" {
    defaults = {
      arn        = "arn:aws:lambda:eu-west-3:000000000000:function:mock-function"
      invoke_arn = "arn:aws:apigateway:eu-west-3:lambda:path/2015-03-31/functions/arn:aws:lambda:eu-west-3:000000000000:function:mock-function/invocations"
    }
  }

  # Supply valid ARNs for EventBridge rules so aws_lambda_permission
  # source_arn validation passes.
  mock_resource "aws_cloudwatch_event_rule" {
    defaults = {
      arn = "arn:aws:events:eu-west-3:000000000000:rule/mock-rule"
    }
  }

  # Supply valid ARN for SQS queues so aws_lambda_event_source_mapping
  # event_source_arn validation passes.
  mock_resource "aws_sqs_queue" {
    defaults = {
      arn = "arn:aws:sqs:eu-west-3:000000000000:mock-queue"
      url = "https://sqs.eu-west-3.amazonaws.com/000000000000/mock-queue"
    }
  }
}

variables {
  dynamodb_endpoint       = "http://localhost:4566"
  sqs_endpoint            = "http://localhost:4566"
  aws_region              = "eu-west-3"
  connections_table       = "Connections"
  notifications_table     = "Notifications"
  users_table             = "Users"
  events_table            = "Events"
  daily_posts_table       = "DailyPosts"
  newsletters_table       = "Newsletters"
  social_graph_table      = "SocialGraph"
  rest_api_id             = "mock-api-id"
  root_resource_id        = "mock-root-id"
  cognito_authorizer_id   = "mock-auth-id"
  ws_url                  = "ws://localhost:4566/ws"
  ws_execute_api_endpoint = "http://localhost:4566/ws"
}

# =============================================================================
# SQS queue names and retention
# =============================================================================

run "sqs_queue_names_are_correct" {
  command = plan

  assert {
    condition     = aws_sqs_queue.newsletter.name == "newsletter-queue"
    error_message = "newsletter SQS queue must be named 'newsletter-queue'"
  }

  assert {
    condition     = aws_sqs_queue.events_notification.name == "events-notification-queue"
    error_message = "events_notification SQS queue must be named 'events-notification-queue'"
  }
}

run "sqs_queue_retention_is_86400_seconds" {
  command = plan

  assert {
    condition     = aws_sqs_queue.newsletter.message_retention_seconds == 86400
    error_message = "newsletter-queue message_retention_seconds must be 86400 (24 h)"
  }

  assert {
    condition     = aws_sqs_queue.events_notification.message_retention_seconds == 86400
    error_message = "events-notification-queue message_retention_seconds must be 86400 (24 h)"
  }
}

# =============================================================================
# Lambda function names
# =============================================================================

run "lambda_function_names_are_correct" {
  command = plan

  assert {
    condition     = aws_lambda_function.notification_query_lambda.function_name == "notification-query-lambda"
    error_message = "Lambda must be named 'notification-query-lambda'"
  }

  assert {
    condition     = aws_lambda_function.device_token_lambda.function_name == "device-token-lambda"
    error_message = "Lambda must be named 'device-token-lambda'"
  }

  assert {
    condition     = aws_lambda_function.newsletter_scheduler.function_name == "newsletter-scheduler"
    error_message = "Lambda must be named 'newsletter-scheduler'"
  }

  assert {
    condition     = aws_lambda_function.newsletter_dispatcher.function_name == "newsletter-dispatcher"
    error_message = "Lambda must be named 'newsletter-dispatcher'"
  }

  assert {
    condition     = aws_lambda_function.event_ping_dispatcher.function_name == "event-ping-dispatcher"
    error_message = "Lambda must be named 'event-ping-dispatcher'"
  }

  assert {
    condition     = aws_lambda_function.push_receipt_checker.function_name == "push-receipt-checker"
    error_message = "Lambda must be named 'push-receipt-checker'"
  }
}

# =============================================================================
# Lambda runtimes — all must be python3.11
# =============================================================================

run "all_lambdas_use_python311_runtime" {
  command = plan

  assert {
    condition     = aws_lambda_function.notification_query_lambda.runtime == "python3.11"
    error_message = "notification_query_lambda runtime must be python3.11"
  }

  assert {
    condition     = aws_lambda_function.device_token_lambda.runtime == "python3.11"
    error_message = "device_token_lambda runtime must be python3.11"
  }

  assert {
    condition     = aws_lambda_function.newsletter_scheduler.runtime == "python3.11"
    error_message = "newsletter_scheduler runtime must be python3.11"
  }

  assert {
    condition     = aws_lambda_function.newsletter_dispatcher.runtime == "python3.11"
    error_message = "newsletter_dispatcher runtime must be python3.11"
  }

  assert {
    condition     = aws_lambda_function.event_ping_dispatcher.runtime == "python3.11"
    error_message = "event_ping_dispatcher runtime must be python3.11"
  }

  assert {
    condition     = aws_lambda_function.push_receipt_checker.runtime == "python3.11"
    error_message = "push_receipt_checker runtime must be python3.11"
  }
}

# =============================================================================
# Lambda handler entrypoint — all must be handler.lambda_handler
# =============================================================================

run "all_lambdas_use_correct_handler" {
  command = plan

  assert {
    condition     = aws_lambda_function.notification_query_lambda.handler == "handler.lambda_handler"
    error_message = "notification_query_lambda handler must be 'handler.lambda_handler'"
  }

  assert {
    condition     = aws_lambda_function.device_token_lambda.handler == "handler.lambda_handler"
    error_message = "device_token_lambda handler must be 'handler.lambda_handler'"
  }

  assert {
    condition     = aws_lambda_function.newsletter_scheduler.handler == "handler.lambda_handler"
    error_message = "newsletter_scheduler handler must be 'handler.lambda_handler'"
  }

  assert {
    condition     = aws_lambda_function.newsletter_dispatcher.handler == "handler.lambda_handler"
    error_message = "newsletter_dispatcher handler must be 'handler.lambda_handler'"
  }

  assert {
    condition     = aws_lambda_function.event_ping_dispatcher.handler == "handler.lambda_handler"
    error_message = "event_ping_dispatcher handler must be 'handler.lambda_handler'"
  }

  assert {
    condition     = aws_lambda_function.push_receipt_checker.handler == "handler.lambda_handler"
    error_message = "push_receipt_checker handler must be 'handler.lambda_handler'"
  }
}

# =============================================================================
# Lambda environment variables — table names and endpoints wired correctly
# =============================================================================

run "notification_query_lambda_env_vars" {
  command = plan

  assert {
    condition     = aws_lambda_function.notification_query_lambda.environment[0].variables["CONNECTIONS_TABLE"] == var.connections_table
    error_message = "notification_query_lambda CONNECTIONS_TABLE must match var.connections_table"
  }

  assert {
    condition     = aws_lambda_function.notification_query_lambda.environment[0].variables["NOTIFICATIONS_TABLE"] == var.notifications_table
    error_message = "notification_query_lambda NOTIFICATIONS_TABLE must match var.notifications_table"
  }

  assert {
    condition     = aws_lambda_function.notification_query_lambda.environment[0].variables["DYNAMODB_ENDPOINT"] == var.dynamodb_endpoint
    error_message = "notification_query_lambda DYNAMODB_ENDPOINT must match var.dynamodb_endpoint"
  }

  assert {
    condition     = aws_lambda_function.notification_query_lambda.environment[0].variables["WS_URL"] == var.ws_url
    error_message = "notification_query_lambda WS_URL must match var.ws_url"
  }
}

run "device_token_lambda_env_vars" {
  command = plan

  assert {
    condition     = aws_lambda_function.device_token_lambda.environment[0].variables["USERS_TABLE"] == var.users_table
    error_message = "device_token_lambda USERS_TABLE must match var.users_table"
  }

  assert {
    condition     = aws_lambda_function.device_token_lambda.environment[0].variables["DYNAMODB_ENDPOINT"] == var.dynamodb_endpoint
    error_message = "device_token_lambda DYNAMODB_ENDPOINT must match var.dynamodb_endpoint"
  }
}

run "newsletter_scheduler_env_vars" {
  command = plan

  assert {
    condition     = aws_lambda_function.newsletter_scheduler.environment[0].variables["USERS_TABLE"] == var.users_table
    error_message = "newsletter_scheduler USERS_TABLE must match var.users_table"
  }

  assert {
    condition     = aws_lambda_function.newsletter_scheduler.environment[0].variables["SOCIAL_GRAPH_TABLE"] == var.social_graph_table
    error_message = "newsletter_scheduler SOCIAL_GRAPH_TABLE must match var.social_graph_table"
  }

  assert {
    condition     = aws_lambda_function.newsletter_scheduler.environment[0].variables["DAILY_POSTS_TABLE"] == var.daily_posts_table
    error_message = "newsletter_scheduler DAILY_POSTS_TABLE must match var.daily_posts_table"
  }

  assert {
    condition     = aws_lambda_function.newsletter_scheduler.environment[0].variables["EVENTS_TABLE"] == var.events_table
    error_message = "newsletter_scheduler EVENTS_TABLE must match var.events_table"
  }

  assert {
    condition     = aws_lambda_function.newsletter_scheduler.environment[0].variables["NEWSLETTERS_TABLE"] == var.newsletters_table
    error_message = "newsletter_scheduler NEWSLETTERS_TABLE must match var.newsletters_table"
  }

  assert {
    condition     = aws_lambda_function.newsletter_scheduler.environment[0].variables["SQS_ENDPOINT"] == var.sqs_endpoint
    error_message = "newsletter_scheduler SQS_ENDPOINT must match var.sqs_endpoint"
  }
}

run "newsletter_dispatcher_env_vars" {
  command = plan

  assert {
    condition     = aws_lambda_function.newsletter_dispatcher.environment[0].variables["CONNECTIONS_TABLE"] == var.connections_table
    error_message = "newsletter_dispatcher CONNECTIONS_TABLE must match var.connections_table"
  }

  assert {
    condition     = aws_lambda_function.newsletter_dispatcher.environment[0].variables["WS_EXECUTE_API_ENDPOINT"] == var.ws_execute_api_endpoint
    error_message = "newsletter_dispatcher WS_EXECUTE_API_ENDPOINT must match var.ws_execute_api_endpoint"
  }

  assert {
    condition     = aws_lambda_function.newsletter_dispatcher.environment[0].variables["NOTIFICATIONS_TABLE"] == var.notifications_table
    error_message = "newsletter_dispatcher NOTIFICATIONS_TABLE must match var.notifications_table"
  }
}

run "event_ping_dispatcher_env_vars" {
  command = plan

  assert {
    condition     = aws_lambda_function.event_ping_dispatcher.environment[0].variables["SOCIAL_GRAPH_TABLE"] == var.social_graph_table
    error_message = "event_ping_dispatcher SOCIAL_GRAPH_TABLE must match var.social_graph_table"
  }

  assert {
    condition     = aws_lambda_function.event_ping_dispatcher.environment[0].variables["CONNECTIONS_TABLE"] == var.connections_table
    error_message = "event_ping_dispatcher CONNECTIONS_TABLE must match var.connections_table"
  }

  assert {
    condition     = aws_lambda_function.event_ping_dispatcher.environment[0].variables["WS_EXECUTE_API_ENDPOINT"] == var.ws_execute_api_endpoint
    error_message = "event_ping_dispatcher WS_EXECUTE_API_ENDPOINT must match var.ws_execute_api_endpoint"
  }
}

run "push_receipt_checker_env_vars" {
  command = plan

  assert {
    condition     = aws_lambda_function.push_receipt_checker.environment[0].variables["NOTIFICATIONS_TABLE"] == var.notifications_table
    error_message = "push_receipt_checker NOTIFICATIONS_TABLE must match var.notifications_table"
  }

  assert {
    condition     = aws_lambda_function.push_receipt_checker.environment[0].variables["SQS_ENDPOINT"] == var.sqs_endpoint
    error_message = "push_receipt_checker SQS_ENDPOINT must match var.sqs_endpoint"
  }
}

# =============================================================================
# EventBridge schedule expressions
# =============================================================================

run "eventbridge_schedule_expressions_are_correct" {
  command = plan

  assert {
    condition     = aws_cloudwatch_event_rule.newsletter_scheduler.schedule_expression == "cron(25 8 * * ? *)"
    error_message = "newsletter_scheduler EventBridge rule schedule must be 'cron(25 8 * * ? *)'"
  }

  assert {
    condition     = aws_cloudwatch_event_rule.newsletter_dispatcher.schedule_expression == "cron(30 8 * * ? *)"
    error_message = "newsletter_dispatcher EventBridge rule schedule must be 'cron(30 8 * * ? *)'"
  }

  assert {
    condition     = aws_cloudwatch_event_rule.push_receipt_checker.schedule_expression == "rate(5 minutes)"
    error_message = "push_receipt_checker EventBridge rule schedule must be 'rate(5 minutes)'"
  }
}

run "eventbridge_rule_names_are_correct" {
  command = plan

  assert {
    condition     = aws_cloudwatch_event_rule.newsletter_scheduler.name == "newsletter-scheduler-rule"
    error_message = "EventBridge rule must be named 'newsletter-scheduler-rule'"
  }

  assert {
    condition     = aws_cloudwatch_event_rule.newsletter_dispatcher.name == "newsletter-dispatcher-rule"
    error_message = "EventBridge rule must be named 'newsletter-dispatcher-rule'"
  }

  assert {
    condition     = aws_cloudwatch_event_rule.push_receipt_checker.name == "push-receipt-checker-rule"
    error_message = "EventBridge rule must be named 'push-receipt-checker-rule'"
  }
}

run "eventbridge_targets_point_to_correct_lambdas" {
  command = plan

  assert {
    condition     = aws_cloudwatch_event_target.newsletter_scheduler.rule == aws_cloudwatch_event_rule.newsletter_scheduler.name
    error_message = "newsletter_scheduler EventBridge target must reference the newsletter_scheduler rule"
  }

  assert {
    condition     = aws_cloudwatch_event_target.newsletter_scheduler.arn == aws_lambda_function.newsletter_scheduler.arn
    error_message = "newsletter_scheduler EventBridge target ARN must be the newsletter_scheduler Lambda ARN"
  }

  assert {
    condition     = aws_cloudwatch_event_target.newsletter_dispatcher.rule == aws_cloudwatch_event_rule.newsletter_dispatcher.name
    error_message = "newsletter_dispatcher EventBridge target must reference the newsletter_dispatcher rule"
  }

  assert {
    condition     = aws_cloudwatch_event_target.newsletter_dispatcher.arn == aws_lambda_function.newsletter_dispatcher.arn
    error_message = "newsletter_dispatcher EventBridge target ARN must be the newsletter_dispatcher Lambda ARN"
  }

  assert {
    condition     = aws_cloudwatch_event_target.push_receipt_checker.rule == aws_cloudwatch_event_rule.push_receipt_checker.name
    error_message = "push_receipt_checker EventBridge target must reference the push_receipt_checker rule"
  }

  assert {
    condition     = aws_cloudwatch_event_target.push_receipt_checker.arn == aws_lambda_function.push_receipt_checker.arn
    error_message = "push_receipt_checker EventBridge target ARN must be the push_receipt_checker Lambda ARN"
  }
}

# =============================================================================
# SQS event source mapping — event_ping_dispatcher
# =============================================================================

run "sqs_event_source_mapping_batch_size_and_enabled" {
  command = plan

  assert {
    condition     = aws_lambda_event_source_mapping.event_ping_sqs.batch_size == 10
    error_message = "SQS event source mapping batch_size must be 10 — README contract"
  }

  assert {
    condition     = aws_lambda_event_source_mapping.event_ping_sqs.enabled == true
    error_message = "SQS event source mapping must be enabled = true"
  }
}

run "sqs_event_source_mapping_wires_correct_queue_to_lambda" {
  command = plan

  assert {
    condition     = aws_lambda_event_source_mapping.event_ping_sqs.event_source_arn == aws_sqs_queue.events_notification.arn
    error_message = "SQS ESM event_source_arn must reference the events-notification-queue"
  }

  assert {
    condition     = aws_lambda_event_source_mapping.event_ping_sqs.function_name == aws_lambda_function.event_ping_dispatcher.arn
    error_message = "SQS ESM function_name must reference the event_ping_dispatcher Lambda ARN"
  }
}

# =============================================================================
# API Gateway — authorization on all 3 routes must be COGNITO_USER_POOLS
# =============================================================================

run "api_gateway_route_authorization_is_cognito" {
  command = plan

  assert {
    condition     = aws_api_gateway_method.bff_load_get.authorization == "COGNITO_USER_POOLS"
    error_message = "GET /bff/load must use COGNITO_USER_POOLS authorization"
  }

  assert {
    condition     = aws_api_gateway_method.bff_load_get.authorizer_id == var.cognito_authorizer_id
    error_message = "GET /bff/load authorizer_id must match var.cognito_authorizer_id"
  }

  assert {
    condition     = aws_api_gateway_method.notification_list_get.authorization == "COGNITO_USER_POOLS"
    error_message = "GET /notification/list must use COGNITO_USER_POOLS authorization"
  }

  assert {
    condition     = aws_api_gateway_method.notification_list_get.authorizer_id == var.cognito_authorizer_id
    error_message = "GET /notification/list authorizer_id must match var.cognito_authorizer_id"
  }

  assert {
    condition     = aws_api_gateway_method.user_device_token_post.authorization == "COGNITO_USER_POOLS"
    error_message = "POST /user/device-token must use COGNITO_USER_POOLS authorization"
  }

  assert {
    condition     = aws_api_gateway_method.user_device_token_post.authorizer_id == var.cognito_authorizer_id
    error_message = "POST /user/device-token authorizer_id must match var.cognito_authorizer_id"
  }
}

run "api_gateway_route_http_methods_are_correct" {
  command = plan

  assert {
    condition     = aws_api_gateway_method.bff_load_get.http_method == "GET"
    error_message = "/bff/load must use GET http_method"
  }

  assert {
    condition     = aws_api_gateway_method.notification_list_get.http_method == "GET"
    error_message = "/notification/list must use GET http_method"
  }

  assert {
    condition     = aws_api_gateway_method.user_device_token_post.http_method == "POST"
    error_message = "/user/device-token must use POST http_method"
  }
}

# =============================================================================
# API Gateway — integrations are AWS_PROXY type
# =============================================================================

run "api_gateway_integrations_are_aws_proxy" {
  command = plan

  assert {
    condition     = aws_api_gateway_integration.bff_load_get.type == "AWS_PROXY"
    error_message = "/bff/load GET integration must be AWS_PROXY type"
  }

  assert {
    condition     = aws_api_gateway_integration.notification_list_get.type == "AWS_PROXY"
    error_message = "/notification/list GET integration must be AWS_PROXY type"
  }

  assert {
    condition     = aws_api_gateway_integration.user_device_token_post.type == "AWS_PROXY"
    error_message = "/user/device-token POST integration must be AWS_PROXY type"
  }
}

run "api_gateway_integrations_use_post_for_lambda_invocation" {
  command = plan

  # Lambda integrations always use POST as the integration_http_method
  assert {
    condition     = aws_api_gateway_integration.bff_load_get.integration_http_method == "POST"
    error_message = "/bff/load GET integration_http_method must be POST (Lambda proxy contract)"
  }

  assert {
    condition     = aws_api_gateway_integration.notification_list_get.integration_http_method == "POST"
    error_message = "/notification/list GET integration_http_method must be POST (Lambda proxy contract)"
  }

  assert {
    condition     = aws_api_gateway_integration.user_device_token_post.integration_http_method == "POST"
    error_message = "/user/device-token POST integration_http_method must be POST (Lambda proxy contract)"
  }
}

# =============================================================================
# API Gateway — resource path parts
# =============================================================================

run "api_gateway_resource_path_parts_are_correct" {
  command = plan

  assert {
    condition     = aws_api_gateway_resource.bff.path_part == "bff"
    error_message = "bff resource path_part must be 'bff'"
  }

  assert {
    condition     = aws_api_gateway_resource.bff_load.path_part == "load"
    error_message = "bff_load resource path_part must be 'load'"
  }

  assert {
    condition     = aws_api_gateway_resource.notification_root.path_part == "notification"
    error_message = "notification_root resource path_part must be 'notification'"
  }

  assert {
    condition     = aws_api_gateway_resource.notification_list.path_part == "list"
    error_message = "notification_list resource path_part must be 'list'"
  }

  assert {
    condition     = aws_api_gateway_resource.user_device_token.path_part == "device-token"
    error_message = "user_device_token resource path_part must be 'device-token'"
  }
}

# =============================================================================
# Lambda permissions — EventBridge principals
# =============================================================================

run "lambda_permissions_for_eventbridge_are_correct" {
  command = plan

  assert {
    condition     = aws_lambda_permission.newsletter_scheduler_eb.principal == "events.amazonaws.com"
    error_message = "newsletter_scheduler Lambda permission principal must be events.amazonaws.com"
  }

  assert {
    condition     = aws_lambda_permission.newsletter_dispatcher_eb.principal == "events.amazonaws.com"
    error_message = "newsletter_dispatcher Lambda permission principal must be events.amazonaws.com"
  }

  assert {
    condition     = aws_lambda_permission.push_receipt_checker_eb.principal == "events.amazonaws.com"
    error_message = "push_receipt_checker Lambda permission principal must be events.amazonaws.com"
  }
}

run "lambda_permissions_for_apigateway_are_correct" {
  command = plan

  assert {
    condition     = aws_lambda_permission.notification_query_apigw.principal == "apigateway.amazonaws.com"
    error_message = "notification_query_lambda API Gateway permission principal must be apigateway.amazonaws.com"
  }

  assert {
    condition     = aws_lambda_permission.device_token_apigw.principal == "apigateway.amazonaws.com"
    error_message = "device_token_lambda API Gateway permission principal must be apigateway.amazonaws.com"
  }
}

# =============================================================================
# Module outputs
# =============================================================================

run "outputs_are_declared_and_non_empty" {
  command = plan

  assert {
    condition     = output.newsletter_queue_url != null
    error_message = "newsletter_queue_url output must be declared and non-null"
  }

  assert {
    condition     = output.events_notification_queue_url != null
    error_message = "events_notification_queue_url output must be declared and non-null"
  }
}
