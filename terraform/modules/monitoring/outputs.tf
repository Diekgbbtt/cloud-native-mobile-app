output "prometheus_url" {
  description = "Prometheus UI URL"
  value       = "http://localhost:${var.prometheus_port}"
}

output "grafana_url" {
  description = "Grafana UI URL"
  value       = "http://localhost:${var.grafana_port}"
}

output "blackbox_url" {
  description = "Blackbox exporter URL"
  value       = "http://localhost:${var.blackbox_port}"
}

output "cadvisor_url" {
  description = "cAdvisor UI URL"
  value       = "http://localhost:${var.cadvisor_port}"
}
