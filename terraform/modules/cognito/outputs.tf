output "cognito_user_pool_id" {
  description = "The ID of the Cognito user pool"
  value       = aws_cognito_user_pool.users_pool.id
}

output "cognito_user_pool_arn" {
  description = "The ARN of the Cognito user pool"
  value       = aws_cognito_user_pool.users_pool.arn
}

output "cognito_client_id" {
  description = "The client ID of the Cognito user pool client"
  value       = aws_cognito_user_pool_client.users_client.id
}

output "cognito_domain" {
  description = "The Cognito user pool domain"
  value       = aws_cognito_user_pool_domain.main.domain
}

output "cognito_authorizer_id" {
  description = "The ID of the Cognito authorizer for API Gateway"
  value       = aws_api_gateway_authorizer.cognito_authorizer.id
}

output "cognito_hosted_ui_url" {
  description = "The Cognito hosted UI URL"
  value       = "https://${aws_cognito_user_pool_domain.main.domain}.auth.000000000000.amazoncognito.com/login?client_id=${aws_cognito_user_pool_client.users_client.id}&response_type=code&redirect_uri=http://localhost:3000/callback"
}
