resource "null_resource" "seed_database" {
  triggers = {
    # TEMPORARILY DISABLED: timestamp() replaced with static value so seeding
    # does not re-run on every apply.
    run_once = "true"
  }

  provisioner "local-exec" {
    interpreter = ["bash", "-c"]
    working_dir = path.module
    command     = <<-EOT
      set -euo pipefail
      COPYFILE_DISABLE=1 tar -C seed -cf - . | docker exec -i localstack-main sh -lc 'mkdir -p /seed && tar -xf - -C /seed'
      docker exec localstack-main python3 -c "import pathlib; [p.write_bytes(p.read_bytes().replace(b'\\r', b'')) for p in pathlib.Path('/seed').rglob('*') if p.is_file()]"
      docker exec localstack-main bash -lc 'bash /seed/seed.sh'
    EOT
  }

  depends_on = [
    null_resource.serialization_barrier,
    null_resource.build_microservice_images,
    module.dynamodb,
    module.media_storage
  ]
}

resource "null_resource" "seed_cognito_test_user" {
  triggers = {
    # TEMPORARILY DISABLED: timestamp() replaced with static value so Cognito
    # user seeding does not re-run on every apply.
    run_once = "true"
  }

  provisioner "local-exec" {
    interpreter = ["bash", "-c"]
    command     = "MSYS_NO_PATHCONV=1 docker exec -e POOL_ID=${module.cognito.cognito_user_pool_id} localstack-main bash /seed/seed_cognito.sh"
  }

  depends_on = [
    module.cognito,
    module.dynamodb,
    null_resource.seed_database
  ]
}
