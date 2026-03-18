# =====================================================
# COGNITO USER POOL & CLIENT CONFIGURATION
# =====================================================

resource "aws_cognito_user_pool" "users_pool" {
  name = "mvp-users-pool"

  # Keep user pool ID stable across applies unless explicitly tainted/replaced.
  lifecycle {
    prevent_destroy = true
  }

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

  # Keep app client ID stable across applies unless explicitly tainted/replaced.
  lifecycle {
    prevent_destroy = true
  }
  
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
  supported_identity_providers = ["COGNITO", "Google"]
  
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
    client_id     = "***REDACTED***"        # Replace with actual Google client ID
    client_secret = "***REDACTED***"    # Replace with actual Google client secret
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

# =====================================================
# COGNITO USER POOL DOMAIN (for OAuth hosted UI)
# =====================================================

resource "aws_cognito_user_pool_domain" "main" {
  domain       = "simpleauth-asesocialmedia-users-000000000000"
  user_pool_id = aws_cognito_user_pool.users_pool.id

  # Keep hosted domain stable to avoid auth callback drift.
  lifecycle {
    prevent_destroy = true
  }
}


