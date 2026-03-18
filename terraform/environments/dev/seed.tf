resource "null_resource" "seed_database" {  

  triggers = {
    force_run = timestamp()
  }

  provisioner "local-exec" {
    command = "docker cp seed/. localstack-main:/seed && docker exec localstack-main bash /seed/seed.sh"
  }

  depends_on = [
    module.dynamodb
  ]
}