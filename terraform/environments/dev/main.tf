terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.0"
    }
  }
}

provider "aws" {
  region                      = "eu-west-3"
  access_key                  = "NO_CREDENTIALS_REQUIRED"
  secret_key                  = "NO_CREDENTIALS_REQUIRED"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  s3_use_path_style           = true

  endpoints {
    dynamodb                = "http://localhost:4566"
    apigateway              = "http://localhost:4566"
    apigatewayv2            = "http://localhost:4566"
    cognitoidentity         = "http://localhost:4566"
    cognitoidentityprovider = "http://localhost:4566"
    ecs                     = "http://localhost:4566"
    ec2                     = "http://localhost:4566"
    s3                      = "http://localhost:4566"
    lambda                  = "http://localhost:4566"
    iam                     = "http://localhost:4566"
    sts                     = "http://localhost:4566"
    sqs                     = "http://localhost:4566"
    eventbridge             = "http://localhost:4566"
    cloudwatch              = "http://localhost:4566"
    wafv2                   = "http://localhost:4566"
    verifiedpermissions     = "http://localhost:4566"
  }
}

# Prevent parallel provisioners from stepping on the state file
resource "null_resource" "serialization_barrier" {}


# =====================================================
# MODULE ORCHESTRATION
# =====================================================
variable "repo_root" {
  default = ""
}
locals {
  # Simple dev defaults to keep all service wiring consistent in one place.
  microservice_network = {
    vpc_cidr      = "10.20.0.0/16"
    subnet_a_cidr = "10.20.1.0/24"
    subnet_b_cidr = "10.20.2.0/24"
  }

  microservices = {
    user = {
      service_name = "user"
      image        = "user:dev"
      port         = 3001
    }
    feed = {
      service_name = "feed"
      image        = "feed:dev"
      port         = 3002
    }
    newsletter = {
      service_name = "newsletter"
      image        = "newsletter:dev"
      port         = 3003
    }
    event = {
      service_name = "event"
      image        = "event:dev"
      port         = 3004
    }
    chat = {
      service_name = "chat"
      image        = "chat:dev"
      port         = 3005
    }
    dailypost = {
      service_name = "dailypost"
      image        = "dailypost:dev"
      port         = 3006
    }
    social = {
      service_name = "social"
      image        = "social:dev"
      port         = 3007
    }
    location = {
      service_name = "location"
      image        = "location:dev"
      port         = 3008
    }
  }
  repo_root        = var.repo_root != "" ? var.repo_root : "${path.root}/../../.."
  cognito_jwks_url = "http://host.docker.internal:4566/${module.cognito.cognito_user_pool_id}/.well-known/jwks.json"

}

# Detects whether the microservice Docker images are present on the host daemon.
# Returns a combined fingerprint that changes whenever any image is absent,
# which forces null_resource.build_microservice_images to re-run.
data "external" "microservice_image_presence" {
  program = ["bash", "-c", <<-EOT
    set -e
    images="user:dev feed:dev newsletter:dev event:dev chat:dev dailypost:dev social:dev location:dev"
    fingerprint=""
    for img in $images; do
      id=$(docker images -q "$img" 2>/dev/null)
      if [ -z "$id" ]; then id="MISSING"; fi
      fingerprint="$${fingerprint}$${img}=$${id};"
    done
    echo "{\"fingerprint\": \"$fingerprint\"}"
  EOT
  ]
}

