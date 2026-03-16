terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region                      = "eu-west-3"
  access_key                  = "NO_CREDENTIALS_REQUIRED"
  secret_key                  = "NO_CREDENTIALS_REQUIRED"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true

  endpoints {
    dynamodb              = "http://localhost:4566"
    apigateway            = "http://localhost:4566"
    cognitoidentity       = "http://localhost:4566"
    cognitoidentityprovider = "http://localhost:4566"
  }
}

# =====================================================
# MODULE ORCHESTRATION
# =====================================================

module "dynamodb" {
  source = "../../modules/dynamodb"
}

module "apigateway" {
  source = "../../modules/apigateway"
}

module "cognito" {
  source = "../../modules/cognito"

  # Pass API Gateway details to Cognito
  api_gateway_rest_api_id    = module.apigateway.rest_api_id
  api_gateway_root_resource_id = module.apigateway.root_resource_id

  depends_on = [module.apigateway]
}

# =====================================================
# OUTPUTS - For Frontend & Testing
# =====================================================

output "cognito_user_pool_id" {
  description = "Cognito User Pool ID"
  value       = module.cognito.cognito_user_pool_id
}

output "cognito_client_id" {
  description = "Cognito Client ID"
  value       = module.cognito.cognito_client_id
}

output "api_gateway_url" {
  description = "API Gateway invoke URL"
  value       = module.apigateway.api_gateway_url
}

output "cognito_domain" {
  description = "Cognito domain for OAuth"
  value       = module.cognito.cognito_domain
}

output "cognito_authorizer_id" {
  description = "Cognito Authorizer ID for API Gateway"
  value       = module.cognito.cognito_authorizer_id
}
