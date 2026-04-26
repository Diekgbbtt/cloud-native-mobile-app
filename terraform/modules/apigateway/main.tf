variable "stage_name" {
  description = "Deployment stage name for the API Gateway (for example dev, prod)."
  type        = string
  default     = "api"
}

variable "service_integration_base_urls" {
  description = "Optional override for service integration base URLs keyed by service name."
  type        = map(string)
  default     = {}
}

variable "cognito_user_pool_arn" {
  description = "Cognito User Pool ARN used by API Gateway authorizer."
  type        = string
}

variable "external_integration_arns" {
  description = "ARNs of external integrations (e.g., Lambda functions) to include in deployment triggers."
  type        = list(string)
  default     = []
}

variable "external_module_depends_on" {
  description = "List of external modules to add as dependencies to the stage (forces dependency ordering)."
  type        = list(any)
  default     = []
}
