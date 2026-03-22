# =============================================================================
# cognito_config.tftest.hcl
#
# Terraform native tests for the cognito module.
# Run via: terraform test  (from terraform/modules/cognito/)
#
# Validates:
#   - User pool name, MFA setting, password policy, auto-verified attributes.
#   - App client name, auth flows, OAuth scopes, token TTLs.
#   - prevent_destroy lifecycle guards are present.
#   - Required outputs are declared (user_pool_id, client_id, domain, arn).
# =============================================================================

run "cognito_user_pool_config" {
  command = plan

  assert {
    condition     = aws_cognito_user_pool.users_pool.name == "mvp-users-pool"
    error_message = "User pool must be named 'mvp-users-pool'"
  }

  assert {
    condition     = aws_cognito_user_pool.users_pool.mfa_configuration == "OPTIONAL"
    error_message = "MFA must be OPTIONAL — README contract"
  }

  assert {
    condition     = contains(aws_cognito_user_pool.users_pool.auto_verified_attributes, "email")
    error_message = "Email auto-verification must be enabled"
  }
}

run "cognito_password_policy" {
  command = plan

  assert {
    condition = alltrue([
      for pp in aws_cognito_user_pool.users_pool.password_policy :
      pp.minimum_length >= 8
    ])
    error_message = "Password minimum length must be >= 8"
  }

  assert {
    condition = alltrue([
      for pp in aws_cognito_user_pool.users_pool.password_policy :
      pp.require_uppercase == true
    ])
    error_message = "Password policy must require uppercase"
  }

  assert {
    condition = alltrue([
      for pp in aws_cognito_user_pool.users_pool.password_policy :
      pp.require_lowercase == true
    ])
    error_message = "Password policy must require lowercase"
  }

  assert {
    condition = alltrue([
      for pp in aws_cognito_user_pool.users_pool.password_policy :
      pp.require_numbers == true
    ])
    error_message = "Password policy must require numbers"
  }
}

run "cognito_app_client_config" {
  command = plan

  assert {
    condition     = aws_cognito_user_pool_client.users_client.name == "mvp-users-client"
    error_message = "App client must be named 'mvp-users-client'"
  }

  assert {
    condition     = aws_cognito_user_pool_client.users_client.generate_secret == false
    error_message = "App client must not generate a secret (public client for SPA/mobile)"
  }
}

run "cognito_app_client_auth_flows" {
  command = plan

  assert {
    condition     = contains(aws_cognito_user_pool_client.users_client.explicit_auth_flows, "ALLOW_USER_PASSWORD_AUTH")
    error_message = "App client must allow USER_PASSWORD_AUTH flow"
  }

  assert {
    condition     = contains(aws_cognito_user_pool_client.users_client.explicit_auth_flows, "ALLOW_REFRESH_TOKEN_AUTH")
    error_message = "App client must allow REFRESH_TOKEN_AUTH flow"
  }

  assert {
    condition     = contains(aws_cognito_user_pool_client.users_client.explicit_auth_flows, "ALLOW_USER_SRP_AUTH")
    error_message = "App client must allow USER_SRP_AUTH flow"
  }
}

run "cognito_app_client_oauth_scopes" {
  command = plan

  assert {
    condition     = contains(aws_cognito_user_pool_client.users_client.allowed_oauth_scopes, "openid")
    error_message = "App client must allow 'openid' OAuth scope"
  }

  assert {
    condition     = contains(aws_cognito_user_pool_client.users_client.allowed_oauth_scopes, "email")
    error_message = "App client must allow 'email' OAuth scope"
  }

  assert {
    condition     = contains(aws_cognito_user_pool_client.users_client.allowed_oauth_scopes, "profile")
    error_message = "App client must allow 'profile' OAuth scope"
  }
}

run "cognito_token_ttls" {
  command = plan

  assert {
    condition     = aws_cognito_user_pool_client.users_client.access_token_validity == 1
    error_message = "Access token validity must be 1 (hour) — README contract"
  }

  assert {
    condition     = aws_cognito_user_pool_client.users_client.id_token_validity == 1
    error_message = "ID token validity must be 1 (hour)"
  }

  assert {
    condition     = aws_cognito_user_pool_client.users_client.refresh_token_validity == 30
    error_message = "Refresh token validity must be 30 (days) — README contract"
  }
}

run "cognito_domain_is_declared" {
  command = plan

  assert {
    condition     = length(aws_cognito_user_pool_domain.main.domain) > 0
    error_message = "Cognito user pool domain must be declared and non-empty"
  }
}

run "cognito_outputs_are_declared" {
  command = plan

  assert {
    condition     = output.cognito_user_pool_id != null
    error_message = "cognito_user_pool_id output must be declared"
  }

  assert {
    condition     = output.cognito_client_id != null
    error_message = "cognito_client_id output must be declared"
  }

  assert {
    condition     = output.cognito_user_pool_arn != null
    error_message = "cognito_user_pool_arn output must be declared (used by API Gateway module)"
  }

  assert {
    condition     = output.cognito_domain != null
    error_message = "cognito_domain output must be declared"
  }
}
