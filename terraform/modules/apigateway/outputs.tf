output "rest_api_id" {
  description = "The ID of the REST API"
  value       = aws_api_gateway_rest_api.main_api.id
}

output "root_resource_id" {
  description = "The ID of the root resource"
  value       = data.aws_api_gateway_resource.root.id
}

output "api_gateway_localhost_url" {
  description = "LocalStack API Gateway invoke URL"
  value       = "http://localhost:4566/rest"
}

output "dev_stage_name" {
  description = "The configured API Gateway stage name"
  value       = aws_api_gateway_stage.default.stage_name
}

output "localstack_base_url" {
  description = "Fixed LocalStack edge endpoint base URL"
  value       = "http://localhost:4566"
}

output "cognito_authorizer_id" {
  description = "The ID of the Cognito authorizer attached to API Gateway"
  value       = aws_api_gateway_authorizer.cognito_authorizer.id
}

output "api_gateway_url" {
  description = "LocalStack API Gateway invoke URL"
  # Updated to use LocalStack's host-based routing with your exact resource names
  value       = "http://${aws_api_gateway_rest_api.main_api.id}.execute-api.localhost.localstack.cloud:4566/${aws_api_gateway_stage.default.stage_name}"
}