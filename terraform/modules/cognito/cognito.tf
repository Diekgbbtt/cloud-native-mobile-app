#Cognito User Pool and Client Configuration

resource "aws_cognito_user_pool" "users_pool" {
  name = "mvp-users-pool"

  password_policy {
    minimum_length    = 8
    require_uppercase = true
    require_lowercase = true
    require_numbers   = true
    require_symbols   = false
  }

  auto_verified_attributes = ["email"]
}

resource "aws_cognito_user_pool_client" "users_client" {
  name                         = "mvp-users-client"
  user_pool_id                 = aws_cognito_user_pool.users_pool.id
  generate_secret              = false
  allowed_oauth_flows          = ["code", "implicit"]
  allowed_oauth_scopes         = ["openid", "email", "profile"]
  allowed_oauth_flows_user_pool_client = true
  explicit_auth_flows          = ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]
  callback_urls                = ["http://localhost:3000/callback", "http://localhost:8000/callback"]
}

#API Gateway Authorizer for Cognito
resource "aws_api_gateway_authorizer" "cognito_authorizer" {
  name          = "cognito-authorizer"
  type          = "COGNITO_USER_POOLS"
  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  provider_arns = [aws_cognito_user_pool.users_pool.arn]
}

#Cognito login endpoint /login
resource "aws_api_gateway_resource" "login" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = data.aws_api_gateway_resource.root.id
  path_part   = "login"
}

resource "aws_api_gateway_method" "login_post" {
  rest_api_id      = aws_api_gateway_rest_api.main_api.id
  resource_id      = aws_api_gateway_resource.login.id
  http_method      = "POST"
  authorization    = "NONE"
  # This endpoint doesn't need auth - it's for logging in
}

resource "aws_api_gateway_integration" "login_integration" {
  rest_api_id      = aws_api_gateway_rest_api.main_api.id
  resource_id      = aws_api_gateway_resource.login.id
  http_method      = aws_api_gateway_method.login_post.http_method
  type             = "MOCK"
  request_templates = {
    "application/json" = jsonencode({
      statusCode = 200
    })
  }
}


output "cognito_user_pool_id" {
  value = aws_cognito_user_pool.users_pool.id
}

output "cognito_client_id" {
  value = aws_cognito_user_pool_client.users_client.id
}

output "api_gateway_url" {
  value = aws_api_gateway_stage.dev.invoke_url
}