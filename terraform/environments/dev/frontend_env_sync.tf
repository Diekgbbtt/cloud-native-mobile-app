resource "null_resource" "sync_frontend_env" {
  # Re-run sync only when frontend-relevant runtime values change.
  triggers = {
    cognito_client_id    = module.cognito.cognito_client_id
    cognito_user_pool_id = module.cognito.cognito_user_pool_id
    cognito_domain       = module.cognito.cognito_domain
    api_gateway_url      = module.apigateway.api_gateway_url
  }

  provisioner "local-exec" {
    command = "${path.root}/../../../scripts/sync-frontend-env.sh"
  }

  depends_on = [
    module.cognito,
    module.apigateway
  ]
}
