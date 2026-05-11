resource "null_resource" "run" {
  triggers = {
    service_name   = var.service_name
    image_build_id = var.image_build_id
    env_hash       = md5(jsonencode(var.environment))
    port           = tostring(var.port)
  }

  provisioner "local-exec" {
    interpreter = ["bash", "-c"]
    command     = <<-EOT
      docker stop ${var.service_name} 2>/dev/null || true
      docker rm   ${var.service_name} 2>/dev/null || true
      docker run -d \
        --name ${var.service_name} \
        --add-host host.docker.internal:host-gateway \
        -p ${var.port}:${var.port} \
        ${join(" ", [for k, v in var.environment : "-e '${k}=${v}'"])} \
        ${var.image}
    EOT
  }

  provisioner "local-exec" {
    when        = destroy
    interpreter = ["bash", "-c"]
    command     = "docker stop ${self.triggers.service_name} 2>/dev/null || true; docker rm ${self.triggers.service_name} 2>/dev/null || true"
  }
}
