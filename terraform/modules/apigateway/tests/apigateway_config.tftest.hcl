# =============================================================================
# apigateway_config.tftest.hcl
#
# Terraform native tests for the apigateway module.
# Run via: terraform test  (from terraform/modules/apigateway/)
#
# Validates:
#   - REST API is named mvp-api.
#   - Stage name defaults to 'api'.
#   - Cognito authorizer is of type COGNITO_USER_POOLS and reads the Authorization header.
#   - Public routes (user/register/POST, user/media_profile_upload_url/POST) have auth NONE.
#   - All other routes have COGNITO_USER_POOLS authorization.
#   - Integrations are HTTP_PROXY type.
#   - All required outputs are declared.
# =============================================================================

variables {
  cognito_user_pool_arn = "arn:aws:cognito-idp:eu-west-3:000000000000:userpool/eu-west-3_test"
  service_integration_base_urls = {
    user       = "http://host.docker.internal:3001"
    feed       = "http://host.docker.internal:3002"
    newsletter = "http://host.docker.internal:3003"
    event      = "http://host.docker.internal:3004"
    chat       = "http://host.docker.internal:3005"
  }
}

run "rest_api_name_is_mvp_api" {
  command = plan

  assert {
    condition     = aws_api_gateway_rest_api.main_api.name == "mvp-api"
    error_message = "REST API must be named 'mvp-api'"
  }
}

run "stage_name_defaults_to_api" {
  command = plan

  assert {
    condition     = aws_api_gateway_stage.default.stage_name == "api"
    error_message = "API Gateway stage_name must default to 'api'"
  }
}

run "cognito_authorizer_type_and_identity_source" {
  command = plan

  assert {
    condition     = aws_api_gateway_authorizer.cognito_authorizer.type == "COGNITO_USER_POOLS"
    error_message = "Authorizer type must be COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_authorizer.cognito_authorizer.identity_source == "method.request.header.Authorization"
    error_message = "Authorizer identity_source must be 'method.request.header.Authorization'"
  }

  assert {
    condition     = aws_api_gateway_authorizer.cognito_authorizer.name == "cognito-authorizer"
    error_message = "Authorizer must be named 'cognito-authorizer'"
  }
}

run "public_route_user_register_has_no_auth" {
  command = plan

  assert {
    condition     = aws_api_gateway_method.endpoint_method["user/register/POST"].authorization == "NONE"
    error_message = "user/register/POST must have authorization = NONE (public route)"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["user/register/POST"].authorizer_id == null
    error_message = "user/register/POST must not have an authorizer_id attached"
  }
}

run "public_route_media_profile_upload_url_has_no_auth" {
  command = plan

  assert {
    condition     = aws_api_gateway_method.endpoint_method["user/media_profile_upload_url/POST"].authorization == "NONE"
    error_message = "user/media_profile_upload_url/POST must have authorization = NONE (public route)"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["user/media_profile_upload_url/POST"].authorizer_id == null
    error_message = "user/media_profile_upload_url/POST must not have an authorizer_id attached"
  }
}

run "protected_routes_have_cognito_authorization" {
  command = plan

  # Representative sample of protected routes
  assert {
    condition     = aws_api_gateway_method.endpoint_method["user/profile/GET"].authorization == "COGNITO_USER_POOLS"
    error_message = "user/profile/GET must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["user/search/GET"].authorization == "COGNITO_USER_POOLS"
    error_message = "user/search/GET must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["user/social/POST"].authorization == "COGNITO_USER_POOLS"
    error_message = "user/social/POST must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["feed/main/GET"].authorization == "COGNITO_USER_POOLS"
    error_message = "feed/main/GET must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["feed/search/GET"].authorization == "COGNITO_USER_POOLS"
    error_message = "feed/search/GET must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["feed/like/POST"].authorization == "COGNITO_USER_POOLS"
    error_message = "feed/like/POST must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["feed/comment/POST"].authorization == "COGNITO_USER_POOLS"
    error_message = "feed/comment/POST must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["newsletter/daily/GET"].authorization == "COGNITO_USER_POOLS"
    error_message = "newsletter/daily/GET must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["newsletter/select_friends/POST"].authorization == "COGNITO_USER_POOLS"
    error_message = "newsletter/select_friends/POST must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["newsletter/settings/GET"].authorization == "COGNITO_USER_POOLS"
    error_message = "newsletter/settings/GET must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["event/create/POST"].authorization == "COGNITO_USER_POOLS"
    error_message = "event/create/POST must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["event/detail/GET"].authorization == "COGNITO_USER_POOLS"
    error_message = "event/detail/GET must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["chat/send/POST"].authorization == "COGNITO_USER_POOLS"
    error_message = "chat/send/POST must be protected by COGNITO_USER_POOLS"
  }

  assert {
    condition     = aws_api_gateway_method.endpoint_method["chat/history/GET"].authorization == "COGNITO_USER_POOLS"
    error_message = "chat/history/GET must be protected by COGNITO_USER_POOLS"
  }
}

