data "archive_file" "ws_connect_handler" {
  type        = "zip"
  source_dir  = "${path.module}/lambda/ws_connect_handler"
  output_path = "${path.module}/lambda/ws_connect_handler.zip"
}

resource "aws_iam_role" "ws_lambda_role" {
  name = "ws-connect-handler-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "ws_lambda_basic" {
  role       = aws_iam_role.ws_lambda_role.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "ws_lambda_inline" {
  name = "ws-connect-handler-inline"
  role = aws_iam_role.ws_lambda_role.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:UpdateItem", "dynamodb:GetItem", "dynamodb:Query"]
      Resource = "arn:aws:dynamodb:${var.aws_region}:*:table/${var.connections_table}"
    }]
  })
}

resource "aws_lambda_function" "ws_connect_handler" {
  function_name    = "ws_connect_handler"
  role             = aws_iam_role.ws_lambda_role.arn
  handler          = "handler.lambda_handler"
  runtime          = "python3.11"
  filename         = data.archive_file.ws_connect_handler.output_path
  source_code_hash = data.archive_file.ws_connect_handler.output_base64sha256

  environment {
    variables = {
      CONNECTIONS_TABLE = var.connections_table
      DYNAMODB_ENDPOINT = var.dynamodb_endpoint
      AWS_REGION        = var.aws_region
    }
  }
}

resource "aws_apigatewayv2_api" "ws" {
  name                       = "bubble-ws"
  protocol_type              = "WEBSOCKET"
  route_selection_expression = "$request.body.action"
}

resource "aws_apigatewayv2_stage" "ws" {
  api_id      = aws_apigatewayv2_api.ws.id
  name        = "ws"
  auto_deploy = true
}

resource "aws_apigatewayv2_integration" "ws_lambda" {
  api_id           = aws_apigatewayv2_api.ws.id
  integration_type = "AWS_PROXY"
  integration_uri  = aws_lambda_function.ws_connect_handler.invoke_arn
}

resource "aws_apigatewayv2_route" "connect" {
  api_id    = aws_apigatewayv2_api.ws.id
  route_key = "$connect"
  target    = "integrations/${aws_apigatewayv2_integration.ws_lambda.id}"
}

resource "aws_apigatewayv2_route" "disconnect" {
  api_id    = aws_apigatewayv2_api.ws.id
  route_key = "$disconnect"
  target    = "integrations/${aws_apigatewayv2_integration.ws_lambda.id}"
}

resource "aws_apigatewayv2_route" "default" {
  api_id    = aws_apigatewayv2_api.ws.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.ws_lambda.id}"
}

resource "aws_lambda_permission" "apigw_ws" {
  statement_id  = "AllowAPIGatewayWS"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.ws_connect_handler.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.ws.execution_arn}/*/*"
}