resource "null_resource" "build_microservice_images" {
  depends_on = [null_resource.serialization_barrier]

  triggers = {
    # Re-run when source files change.
    user_hash = sha1(join("", [
      filemd5("${path.root}/../../../microservices/user/main.py"),
      filemd5("${path.root}/../../../microservices/user/dynamo.py"),
      filemd5("${path.root}/../../../microservices/user/Dockerfile"),
      filemd5("${path.root}/../../../microservices/user/requirements.txt")
    ]))
    feed_hash = sha1(join("", [
      filemd5("${path.root}/../../../microservices/feed/main.py"),
      filemd5("${path.root}/../../../microservices/feed/dynamo.py"),
      filemd5("${path.root}/../../../microservices/feed/Dockerfile"),
      filemd5("${path.root}/../../../microservices/feed/requirements.txt")
    ]))
    newsletter_hash = sha1(join("", [
      filemd5("${path.root}/../../../microservices/newsletter/main.py"),
      filemd5("${path.root}/../../../microservices/newsletter/dynamo.py"),
      filemd5("${path.root}/../../../microservices/newsletter/Dockerfile"),
      filemd5("${path.root}/../../../microservices/newsletter/requirements.txt")
    ]))
    event_hash = sha1(join("", [
      filemd5("${path.root}/../../../microservices/event/main.py"),
      filemd5("${path.root}/../../../microservices/event/dynamo.py"),
      filemd5("${path.root}/../../../microservices/event/Dockerfile"),
      filemd5("${path.root}/../../../microservices/event/requirements.txt")
    ]))
    chat_hash = sha1(join("", [
      filemd5("${path.root}/../../../microservices/chat/main.py"),
      filemd5("${path.root}/../../../microservices/chat/dynamo.py"),
      filemd5("${path.root}/../../../microservices/chat/Dockerfile"),
      filemd5("${path.root}/../../../microservices/chat/requirements.txt")
    ]))
    dailypost_hash = sha1(join("", [
      filemd5("${path.root}/../../../microservices/dailypost/main.py"),
      filemd5("${path.root}/../../../microservices/dailypost/dynamo.py"),
      filemd5("${path.root}/../../../microservices/dailypost/Dockerfile"),
      filemd5("${path.root}/../../../microservices/dailypost/requirements.txt")
    ]))
    social_hash = sha1(join("", [
      filemd5("${path.root}/../../../microservices/social/main.py"),
      filemd5("${path.root}/../../../microservices/social/dynamo.py"),
      filemd5("${path.root}/../../../microservices/social/Dockerfile"),
      filemd5("${path.root}/../../../microservices/social/requirements.txt")
    ]))
    location_hash = sha1(join("", [
      filemd5("${path.root}/../../../microservices/location/main.py"),
      filemd5("${path.root}/../../../microservices/location/geoapify_client.py"),
      filemd5("${path.root}/../../../microservices/location/Dockerfile"),
      filemd5("${path.root}/../../../microservices/location/requirements.txt")
    ]))
    # Re-run when shared code changes (affects all images)
    shared_hash = filemd5("${path.root}/../../../microservices/_shared/metrics.py")
    # Re-run when any image is absent from the host Docker daemon (e.g. after docker system prune).
    image_presence = data.external.microservice_image_presence.result.fingerprint
  }

  provisioner "local-exec" {
    # Build all images unconditionally. This ensures images are always present
    # on the host Docker daemon (which LocalStack ECS uses via the mounted socket).
    # Without this, a docker system prune between applies leaves stale Terraform
    # state that skips the build, causing ECS tasks to fail with CannotPullContainerError.

    interpreter = ["bash", "-c"]


    command = <<-EOT
      set -e
      export DOCKER_BUILDKIT=0

      docker build -f ${local.repo_root}/microservices/user/Dockerfile -t user:dev ${local.repo_root}
      docker build -f ${local.repo_root}/microservices/feed/Dockerfile -t feed:dev ${local.repo_root}
      docker build -f ${local.repo_root}/microservices/newsletter/Dockerfile -t newsletter:dev ${local.repo_root}
      docker build -f ${local.repo_root}/microservices/event/Dockerfile -t event:dev ${local.repo_root}
      docker build -f ${local.repo_root}/microservices/chat/Dockerfile -t chat:dev ${local.repo_root}
      docker build -f ${local.repo_root}/microservices/dailypost/Dockerfile -t dailypost:dev ${local.repo_root}
      docker build -f ${local.repo_root}/microservices/social/Dockerfile -t social:dev ${local.repo_root}
      docker build -f ${local.repo_root}/microservices/location/Dockerfile -t location:dev ${local.repo_root}
    EOT
  }
}

module "dynamodb" {
  source = "../../modules/dynamodb"
}

module "media_storage" {
  source = "../../modules/media_storage"

