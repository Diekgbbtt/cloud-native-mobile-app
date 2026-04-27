variable "geoapify_api_key" {
  description = "Geoapify API key (dev only — committed in terraform.tfvars for local LocalStack use)"
  type        = string
  sensitive   = true
}
