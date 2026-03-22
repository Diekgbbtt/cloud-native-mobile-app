resource "null_resource" "sync_frontend_env" {
  triggers = {
    cognito_client_id    = module.cognito.cognito_client_id
    cognito_user_pool_id = module.cognito.cognito_user_pool_id
    cognito_domain       = module.cognito.cognito_domain
    api_gateway_url      = module.apigateway.api_gateway_url
  }

  provisioner "local-exec" {
    interpreter = ["bash", "-c"]
    command     = "${path.root}/../../../scripts/sync-frontend-env.sh"
  }

  depends_on = [
    null_resource.serialization_barrier,
    null_resource.build_microservice_images,
    null_resource.seed_database,
    null_resource.seed_cognito_test_user,
    module.cognito,
    module.apigateway
  ]
}