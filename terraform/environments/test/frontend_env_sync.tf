resource "null_resource" "sync_frontend_env" {
  triggers = {
    cognito_client_id    = module.cognito.cognito_client_id
    cognito_user_pool_id = module.cognito.cognito_user_pool_id
    cognito_domain       = module.cognito.cognito_domain
    api_gateway_url      = module.apigateway.api_gateway_url
    ws_api_id            = module.websocket_api.ws_api_id
    server_host          = var.server_host
    always_run           = timestamp()
  }

  provisioner "local-exec" {
    interpreter = ["bash", "-c"]
    environment = {
      TF_COGNITO_CLIENT_ID    = module.cognito.cognito_client_id
      TF_COGNITO_USER_POOL_ID = module.cognito.cognito_user_pool_id
      TF_COGNITO_DOMAIN       = module.cognito.cognito_domain
      TF_API_GATEWAY_URL      = module.apigateway.api_gateway_url
      TF_API_GATEWAY_ID       = module.apigateway.rest_api_id
      TF_WS_API_ID               = module.websocket_api.ws_api_id
      FRONTEND_HOST              = var.server_host
      LOCALSTACK_PUBLIC_ENDPOINT = "http://${var.server_host}:4566"
      WS_PUBLIC_URL              = "ws://${var.server_host}:4510/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
    }
    command = "${path.root}/../../../scripts/sync-frontend-env.sh"
  }

  depends_on = [
    null_resource.serialization_barrier,
    null_resource.build_microservice_images,
    null_resource.seed_database,
    null_resource.seed_cognito_test_user,
    null_resource.api_gateway_redeploy_trigger,
    module.cognito,
    module.apigateway,
    module.websocket_api
  ]
}
