variable "geoapify_api_key" {
  description = "Geoapify API key (dev only — committed in terraform.tfvars for local LocalStack use)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "smtp_password" {
  description = "Gmail App Password for bubbleapp001.noreply@gmail.com (dev only — committed in terraform.tfvars for local LocalStack use)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "localstack_internal_endpoint" {
  description = "LocalStack endpoint reachable from inside ECS containers. Use container name (http://localstack-main:4566) in CI, host.docker.internal in local dev."
  type        = string
  default     = "http://host.docker.internal:4566"
}
