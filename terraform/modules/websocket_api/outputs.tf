output "ws_api_id" {
  value = aws_apigatewayv2_api.ws.id
}

output "ws_stage_invoke_url" {
  value = aws_apigatewayv2_stage.ws.invoke_url
}

output "ws_connect_handler_arn" {
  value = aws_lambda_function.ws_connect_handler.arn
}