  user_media_bucket      = "user-media"
  event_media_bucket     = "event-media"
  dailypost_media_bucket = "dailypost-media"
  chat_media_bucket      = "chat-media"
}

module "cognito" {
  source = "../../modules/cognito"
}

module "verifiedpermissions" {
  source = "../../modules/verifiedpermissions"

  policy_store_description = "Bubble AVP policy store"
}

module "apigateway" {
  source = "../../modules/apigateway"

  cognito_user_pool_arn = module.cognito.cognito_user_pool_arn

  # API Gateway executes inside the LocalStack container, so target host-published
  # ECS task ports via host.docker.internal.
  service_integration_base_urls = {
    user       = "http://host.docker.internal:${local.microservices.user.port}"
    feed       = "http://host.docker.internal:${local.microservices.feed.port}"
    newsletter = "http://host.docker.internal:${local.microservices.newsletter.port}"
    event      = "http://host.docker.internal:${local.microservices.event.port}"
    chat       = "http://host.docker.internal:${local.microservices.chat.port}"
    dailypost  = "http://host.docker.internal:${local.microservices.dailypost.port}"
    social     = "http://host.docker.internal:${local.microservices.social.port}"
    location   = "http://host.docker.internal:${local.microservices.location.port}"
  }

  # Placeholder for external integration dependencies - set below after google_auth_lambda is declared
  external_integration_arns  = []
  external_module_depends_on = []
}

module "websocket_api" {
  source     = "../../modules/websocket_api"
  depends_on = [module.dynamodb]

  connections_table     = "Connections"
  connections_table_arn = module.dynamodb.connections_table_arn
  dynamodb_endpoint     = "http://host.docker.internal:4566"
  aws_region            = "eu-west-3"
}

module "notification_lambdas" {
  source     = "../../modules/notification_lambdas"
  depends_on = [module.dynamodb, module.apigateway, module.websocket_api]

  dynamodb_endpoint     = "http://host.docker.internal:4566"
  sqs_endpoint          = "http://host.docker.internal:4566"
  aws_region            = "eu-west-3"
  connections_table     = "Connections"
  notifications_table   = "Notifications"
  users_table           = "Users"
  events_table          = "Events"
  social_graph_table    = "SocialGraph"
  daily_posts_table     = "DailyPosts"
  newsletters_table     = "Newsletters"
  rest_api_id           = module.apigateway.rest_api_id
  root_resource_id      = module.apigateway.root_resource_id
  cognito_authorizer_id = module.apigateway.cognito_authorizer_id
  # LocalStack WebSocket clients connect on port 4510 (internal WS server)
  ws_url = "ws://localhost:4510/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
  # Full path required by LocalStack apigatewaymanagementapi for post_to_connection
  ws_execute_api_endpoint = "http://host.docker.internal:4566/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
}

module "google_auth_lambda" {
  source     = "../../modules/google_auth_lambda"
  depends_on = [module.dynamodb, module.apigateway] # Ensure Users table and API Gateway exist

  cognito_user_pool_id  = module.cognito.cognito_user_pool_id
  cognito_user_pool_arn = module.cognito.cognito_user_pool_arn
  cognito_client_id     = module.cognito.cognito_client_id
  google_client_id      = "dev-bypass" # Use dev bypass for LocalStack testing
  users_table           = "Users"
  dynamodb_endpoint     = "http://host.docker.internal:4566"
  cognito_endpoint      = "http://host.docker.internal:4566"
  aws_region            = "eu-west-3"
  rest_api_id           = module.apigateway.rest_api_id
  root_resource_id      = module.apigateway.root_resource_id
  stage_name            = module.apigateway.dev_stage_name
}

# Force API Gateway to redeploy after Lambda integrations are added.
resource "null_resource" "api_gateway_redeploy_trigger" {
  depends_on = [module.google_auth_lambda, module.notification_lambdas]

  triggers = {
    google_auth_lambda_arn        = module.google_auth_lambda.lambda_invoke_arn
    notification_lambdas_bff_load = module.notification_lambdas.newsletter_queue_url
  }

  provisioner "local-exec" {
    command = "docker exec localstack-main awslocal apigateway create-deployment --rest-api-id ${module.apigateway.rest_api_id} --stage-name ${module.apigateway.dev_stage_name} --region eu-west-3 2>&1 || echo '[REDEPLOY] API Gateway redeploy failed'"
  }
}



