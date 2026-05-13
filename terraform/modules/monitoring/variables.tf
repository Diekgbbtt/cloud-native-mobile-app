variable "repo_root" {
  description = "Absolute path to the repository root"
  type        = string
}

variable "image_build_id" {
  description = "ID of the image-build null_resource; forces monitoring restart whenever microservice images are rebuilt"
  type        = string
}

variable "prometheus_port" {
  description = "Host port for Prometheus UI"
  type        = number
  default     = 9090
}

variable "grafana_port" {
  description = "Host port for Grafana UI"
  type        = number
  default     = 3000
}

variable "blackbox_port" {
  description = "Host port for the blackbox exporter"
  type        = number
  default     = 9115
}

variable "cadvisor_port" {
  description = "Host port for cAdvisor"
  type        = number
  default     = 8080
}

variable "bind_address" {
  description = "Host IP to bind Prometheus and Grafana ports. 127.0.0.1 = local only, 0.0.0.0 = all interfaces."
  type        = string
  default     = "127.0.0.1"
}

variable "grafana_anonymous_access" {
  description = "Whether to enable Grafana anonymous read access. Set to false when publicly exposed."
  type        = string
  default     = "true"
}
