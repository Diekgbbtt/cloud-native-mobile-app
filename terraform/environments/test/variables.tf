variable "server_host" {
  description = "Hostname or IP of the test server. Used to construct media URLs, presigned URLs, and frontend env vars."
  type        = string
  default     = "staging-bubble.com"
}

variable "geoapify_api_key" {
  description = "Geoapify API key for the location service"
  type        = string
  sensitive   = true
  default     = ""
}

variable "smtp_password" {
  description = "Gmail App Password for bubbleapp001.noreply@gmail.com"
  type        = string
  sensitive   = true
  default     = ""
}
