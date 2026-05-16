variable "cognito_user_pool_id" {
  description = "Cognito User Pool ID passed to the Lambda as an environment variable."
  type        = string
}

variable "cognito_user_pool_arn" {
  description = "Cognito User Pool ARN used in the IAM inline policy to restrict cognito-idp actions."
  type        = string
}

variable "cognito_client_id" {
  description = "Cognito App Client ID passed to the Lambda as an environment variable."
  type        = string
}

variable "google_client_id" {
  description = "Google OAuth client ID. Set to 'dev-bypass' in LocalStack dev to skip cryptographic signature verification."
  type        = string
}

variable "users_table" {
  description = "DynamoDB table name for user profiles."
  type        = string
  default     = "Users"
}

variable "dynamodb_endpoint" {
  description = "DynamoDB endpoint URL. Use 'http://host.docker.internal:4566' for LocalStack."
  type        = string
}

variable "cognito_endpoint" {
  description = "Cognito IDP endpoint URL. Use 'http://host.docker.internal:4566' for LocalStack."
  type        = string
}

variable "aws_region" {
  description = "AWS region used by the Lambda's boto3 clients."
  type        = string
}

variable "rest_api_id" {
  description = "REST API ID from the apigateway module. The Lambda route is attached to this API."
  type        = string
}

variable "root_resource_id" {
  description = "Root resource ID of the REST API. The /auth path is created as a child of this resource."
  type        = string
}

variable "stage_name" {
  description = "API Gateway stage name (e.g. 'api'). Used by the CLI redeployment to update the existing stage."
  type        = string
}

