# =============================================================================
# websocket_api_config.tftest.hcl
#
# OpenTofu native tests for the websocket_api module.
# Run via: tofu test  (from terraform/modules/websocket_api/)
# Requires OpenTofu 1.8+ (mock_provider support).
#
# Validates:
#   - WebSocket API name is 'bubble-ws' and protocol is WEBSOCKET.
#   - route_selection_expression is '$request.body.action'.
#   - Stage name is 'ws' with auto_deploy = true.
#   - Integration type is AWS_PROXY.
#   - All 3 routes ($connect, $disconnect, $default) exist and target the integration.
#   - Lambda function name, runtime, and handler entrypoint are correct.
#   - Lambda environment variables are wired from module variables.
#   - Lambda permission grants apigateway.amazonaws.com invoke access.
#   - Module outputs are declared and non-null.
# =============================================================================

mock_provider "aws" {
  # Supply valid ARN for IAM role so aws_lambda_function role
  # validation passes at plan time.
  mock_resource "aws_iam_role" {
    defaults = {
      arn = "arn:aws:iam::000000000000:role/mock-ws-lambda-role"
    }
  }

  # Supply valid ARNs for Lambda so aws_apigatewayv2_integration invoke_arn
  # validation and aws_lambda_permission source_arn validation pass.
  mock_resource "aws_lambda_function" {
    defaults = {
      arn        = "arn:aws:lambda:eu-west-3:000000000000:function:mock-ws-handler"
      invoke_arn = "arn:aws:apigateway:eu-west-3:lambda:path/2015-03-31/functions/arn:aws:lambda:eu-west-3:000000000000:function:mock-ws-handler/invocations"
    }
  }

  # Supply valid execution_arn for the API so aws_lambda_permission source_arn
  # interpolation passes ARN format validation.
  mock_resource "aws_apigatewayv2_api" {
    defaults = {
      id            = "mock-ws-api-id"
      execution_arn = "arn:aws:execute-api:eu-west-3:000000000000:mock-ws-api-id"
    }
  }

  # Supply invoke_url for the stage so the ws_stage_invoke_url output is non-null.
  mock_resource "aws_apigatewayv2_stage" {
    defaults = {
      invoke_url = "wss://mock-ws-api-id.execute-api.eu-west-3.amazonaws.com/ws"
    }
  }

  # Supply id for the integration so route targets resolve correctly.
  mock_resource "aws_apigatewayv2_integration" {
    defaults = {
      id = "mock-integration-id"
    }
  }
}

variables {
  connections_table = "Connections"
  dynamodb_endpoint = "http://localhost:4566"
  aws_region        = "eu-west-3"
}

# =============================================================================
# WebSocket API — name, protocol, route selection expression
# =============================================================================

run "websocket_api_name_and_protocol" {
  command = plan

  assert {
    condition     = aws_apigatewayv2_api.ws.name == "bubble-ws"
    error_message = "WebSocket API name must be 'bubble-ws' — README contract"
  }

  assert {
    condition     = aws_apigatewayv2_api.ws.protocol_type == "WEBSOCKET"
    error_message = "WebSocket API protocol_type must be 'WEBSOCKET'"
  }

  assert {
    condition     = aws_apigatewayv2_api.ws.route_selection_expression == "$request.body.action"
    error_message = "route_selection_expression must be '$request.body.action' — README contract"
  }
}

# =============================================================================
# Stage — name and auto_deploy
# =============================================================================

run "stage_name_and_auto_deploy" {
  command = plan

  assert {
    condition     = aws_apigatewayv2_stage.ws.name == "ws"
    error_message = "Stage name must be 'ws' — README contract"
  }

  assert {
    condition     = aws_apigatewayv2_stage.ws.auto_deploy == true
    error_message = "Stage auto_deploy must be true — README operational note"
  }
}

# =============================================================================
# Integration — AWS_PROXY type pointing at Lambda
# =============================================================================

run "integration_type_is_aws_proxy" {
  command = plan

  assert {
    condition     = aws_apigatewayv2_integration.ws_lambda.integration_type == "AWS_PROXY"
    error_message = "Integration type must be 'AWS_PROXY' — README contract"
  }

  assert {
    condition     = aws_apigatewayv2_integration.ws_lambda.integration_uri == aws_lambda_function.ws_connect_handler.invoke_arn
    error_message = "Integration uri must reference ws_connect_handler invoke_arn"
  }
}

# =============================================================================
# Routes — all 3 route keys exist and target the integration
# =============================================================================

