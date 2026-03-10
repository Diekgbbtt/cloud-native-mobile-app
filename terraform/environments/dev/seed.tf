resource "null_resource" "seed_database" {  

  triggers = {
    force_run = timestamp()
  }

  provisioner "local-exec" {
    command = "docker cp seed/. localstack:/seed && docker exec localstack bash /seed/seed.sh"
  }

  depends_on = [
    module.dynamodb
  ]
}