resource "aws_ecs_cluster" "dev" {
  name = "dev-local-cluster"
}

resource "aws_vpc" "dev" {
  cidr_block = local.microservice_network.vpc_cidr
}

resource "aws_subnet" "dev_a" {
  vpc_id            = aws_vpc.dev.id
  cidr_block        = local.microservice_network.subnet_a_cidr
  availability_zone = "eu-west-3a"
}

resource "aws_subnet" "dev_b" {
  vpc_id            = aws_vpc.dev.id
  cidr_block        = local.microservice_network.subnet_b_cidr
  availability_zone = "eu-west-3b"
}

resource "aws_security_group" "microservices" {
  name   = "dev-microservices"
  vpc_id = aws_vpc.dev.id

  ingress {
    from_port   = 0
    to_port     = 65535
    protocol    = "tcp"
    cidr_blocks = [local.microservice_network.vpc_cidr]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

module "microservice_user" {
  source     = "../../modules/microservices/user"
  depends_on = [null_resource.build_microservice_images]

  service_name    = local.microservices.user.service_name
  image           = local.microservices.user.image
  port            = local.microservices.user.port
  cluster_id      = aws_ecs_cluster.dev.name
  subnets         = [aws_subnet.dev_a.id, aws_subnet.dev_b.id]
  security_groups = [aws_security_group.microservices.id]
  environment = {
    SERVICE_NAME             = local.microservices.user.service_name
    SERVICE_PORT             = tostring(local.microservices.user.port)
    DYNAMODB_ENDPOINT        = "http://host.docker.internal:4566"
    S3_ENDPOINT              = "http://host.docker.internal:4566"
    AWS_REGION               = "eu-west-3"
    AWS_ACCESS_KEY_ID        = "NO_CREDENTIALS_REQUIRED"
    AWS_SECRET_ACCESS_KEY    = "NO_CREDENTIALS_REQUIRED"
    USERS_TABLE              = "Users"
    VERIFICATION_CODES_TABLE = "VerificationCodes"
    CHAT_TABLE               = "Chat"
    USER_MEDIA_BUCKET        = module.media_storage.user_media_bucket
    MEDIA_PUBLIC_BASE_URL    = module.media_storage.media_public_base_url
    COGNITO_USER_POOL_ID     = module.cognito.cognito_user_pool_id
    COGNITO_ENDPOINT         = "http://host.docker.internal:4566"
    COGNITO_JWKS_URL         = local.cognito_jwks_url
    AVP_ENABLED              = "true"
    AVP_POLICY_STORE_ID      = module.verifiedpermissions.policy_store_id
    AVP_ENDPOINT_URL         = "http://host.docker.internal:4566"
    SMTP_HOST                = "smtp.gmail.com"
    SMTP_PORT                = "587"
    SMTP_USER                = "bubbleapp001.noreply@gmail.com"
    SMTP_PASSWORD            = var.smtp_password
  }
}

module "microservice_feed" {
  source     = "../../modules/microservices/feed"
  depends_on = [null_resource.build_microservice_images]

  service_name    = local.microservices.feed.service_name
  image           = local.microservices.feed.image
  port            = local.microservices.feed.port
  cluster_id      = aws_ecs_cluster.dev.name
  subnets         = [aws_subnet.dev_a.id, aws_subnet.dev_b.id]
  security_groups = [aws_security_group.microservices.id]
  environment = {
    SERVICE_NAME          = local.microservices.feed.service_name
    SERVICE_PORT          = tostring(local.microservices.feed.port)
    DYNAMODB_ENDPOINT     = "http://host.docker.internal:4566"
    AWS_REGION            = "eu-west-3"
    AWS_ACCESS_KEY_ID     = "NO_CREDENTIALS_REQUIRED"
    AWS_SECRET_ACCESS_KEY = "NO_CREDENTIALS_REQUIRED"
    USERS_TABLE           = "Users"
    CONTENT_TABLE         = "Content"
    SOCIAL_GRAPH_TABLE    = "SocialGraph"
    EVENTS_TABLE          = "Events"
    DAILY_POSTS_TABLE     = "DailyPosts"
    DAILYPOST_SERVICE_URL = "http://host.docker.internal:${local.microservices.dailypost.port}"
    AVP_ENABLED           = "false"
    COGNITO_JWKS_URL      = local.cognito_jwks_url
  }
}

module "microservice_newsletter" {
  source     = "../../modules/microservices/newsletter"
  depends_on = [null_resource.build_microservice_images]

  service_name    = local.microservices.newsletter.service_name
  image           = local.microservices.newsletter.image
  port            = local.microservices.newsletter.port
  cluster_id      = aws_ecs_cluster.dev.name
  subnets         = [aws_subnet.dev_a.id, aws_subnet.dev_b.id]
  security_groups = [aws_security_group.microservices.id]
  environment = {
    SERVICE_NAME          = local.microservices.newsletter.service_name
    SERVICE_PORT          = tostring(local.microservices.newsletter.port)
    DYNAMODB_ENDPOINT     = "http://host.docker.internal:4566"
    AWS_REGION            = "eu-west-3"
    AWS_ACCESS_KEY_ID     = "NO_CREDENTIALS_REQUIRED"
    AWS_SECRET_ACCESS_KEY = "NO_CREDENTIALS_REQUIRED"
    USERS_TABLE           = "Users"
    SOCIAL_GRAPH_TABLE    = "SocialGraph"
    NEWSLETTERS_TABLE     = "Newsletters"
    DAILYPOST_SERVICE_URL = "http://host.docker.internal:${local.microservices.dailypost.port}"
  }
}

module "microservice_event" {
  source     = "../../modules/microservices/event"
  depends_on = [null_resource.build_microservice_images]

  service_name    = local.microservices.event.service_name
  image           = local.microservices.event.image
  port            = local.microservices.event.port
  cluster_id      = aws_ecs_cluster.dev.name
  subnets         = [aws_subnet.dev_a.id, aws_subnet.dev_b.id]
  security_groups = [aws_security_group.microservices.id]
  environment = {
    SERVICE_NAME                  = local.microservices.event.service_name
    SERVICE_PORT                  = tostring(local.microservices.event.port)
    DYNAMODB_ENDPOINT             = "http://host.docker.internal:4566"
    S3_ENDPOINT                   = "http://host.docker.internal:4566"
    AWS_REGION                    = "eu-west-3"
    AWS_ACCESS_KEY_ID             = "NO_CREDENTIALS_REQUIRED"
    AWS_SECRET_ACCESS_KEY         = "NO_CREDENTIALS_REQUIRED"
    USERS_TABLE                   = "Users"
    SOCIAL_GRAPH_TABLE            = "SocialGraph"
    EVENTS_TABLE                  = "Events"
    EVENT_MEDIA_BUCKET            = module.media_storage.event_media_bucket
    MEDIA_PUBLIC_BASE_URL         = module.media_storage.media_public_base_url
    EVENTS_NOTIFICATION_QUEUE_URL = module.notification_lambdas.events_notification_queue_url
    SQS_ENDPOINT                  = "http://host.docker.internal:4566"
    LOCATION_SERVICE_URL          = "http://host.docker.internal:${local.microservices.location.port}"
    AVP_ENABLED                   = "true"
    AVP_POLICY_STORE_ID           = module.verifiedpermissions.policy_store_id
    AVP_ENDPOINT_URL              = "http://host.docker.internal:4566"
    COGNITO_JWKS_URL              = local.cognito_jwks_url
  }
}

module "microservice_chat" {
  source     = "../../modules/microservices/chat"
  depends_on = [null_resource.build_microservice_images]

  service_name    = local.microservices.chat.service_name
  image           = local.microservices.chat.image
  port            = local.microservices.chat.port
  cluster_id      = aws_ecs_cluster.dev.name
  subnets         = [aws_subnet.dev_a.id, aws_subnet.dev_b.id]
  security_groups = [aws_security_group.microservices.id]
  environment = {
    SERVICE_NAME          = local.microservices.chat.service_name
    SERVICE_PORT          = tostring(local.microservices.chat.port)
    DYNAMODB_ENDPOINT     = "http://host.docker.internal:4566"
    S3_ENDPOINT           = "http://host.docker.internal:4566"
    AWS_REGION            = "eu-west-3"
    AWS_ACCESS_KEY_ID     = "NO_CREDENTIALS_REQUIRED"
    AWS_SECRET_ACCESS_KEY = "NO_CREDENTIALS_REQUIRED"
    USERS_TABLE           = "Users"
    CHAT_TABLE            = "Chat"
    CHAT_MEDIA_BUCKET     = module.media_storage.chat_media_bucket
    MEDIA_PUBLIC_BASE_URL = module.media_storage.media_public_base_url
  }
}

module "microservice_dailypost" {
  source     = "../../modules/microservices/dailypost"
  depends_on = [null_resource.build_microservice_images]

  service_name    = local.microservices.dailypost.service_name
  image           = local.microservices.dailypost.image
  port            = local.microservices.dailypost.port
  cluster_id      = aws_ecs_cluster.dev.name
  subnets         = [aws_subnet.dev_a.id, aws_subnet.dev_b.id]
  security_groups = [aws_security_group.microservices.id]
  environment = {
    SERVICE_NAME           = local.microservices.dailypost.service_name
    SERVICE_PORT           = tostring(local.microservices.dailypost.port)
    DYNAMODB_ENDPOINT      = "http://host.docker.internal:4566"
    S3_ENDPOINT            = "http://host.docker.internal:4566"
    AWS_REGION             = "eu-west-3"
    AWS_ACCESS_KEY_ID      = "NO_CREDENTIALS_REQUIRED"
    AWS_SECRET_ACCESS_KEY  = "NO_CREDENTIALS_REQUIRED"
    DAILY_POSTS_TABLE      = "DailyPosts"
    DAILYPOST_MEDIA_BUCKET = module.media_storage.dailypost_media_bucket
    MEDIA_PUBLIC_BASE_URL  = module.media_storage.media_public_base_url
    EVENT_SERVICE_URL      = "http://host.docker.internal:${local.microservices.event.port}"
    SOCIAL_SERVICE_URL     = "http://host.docker.internal:${local.microservices.social.port}"
    USER_SERVICE_URL       = "http://host.docker.internal:${local.microservices.user.port}"
    AVP_ENABLED            = "true"
    AVP_POLICY_STORE_ID    = module.verifiedpermissions.policy_store_id
    AVP_ENDPOINT_URL       = "http://host.docker.internal:4566"
    COGNITO_JWKS_URL       = local.cognito_jwks_url
  }
}

module "microservice_social" {
  source     = "../../modules/microservices/social"
  depends_on = [null_resource.build_microservice_images]

  service_name    = local.microservices.social.service_name
  image           = local.microservices.social.image
  port            = local.microservices.social.port
  cluster_id      = aws_ecs_cluster.dev.name
  subnets         = [aws_subnet.dev_a.id, aws_subnet.dev_b.id]
  security_groups = [aws_security_group.microservices.id]
  environment = {
    SERVICE_NAME          = local.microservices.social.service_name
    SERVICE_PORT          = tostring(local.microservices.social.port)
    DYNAMODB_ENDPOINT     = "http://host.docker.internal:4566"
    AWS_REGION            = "eu-west-3"
    AWS_ACCESS_KEY_ID     = "NO_CREDENTIALS_REQUIRED"
    AWS_SECRET_ACCESS_KEY = "NO_CREDENTIALS_REQUIRED"
    SOCIAL_GRAPH_TABLE    = "SocialGraph"
    USER_SERVICE_URL      = "http://host.docker.internal:${local.microservices.user.port}"
    AVP_ENABLED           = "true"
    AVP_POLICY_STORE_ID   = module.verifiedpermissions.policy_store_id
    AVP_ENDPOINT_URL      = "http://host.docker.internal:4566"
    COGNITO_JWKS_URL      = local.cognito_jwks_url
  }
}

module "microservice_location" {
  source     = "../../modules/microservices/location"
  depends_on = [null_resource.build_microservice_images]

  service_name    = local.microservices.location.service_name
  image           = local.microservices.location.image
  port            = local.microservices.location.port
  cluster_id      = aws_ecs_cluster.dev.name
  subnets         = [aws_subnet.dev_a.id, aws_subnet.dev_b.id]
  security_groups = [aws_security_group.microservices.id]
  environment = {
    SERVICE_NAME     = local.microservices.location.service_name
    SERVICE_PORT     = tostring(local.microservices.location.port)
    AWS_REGION       = "eu-west-3"
    GEOAPIFY_API_KEY = var.geoapify_api_key
  }
}

# =====================================================
# MONITORING — Prometheus, Grafana, Blackbox, cAdvisor
# =====================================================

module "monitoring" {
  source         = "../../modules/monitoring"
  repo_root      = local.repo_root
  image_build_id = null_resource.build_microservice_images.id

  depends_on = [null_resource.build_microservice_images]
}

# =====================================================
# OUTPUTS - For Frontend & Testing
# =====================================================

output "cognito_user_pool_id" {
  description = "Cognito User Pool ID"
  value       = module.cognito.cognito_user_pool_id
}

output "cognito_client_id" {
  description = "Cognito Client ID"
  value       = module.cognito.cognito_client_id
}

output "api_gateway_url" {
  description = "API Gateway invoke URL"
  value       = module.apigateway.api_gateway_url
}

output "api_gateway_id" {
  description = "API Gateway REST API ID"
  value       = module.apigateway.rest_api_id
}

output "cognito_domain" {
  description = "Cognito domain for OAuth"
  value       = module.cognito.cognito_domain
}

output "cognito_authorizer_id" {
  description = "Cognito Authorizer ID for API Gateway"
  value       = module.apigateway.cognito_authorizer_id
}

output "media_public_base_url" {
  description = "Fixed LocalStack media base URL to hardcode in frontend"
  value       = module.media_storage.media_public_base_url
}

output "user_media_bucket" {
  description = "S3 bucket name for user profile images"
  value       = module.media_storage.user_media_bucket
}

output "event_media_bucket" {
  description = "S3 bucket name for event media images"
  value       = module.media_storage.event_media_bucket
}

output "user_media_url_pattern" {
  description = "User media URL pattern: <base>/<bucket>/<user_id>/<filename>"
  value       = "${module.media_storage.media_public_base_url}/${module.media_storage.user_media_bucket}/{user_id}/{filename}"
}

output "event_media_url_pattern" {
  description = "Event media URL pattern: <base>/<bucket>/<event_id>/<filename>"
  value       = "${module.media_storage.media_public_base_url}/${module.media_storage.event_media_bucket}/{event_id}/{filename}"
}

output "dailypost_media_bucket" {
  description = "S3 bucket name for daily post media"
  value       = module.media_storage.dailypost_media_bucket
}

output "dailypost_media_url_pattern" {
  description = "Daily post media URL pattern: <base>/<bucket>/<user_id>/<filename>"
  value       = "${module.media_storage.media_public_base_url}/${module.media_storage.dailypost_media_bucket}/{user_id}/{filename}"
}

output "ws_api_id" {
  description = "WebSocket API Gateway ID"
  value       = module.websocket_api.ws_api_id
}

output "websocket_url" {
  description = "WebSocket URL for frontend clients"
  value       = "ws://localhost:4566/_aws/execute-api/${module.websocket_api.ws_api_id}/ws"
}

output "prometheus_url" {
  description = "Prometheus UI"
  value       = module.monitoring.prometheus_url
}

output "grafana_url" {
  description = "Grafana UI (admin/admin)"
  value       = module.monitoring.grafana_url
}

output "cadvisor_url" {
  description = "cAdvisor container metrics UI"
  value       = module.monitoring.cadvisor_url
}
