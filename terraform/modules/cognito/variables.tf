variable "google_client_secret" {
  description = "Google OAuth client secret for Cognito Identity Provider. LocalStack does not validate this value."
  type        = string
  sensitive   = true
  default     = "localstack-dummy"
}
