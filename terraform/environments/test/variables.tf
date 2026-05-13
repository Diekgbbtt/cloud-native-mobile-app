variable "server_public_ip" {
  description = "Public IP of the remote test server. Used to construct media URLs, presigned URLs, and frontend env vars."
  type        = string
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
