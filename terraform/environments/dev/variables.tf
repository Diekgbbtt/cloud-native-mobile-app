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