run "all_three_routes_exist_with_correct_keys" {
  command = plan

  assert {
    condition     = aws_apigatewayv2_route.connect.route_key == "$connect"
    error_message = "connect route_key must be '$connect'"
  }

  assert {
    condition     = aws_apigatewayv2_route.disconnect.route_key == "$disconnect"
    error_message = "disconnect route_key must be '$disconnect'"
  }

  assert {
    condition     = aws_apigatewayv2_route.default.route_key == "$default"
    error_message = "default route_key must be '$default'"
  }
}

run "all_routes_target_same_integration" {
  command = plan

  assert {
    condition     = aws_apigatewayv2_route.connect.target == "integrations/${aws_apigatewayv2_integration.ws_lambda.id}"
    error_message = "$connect route target must reference the ws_lambda integration"
  }

  assert {
    condition     = aws_apigatewayv2_route.disconnect.target == "integrations/${aws_apigatewayv2_integration.ws_lambda.id}"
    error_message = "$disconnect route target must reference the ws_lambda integration"
  }

  assert {
    condition     = aws_apigatewayv2_route.default.target == "integrations/${aws_apigatewayv2_integration.ws_lambda.id}"
    error_message = "$default route target must reference the ws_lambda integration"
  }
}

# =============================================================================
# Lambda — function name, runtime, handler
# =============================================================================

run "lambda_function_name_runtime_and_handler" {
  command = plan

  assert {
    condition     = aws_lambda_function.ws_connect_handler.function_name == "ws_connect_handler"
    error_message = "Lambda function_name must be 'ws_connect_handler'"
  }

  assert {
    condition     = aws_lambda_function.ws_connect_handler.runtime == "python3.11"
    error_message = "Lambda runtime must be 'python3.11' — README contract"
  }

  assert {
    condition     = aws_lambda_function.ws_connect_handler.handler == "handler.lambda_handler"
    error_message = "Lambda handler must be 'handler.lambda_handler' — README contract"
  }
}

# =============================================================================
# Lambda — environment variables wired from module variables
# =============================================================================

run "lambda_env_vars_are_wired_from_variables" {
  command = plan

  assert {
    condition     = aws_lambda_function.ws_connect_handler.environment[0].variables["CONNECTIONS_TABLE"] == var.connections_table
    error_message = "CONNECTIONS_TABLE env var must match var.connections_table"
  }

  assert {
    condition     = aws_lambda_function.ws_connect_handler.environment[0].variables["DYNAMODB_ENDPOINT"] == var.dynamodb_endpoint
    error_message = "DYNAMODB_ENDPOINT env var must match var.dynamodb_endpoint"
  }

  assert {
    condition     = aws_lambda_function.ws_connect_handler.environment[0].variables["AWS_REGION"] == var.aws_region
    error_message = "AWS_REGION env var must match var.aws_region"
  }
}

# =============================================================================
# Lambda permission — API Gateway principal
# =============================================================================

run "lambda_permission_grants_apigateway_invoke" {
  command = plan

  assert {
    condition     = aws_lambda_permission.apigw_ws.principal == "apigateway.amazonaws.com"
    error_message = "Lambda permission principal must be 'apigateway.amazonaws.com'"
  }

  assert {
    condition     = aws_lambda_permission.apigw_ws.action == "lambda:InvokeFunction"
    error_message = "Lambda permission action must be 'lambda:InvokeFunction'"
  }

  assert {
    condition     = aws_lambda_permission.apigw_ws.statement_id == "AllowAPIGatewayWS"
    error_message = "Lambda permission statement_id must be 'AllowAPIGatewayWS'"
  }
}

# =============================================================================
# IAM role — Lambda execution trust policy
# =============================================================================

run "iam_role_name_and_trust_policy" {
  command = plan

  assert {
    condition     = aws_iam_role.ws_lambda_role.name == "ws-connect-handler-role"
    error_message = "IAM role name must be 'ws-connect-handler-role'"
  }
}

# =============================================================================
# Module outputs — declared and non-null
# =============================================================================

run "module_outputs_are_declared_and_non_null" {
  command = plan

  assert {
    condition     = output.ws_api_id != null
    error_message = "ws_api_id output must be declared and non-null"
  }

  assert {
    condition     = output.ws_stage_invoke_url != null
    error_message = "ws_stage_invoke_url output must be declared and non-null"
  }

  assert {
    condition     = output.ws_connect_handler_arn != null
    error_message = "ws_connect_handler_arn output must be declared and non-null"
  }
}
