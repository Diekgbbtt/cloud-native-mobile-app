# =====================================================
# GOOGLE AUTH LAMBDA MODULE
#
# Deploys the Google OAuth token-exchange Lambda and
# wires it to an existing API Gateway REST API via
# POST /auth/google (public — no Cognito authorizer).
#
# Designed to be environment-agnostic: all
# environment-specific values are passed as variables.
# =====================================================

# ---------------------------------------------------------------------------
# Zip archive built from the lambda source directory at plan time.
# path.module points at this module directory, so handler.py is always
# found at the relative path lambda/google_auth/handler.py regardless of
# which environment calls the module.
# ---------------------------------------------------------------------------
data "archive_file" "google_auth_zip" {
  type        = "zip"
  source_dir  = "${path.module}/lambda/google_auth"
  output_path = "${path.module}/lambda/google_auth.zip"

  # Exclude Python cache artefacts — they differ by interpreter version and
  # would produce spurious triggers without affecting runtime behaviour.
  excludes = ["__pycache__", "*.pyc"]
}

# ---------------------------------------------------------------------------
# IAM role assumed by the Lambda execution environment.
# ---------------------------------------------------------------------------
resource "aws_iam_role" "lambda_google_auth_role" {
  name = "lambda-google-auth-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { Service = "lambda.amazonaws.com" }
        Action    = "sts:AssumeRole"
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "lambda_google_auth_basic" {
  role       = aws_iam_role.lambda_google_auth_role.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "lambda_google_auth_inline" {
  name = "google-auth-cognito-dynamo"
  role = aws_iam_role.lambda_google_auth_role.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "CognitoAdminAccess"
        Effect = "Allow"
        Action = [
          "cognito-idp:AdminCreateUser",
          "cognito-idp:AdminSetUserPassword",
          "cognito-idp:AdminInitiateAuth",
          "cognito-idp:AdminGetUser"
        ]
        Resource = var.cognito_user_pool_arn
      },
      {
        Sid    = "DynamoDBUserTable"
        Effect = "Allow"
        Action = [
          "dynamodb:PutItem",
          "dynamodb:GetItem"
        ]
        Resource = "arn:aws:dynamodb:*:*:table/${var.users_table}"
      }
    ]
  })
}

# ---------------------------------------------------------------------------
# Lambda function — python3.11, AWS_PROXY handler
# ---------------------------------------------------------------------------
resource "aws_lambda_function" "google_auth" {
  function_name = "google_auth"
  role          = aws_iam_role.lambda_google_auth_role.arn
  runtime       = "python3.11"
  handler       = "handler.lambda_handler"

  filename         = data.archive_file.google_auth_zip.output_path
  source_code_hash = data.archive_file.google_auth_zip.output_base64sha256

  environment {
    variables = {
      COGNITO_USER_POOL_ID = var.cognito_user_pool_id
      COGNITO_CLIENT_ID    = var.cognito_client_id
      GOOGLE_CLIENT_ID     = var.google_client_id
      USERS_TABLE          = var.users_table
      DYNAMODB_ENDPOINT    = var.dynamodb_endpoint
      COGNITO_ENDPOINT     = var.cognito_endpoint
      AWS_REGION           = var.aws_region
    }
  }
}

# ---------------------------------------------------------------------------
# API Gateway resources for POST /auth/google (public — no Cognito auth).
# Resources are added directly to the REST API managed by the apigateway
# module. A separate deployment/stage is created here so the module's
# own deployment is not touched.
# ---------------------------------------------------------------------------
resource "aws_api_gateway_resource" "auth_root" {
  rest_api_id = var.rest_api_id
  parent_id   = var.root_resource_id
  path_part   = "auth"
}

resource "aws_api_gateway_resource" "auth_google" {
  rest_api_id = var.rest_api_id
  parent_id   = aws_api_gateway_resource.auth_root.id
  path_part   = "google"
}

resource "aws_api_gateway_method" "auth_google_post" {
  rest_api_id   = var.rest_api_id
  resource_id   = aws_api_gateway_resource.auth_google.id
  http_method   = "POST"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "auth_google_lambda" {
  depends_on = [aws_api_gateway_method.auth_google_post]

  rest_api_id             = var.rest_api_id
  resource_id             = aws_api_gateway_resource.auth_google.id
  http_method             = "POST"
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.google_auth.invoke_arn
}

# Allow API Gateway to invoke the Lambda function.
resource "aws_lambda_permission" "apigw_invoke_google_auth" {
  statement_id  = "AllowAPIGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.google_auth.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "arn:aws:execute-api:${var.aws_region}:000000000000:${var.rest_api_id}/*/*"
}

# ---------------------------------------------------------------------------
# Separate deployment for the Lambda route.
# This redeployment is triggered by changes to the /auth/google integration,
# leaving the apigateway module's own deployment untouched.
# ---------------------------------------------------------------------------
resource "aws_api_gateway_deployment" "google_auth_deploy" {
  depends_on = [
    aws_api_gateway_integration.auth_google_lambda
  ]

  rest_api_id = var.rest_api_id

  triggers = {
    redeployment = sha1(jsonencode({
      resource_id    = aws_api_gateway_resource.auth_google.id
      integration_id = aws_api_gateway_integration.auth_google_lambda.uri
    }))
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_api_gateway_stage" "google_auth_stage" {
  rest_api_id   = var.rest_api_id
  deployment_id = aws_api_gateway_deployment.google_auth_deploy.id
  stage_name    = var.stage_name
}

