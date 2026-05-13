# terraform/modules/monitoring

Provisions the local observability stack as Docker containers managed by a `null_resource` provisioner. Containers are placed on the `bubble-monitoring` Docker network and are restarted whenever Prometheus/Grafana config files or the microservice image build ID changes.

## Containers started

| Container | Image | Purpose |
|---|---|---|
| `bubble-prometheus` | `prom/prometheus:latest` | Metrics collection |
| `bubble-grafana` | `grafana/grafana:latest` | Dashboards |
| `bubble-blackbox` | `prom/blackbox-exporter:latest` | Endpoint probing |
| `bubble-cadvisor` | `gcr.io/cadvisor/cadvisor:latest` | Container metrics (Linux only) |

cAdvisor is skipped automatically on macOS and Windows (Docker Desktop blocks the required kernel mounts).

## Variables

| Name | Type | Default | Description |
|---|---|---|---|
| `repo_root` | string | — | Absolute path to the repository root |
| `image_build_id` | string | — | Triggers monitoring restart when microservice images are rebuilt |
| `prometheus_port` | number | `9090` | Host port for Prometheus UI |
| `grafana_port` | number | `3000` | Host port for Grafana UI |
| `blackbox_port` | number | `9115` | Host port for the blackbox exporter |
| `cadvisor_port` | number | `8080` | Host port for cAdvisor |
| `bind_address` | string | `"127.0.0.1"` | Host IP to bind Prometheus and Grafana ports. `127.0.0.1` = local only, `0.0.0.0` = all interfaces. |
| `grafana_anonymous_access` | string | `"true"` | Whether to enable Grafana anonymous read access. Set to `"false"` when publicly exposed. |

## Outputs

| Name | Description |
|---|---|
| `prometheus_url` | Prometheus UI URL |
| `grafana_url` | Grafana UI URL |
| `blackbox_url` | Blackbox exporter URL |
| `cadvisor_url` | cAdvisor UI URL |

## Operational Notes

- `bind_address` controls which network interface Prometheus and Grafana are bound to. The default `127.0.0.1` restricts access to the local machine only. Set to `0.0.0.0` only in controlled environments where external access is intentional.
- `grafana_anonymous_access` maps directly to the `GF_AUTH_ANONYMOUS_ENABLED` Grafana environment variable. The default `"true"` preserves the existing dev behaviour (no login required). Set to `"false"` before exposing Grafana on a public interface.
- Blackbox and cAdvisor ports are not bound to `bind_address` — they are not user-facing dashboards and retain their original port binding behaviour.
- The destroy-time provisioner stops and removes all four containers by literal name (locals cannot be referenced in destroy provisioners).