run "all_integrations_are_http_proxy" {
  command = plan

  assert {
    condition = alltrue([
      for key, integration in aws_api_gateway_integration.endpoint_integration :
      integration.type == "HTTP_PROXY"
    ])
    error_message = "All API Gateway integrations must use HTTP_PROXY type"
  }
}

run "integration_uris_point_to_correct_service_hosts" {
  command = plan

  # User service integrations must target host.docker.internal:3001
  assert {
    condition = alltrue([
      for key, integration in aws_api_gateway_integration.endpoint_integration :
      can(regex("host.docker.internal:3001", integration.uri))
      if startswith(key, "user/")
    ])
    error_message = "User service integrations must target host.docker.internal:3001"
  }

  # Feed service integrations must target host.docker.internal:3002
  assert {
    condition = alltrue([
      for key, integration in aws_api_gateway_integration.endpoint_integration :
      can(regex("host.docker.internal:3002", integration.uri))
      if startswith(key, "feed/")
    ])
    error_message = "Feed service integrations must target host.docker.internal:3002"
  }

  # Newsletter service integrations must target host.docker.internal:3003
  assert {
    condition = alltrue([
      for key, integration in aws_api_gateway_integration.endpoint_integration :
      can(regex("host.docker.internal:3003", integration.uri))
      if startswith(key, "newsletter/")
    ])
    error_message = "Newsletter service integrations must target host.docker.internal:3003"
  }

  # Event service integrations must target host.docker.internal:3004
  assert {
    condition = alltrue([
      for key, integration in aws_api_gateway_integration.endpoint_integration :
      can(regex("host.docker.internal:3004", integration.uri))
      if startswith(key, "event/")
    ])
    error_message = "Event service integrations must target host.docker.internal:3004"
  }

  # Chat service integrations must target host.docker.internal:3005
  assert {
    condition = alltrue([
      for key, integration in aws_api_gateway_integration.endpoint_integration :
      can(regex("host.docker.internal:3005", integration.uri))
      if startswith(key, "chat/")
    ])
    error_message = "Chat service integrations must target host.docker.internal:3005"
  }
}

run "integration_http_methods_match_api_methods" {
  command = plan

  # For HTTP_PROXY, integration_http_method must equal the API Gateway method
  assert {
    condition = alltrue([
      for key, integration in aws_api_gateway_integration.endpoint_integration :
      integration.http_method == integration.integration_http_method
    ])
    error_message = "All HTTP_PROXY integrations must have matching http_method and integration_http_method"
  }
}

run "outputs_are_declared" {
  command = plan

  assert {
    condition     = output.rest_api_id != null
    error_message = "rest_api_id output must be declared"
  }

  assert {
    condition     = output.api_gateway_url != null
    error_message = "api_gateway_url output must be declared"
  }

  assert {
    condition     = output.cognito_authorizer_id != null
    error_message = "cognito_authorizer_id output must be declared"
  }

  assert {
    condition     = output.dev_stage_name == "api"
    error_message = "dev_stage_name output must be 'api'"
  }

  assert {
    condition     = output.localstack_base_url == "http://localhost:4566"
    error_message = "localstack_base_url output must be 'http://localhost:4566'"
  }

  assert {
    condition     = output.api_gateway_localhost_url == "http://localhost:4566/rest"
    error_message = "api_gateway_localhost_url output must be 'http://localhost:4566/rest'"
  }
}
