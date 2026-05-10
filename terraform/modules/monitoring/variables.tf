variable "repo_root" {
  description = "Absolute path to the repository root"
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
