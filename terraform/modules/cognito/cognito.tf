# =====================================================
# COGNITO USER POOL & CLIENT CONFIGURATION
# =====================================================

resource "aws_cognito_user_pool" "users_pool" {
  name = "mvp-users-pool"

  password_policy {
    minimum_length    = 8
    require_uppercase = true
    require_lowercase = true
    require_numbers   = true
    require_symbols   = false
  }

  auto_verified_attributes = ["email"]

  # Enable email verification
  email_configuration {
    email_sending_account = "COGNITO_DEFAULT"
  }

  # Enable MFA (optional but recommended)
  mfa_configuration = "OPTIONAL"

  # Custom attributes
  schema {
    attribute_data_type = "String"
    name                = "email"
    required            = true
    mutable             = true
  }

  schema {
    attribute_data_type = "String"
    name                = "name"
    required            = false
    mutable             = true
  }

  schema {
    attribute_data_type = "String"
    name                = "picture"
    required            = false
    mutable             = true
  }
}

# =====================================================
# COGNITO USER POOL CLIENT
# =====================================================

resource "aws_cognito_user_pool_client" "users_client" {
  name                                 = "mvp-users-client"
  user_pool_id                         = aws_cognito_user_pool.users_pool.id
  generate_secret                      = false
  
  # Authentication flows
  explicit_auth_flows = [
    "ALLOW_USER_PASSWORD_AUTH",
    "ALLOW_REFRESH_TOKEN_AUTH",
    "ALLOW_USER_SRP_AUTH"
  ]

  # OAuth configuration
  allowed_oauth_flows          = ["code", "implicit"]
  allowed_oauth_scopes         = ["openid", "email", "profile"]
  allowed_oauth_flows_user_pool_client = true
  
  # Callback URLs for OAuth flow
  callback_urls = [
    "http://localhost:3000/callback",
    "http://localhost:8000/callback",
    "http://localhost:3000/auth/callback",
    "exp://localhost:19000/--/callback"  # For Expo
  ]

  # Logout URLs
  logout_urls = [
    "http://localhost:3000/logout",
    "http://localhost:8000/logout"
  ]

  # Token validity
  access_token_validity  = 1
  id_token_validity      = 1
  refresh_token_validity = 30
  token_validity_units {
    access_token  = "hours"
    id_token      = "hours"
    refresh_token = "days"
  }

  # Prevent user existence errors (security best practice)
  prevent_user_existence_errors = "ENABLED"
}

# =====================================================
# COGNITO IDENTITY PROVIDERS (OAuth)
# =====================================================

# Google OAuth Provider
resource "aws_cognito_identity_provider" "google" {
  user_pool_id  = aws_cognito_user_pool.users_pool.id
  provider_name = "Google"
  provider_type = "Google"

  provider_details = {
    client_id     = "YOUR_GOOGLE_CLIENT_ID"        # Replace with actual Google client ID
    client_secret = "YOUR_GOOGLE_CLIENT_SECRET"    # Replace with actual Google client secret
    authorize_scopes = "openid email profile"
  }

  attribute_mapping = {
    email          = "email"
    name           = "name"
    picture        = "picture"
    given_name     = "given_name"
    family_name    = "family_name"
    email_verified = "email_verified"
  }
}

# Apple OAuth Provider
resource "aws_cognito_identity_provider" "apple" {
  user_pool_id  = aws_cognito_user_pool.users_pool.id
  provider_name = "SignInWithApple"
  provider_type = "SignInWithApple"

  provider_details = {
    client_id     = "YOUR_APPLE_CLIENT_ID"        # Replace with actual Apple client ID
    team_id       = "YOUR_APPLE_TEAM_ID"          # Replace with Apple team ID
    key_id        = "YOUR_APPLE_KEY_ID"           # Replace with Apple key ID
    private_key   = "YOUR_APPLE_PRIVATE_KEY"      # Replace with Apple private key
    authorize_scopes = "openid email name"
  }

  attribute_mapping = {
    email      = "email"
    name       = "name"
    given_name = "given_name"
    family_name = "family_name"
  }
}

# =====================================================
# COGNITO USER POOL DOMAIN (for OAuth hosted UI)
# =====================================================

resource "aws_cognito_user_pool_domain" "main" {
  domain       = "mvp-users-000000000000"
  user_pool_id = aws_cognito_user_pool.users_pool.id
}

# =====================================================
# API GATEWAY COGNITO AUTHORIZER
# =====================================================

resource "aws_api_gateway_authorizer" "cognito_authorizer" {
  name            = "cognito-authorizer"
  type            = "COGNITO_USER_POOLS"
  rest_api_id     = var.api_gateway_rest_api_id
  provider_arns   = [aws_cognito_user_pool.users_pool.arn]
  identity_source = "method.request.header.Authorization"
}


