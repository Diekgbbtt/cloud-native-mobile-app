locals {
  config_dir = abspath("${path.module}/config")
  prometheus = "bubble-prometheus"
  grafana    = "bubble-grafana"
  blackbox   = "bubble-blackbox"
  cadvisor   = "bubble-cadvisor"
}

# ── Start monitoring containers ──────────────────────────────────────────────
resource "null_resource" "monitoring_stack" {
  triggers = {
    prometheus_config = filemd5("${local.config_dir}/prometheus.yml")
    alerts_config     = filemd5("${local.config_dir}/alerts.yml")
    blackbox_config   = filemd5("${local.config_dir}/blackbox.yml")
    grafana_ds_config = filemd5("${local.config_dir}/grafana/provisioning/datasources/prometheus.yml")
    grafana_db_config = filemd5("${local.config_dir}/grafana/provisioning/dashboards/dashboards.yml")
    grafana_dashboard = filemd5("${local.config_dir}/grafana/provisioning/dashboards/bubble_dashboard.json")
    image_build_id    = var.image_build_id
  }

  provisioner "local-exec" {
    interpreter = ["bash", "-c"]
    command     = <<-EOT
      set -e
      # Prevent Git Bash from converting Unix container paths to Windows paths
      export MSYS_NO_PATHCONV=1

      # Ensure shared network exists
      docker network create bubble-monitoring 2>/dev/null || true

      # Remove stale containers if a config changed (triggers fired)
      docker stop bubble-prometheus bubble-grafana bubble-blackbox bubble-cadvisor 2>/dev/null || true
      docker rm   bubble-prometheus bubble-grafana bubble-blackbox bubble-cadvisor 2>/dev/null || true

      # Prometheus
      docker run -d \
        --name ${local.prometheus} \
        --network bubble-monitoring \
        --add-host host.docker.internal:host-gateway \
        -p ${var.bind_address}:${var.prometheus_port}:9090 \
        -v ${local.config_dir}:/etc/prometheus:ro \
        prom/prometheus:latest \
        --config.file=/etc/prometheus/prometheus.yml \
        --storage.tsdb.path=/prometheus \
        --web.enable-lifecycle

      # Grafana
      docker run -d \
        --name ${local.grafana} \
        --network bubble-monitoring \
        --add-host host.docker.internal:host-gateway \
        -p ${var.bind_address}:${var.grafana_port}:3000 \
        -e GF_SECURITY_ADMIN_USER=admin \
        -e GF_SECURITY_ADMIN_PASSWORD=admin \
        -e GF_AUTH_ANONYMOUS_ENABLED=${var.grafana_anonymous_access} \
        -v ${local.config_dir}/grafana/provisioning:/etc/grafana/provisioning:ro \
        grafana/grafana:latest

      # Blackbox exporter
      docker run -d \
        --name ${local.blackbox} \
        --add-host host.docker.internal:host-gateway \
        -p ${var.blackbox_port}:9115 \
        -v ${local.config_dir}/blackbox.yml:/etc/blackbox_exporter/config.yml:ro \
        prom/blackbox-exporter:latest \
        --config.file=/etc/blackbox_exporter/config.yml

      # cAdvisor requires direct Linux kernel access — only runs on Linux.
      # Docker Desktop on Windows and macOS blocks the required kernel mounts,
      # so it is skipped there automatically.
      if [ "$(uname -s)" = "Linux" ]; then
        docker run -d \
          --name ${local.cadvisor} \
          -p ${var.cadvisor_port}:8080 \
          --volume /:/rootfs:ro \
          --volume /var/run:/var/run:ro \
          --volume /sys:/sys:ro \
          --volume /var/lib/docker/:/var/lib/docker:ro \
          --volume /dev/disk/:/dev/disk:ro \
          --privileged \
          --device /dev/kmsg \
          gcr.io/cadvisor/cadvisor:latest
        echo "  cAdvisor   : http://localhost:${var.cadvisor_port}"
      else
        echo "  cAdvisor   : SKIPPED (requires Linux — detected $(uname -s))"
      fi

      echo "Monitoring stack started:"
      echo "  Prometheus : http://localhost:${var.prometheus_port}"
      echo "  Grafana    : http://localhost:${var.grafana_port}  (admin/admin)"
      echo "  Blackbox   : http://localhost:${var.blackbox_port}"
    EOT
  }

  # Destroy-time provisioners cannot reference locals — use literal names
  provisioner "local-exec" {
    when        = destroy
    interpreter = ["bash", "-c"]
    command     = <<-EOT
      docker stop bubble-prometheus bubble-grafana bubble-blackbox bubble-cadvisor 2>/dev/null || true
      docker rm   bubble-prometheus bubble-grafana bubble-blackbox bubble-cadvisor 2>/dev/null || true
    EOT
  }
}
