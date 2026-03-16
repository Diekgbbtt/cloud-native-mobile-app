output "rest_api_id" {
  description = "The ID of the REST API"
  value       = aws_api_gateway_rest_api.main_api.id
}

output "root_resource_id" {
  description = "The ID of the root resource"
  value       = data.aws_api_gateway_resource.root.id
}

output "api_gateway_url" {
  description = "The invoke URL of the API Gateway"
  value       = aws_api_gateway_stage.dev.invoke_url
}

output "dev_stage_name" {
  description = "The name of the dev stage"
  value       = aws_api_gateway_stage.dev.stage_name
}
