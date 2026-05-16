# =====================================================
# LOCAL VARIABLES - Endpoint Definitions
# =====================================================

locals {
  microservices = {
    user = {
      path = "user"
      endpoints = {
        register = {
          path    = "register"
          methods = ["POST"]
        }
        search = {
          path    = "search"
          methods = ["GET"]
        }
        media_profile_upload_url = {
          path    = "media/profile-upload-url"
          methods = ["POST"]
        }
        profile = {
          path    = "profile"
          methods = ["GET", "PUT", "PATCH", "DELETE"]
        }
        complete_registration = {
          path    = "complete-registration"
          methods = ["POST"]
        }
        subscription_mock_pay = {
          path    = "subscription/mock-pay"
          methods = ["POST"]
        }
        location = {
          path    = "location"
          methods = ["PATCH"]
        }
        send_verification_code = {
          path    = "send-verification-code"
          methods = ["POST"]
        }
        verify_code = {
          path    = "verify-code"
          methods = ["POST"]
        }
        public_key = {
          path    = "public-key"
          methods = ["GET", "PUT"]
        }
        check_username = {
          path    = "check-username"
          methods = ["GET"]
        }
        send_password_reset = {
          path    = "send-password-reset"
          methods = ["POST"]
        }
        reset_password = {
          path    = "reset-password"
          methods = ["POST"]
        }
      }
    }
    feed = {
      path = "feed"
      endpoints = {
        main = {
          path    = "main"
          methods = ["GET"]
        }
        search = {
          path    = "search"
          methods = ["GET"]
        }
        inner-circle = {
          path    = "inner-circle"
          methods = ["GET"]
        }
        friend_circle = {
          path    = "friend-circle"
          methods = ["GET"]
        }
        around = {
          path    = "around"
          methods = ["GET"]
        }
        beyond = {
          path    = "beyond"
          methods = ["GET"]
        }
      }
    }
    newsletter = {
      path = "newsletter"
      endpoints = {
        latest = {
          path    = "latest"
          methods = ["GET"]
        }
        fetch = {
          path    = "fetch"
          methods = ["GET"]
        }
      }
    }
    event = {
      path = "event"
      endpoints = {
        ping = {
          path    = "ping"
          methods = ["POST"]
        }
        rsvp = {
          path    = "rsvp"
          methods = ["POST"]
        }
        friends_events = {
          path    = "friends-events"
          methods = ["GET"]
        }
        daily_count = {
          path    = "daily-count"
          methods = ["GET"]
        }
        media_upload_url = {
          path    = "media/upload-url"
          methods = ["POST"]
        }
        detail = {
          path    = "details"
          methods = ["GET"]
        }
        my_events = {
          path    = "my-events"
          methods = ["GET"]
        }
        user_events = {
          path    = "user-events"
          methods = ["GET"]
        }
        delete_event = {
          path    = "delete"
          methods = ["DELETE"]
        }
        global = {
          path    = "global"
          methods = ["POST"]
        }
        global_search = {
          path    = "global-search"
          methods = ["GET"]
        }
        discover = {
          path    = "discover"
          methods = ["GET"]
        }
        update = {
          path    = "update"
          methods = ["PUT"]
        }
        participants = {
          path    = "participants"
          methods = ["GET"]
        }
        invitees = {
          path    = "invitees"
          methods = ["GET"]
        }
        participating_events = {
          path    = "participating-events"
          methods = ["GET"]
        }
      }
    }
    chat = {
      path = "chat"
      endpoints = {
        list = {
          path    = "list"
          methods = ["GET"]
        }
        details = {
          path    = "details"
          methods = ["GET"]
        }
        direct = {
          path    = "direct"
          methods = ["POST"]
        }
        send = {
          path    = "send"
          methods = ["POST"]
        }
        history = {
          path    = "history"
          methods = ["GET"]
        }
        create_direct = {
          path    = "create-direct"
          methods = ["POST"]
        }
        create_group = {
          path    = "create-group"
          methods = ["POST"]
        }
        group = {
          path    = "group"
          methods = ["POST"]
        }
        upload_url = {
          path    = "upload-url"
          methods = ["POST"]
        }
      }
    }

    social = {
      path = "social"
      endpoints = {
        request = {
          path    = "request"
          methods = ["POST"]
        }
        accept = {
          path    = "accept"
          methods = ["POST"]
        }
        reject = {
          path    = "reject"
          methods = ["POST"]
        }
        friendship = {
          path    = "friendship"
          methods = ["DELETE"]
        }
        friends = {
          path    = "friends"
          methods = ["GET"]
        }
        close_friendship = {
          path    = "close-friendship"
          methods = ["PATCH"]
        }
        enriched_friends = {
          path    = "enriched-friends"
          methods = ["GET"]
        }
        pending_requests = {
          path    = "pending-requests"
          methods = ["GET"]
        }
        pending = {
          path    = "pending"
          methods = ["GET"]
        }
        status = {
          path    = "status"
          methods = ["GET"]
        }
      }
    }
    dailypost = {
      path = "dailypost"
      endpoints = {
        create = {
          path    = "create"
          methods = ["POST"]
        }
        posts = {
          path    = "posts"
          methods = ["GET"]
        }
        profile_post = {
          path    = "profile-post"
          methods = ["GET"]
        }
        share = {
          path    = "share"
          methods = ["POST"]
        }
        friends-post = {
          path    = "friends-post"
          methods = ["GET"]
        }
        media_upload_url = {
          path    = "media/upload-url"
          methods = ["POST"]
        }
      }
    }
    location = {
      path = "location"
      endpoints = {
        autocomplete = {
          path    = "autocomplete"
          methods = ["GET"]
        }
        resolve = {
          path    = "resolve"
          methods = ["GET"]
        }
      }
    }
  }

  method_definitions = {
    for combo in flatten([
      for service_key, service in local.microservices : [
        for endpoint_key, endpoint in service.endpoints : [
          for method in endpoint.methods : {
            key           = "${service_key}/${endpoint_key}/${method}"
            service_name  = service_key
            service_path  = service.path
            endpoint_path = endpoint.path
            method        = method
            route_path    = "/${service.path}/${endpoint.path}"
          }
        ]
      ]
    ]) : combo.key => combo
  }

  # Endpoints that must remain public in dev/test bootstrap flows.
  public_method_keys = toset([
    "user/register/POST",
    "user/check_username/GET",
    "user/send_verification_code/POST",
    "user/verify_code/POST",
    "user/send_password_reset/POST",
    "user/reset_password/POST"
  ])

  integration_base_urls = merge(
    {
      for service_key, service in local.microservices : service_key => "http://localhost:4566"
    },
    var.service_integration_base_urls
  )
}

# =====================================================
# API GATEWAY REST API V1
# =====================================================

resource "aws_api_gateway_rest_api" "main_api" {
  name        = "mvp-api"
  description = "API Gateway for MVP microservices"
}

data "aws_api_gateway_resource" "root" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  path        = "/"
}

resource "aws_api_gateway_resource" "microservice_root" {
  for_each    = local.microservices
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = data.aws_api_gateway_resource.root.id
  path_part   = each.value.path
}

resource "aws_api_gateway_resource" "endpoint_resource" {
  for_each = {
    for k, v in {
      for key, def in local.method_definitions : "${def.service_name}/${split("/", def.endpoint_path)[0]}" => {
        service_name = def.service_name
        path_part    = split("/", def.endpoint_path)[0]
      }...
    } : k => v[0]
  }

  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = aws_api_gateway_resource.microservice_root[each.value.service_name].id
  path_part   = each.value.path_part
}

resource "aws_api_gateway_resource" "endpoint_sub_resource" {
  for_each = {
    for key, def in local.method_definitions : key => def
    if length(split("/", def.endpoint_path)) > 1
  }

  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = aws_api_gateway_resource.endpoint_resource["${each.value.service_name}/${split("/", each.value.endpoint_path)[0]}"].id
  path_part   = split("/", each.value.endpoint_path)[1]
}

resource "aws_api_gateway_authorizer" "cognito_authorizer" {
  name            = "cognito-authorizer"
  type            = "COGNITO_USER_POOLS"
  rest_api_id     = aws_api_gateway_rest_api.main_api.id
  provider_arns   = [var.cognito_user_pool_arn]
  identity_source = "method.request.header.Authorization"
}


# rules definition
resource "aws_wafv2_web_acl" "aws_api_gateway_waf" {
  name        = "api-gateway-waf"
  description = "WAF ACL for MVP API Gateway — REGIONAL scope for REST API v1 stage association."
  scope       = "REGIONAL"

  default_action {
    allow {}
  }

  visibility_config {
    cloudwatch_metrics_enabled = false
    metric_name                = "api-gateway-waf"
    sampled_requests_enabled   = false
  }

  rule {
    name     = "AWS-AWSManagedRulesCommonRuleSet"
    priority = 0

    override_action {
      none {}
    }

    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesCommonRuleSet"
        vendor_name = "AWS"

        rule_action_override {
          action_to_use {
            allow {}
          }
          name = "SizeRestrictions_BODY"
        }
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = false
      metric_name                = "common-rule-set"
      sampled_requests_enabled   = false
    }
  }

  rule {
    name     = "AWS-AWSManagedRulesKnownBadInputsRuleSet"
    priority = 1

    override_action {
      none {}
    }

    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesKnownBadInputsRuleSet"
        vendor_name = "AWS"
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = false
      metric_name                = "known-bad-inputs"
      sampled_requests_enabled   = false
    }
  }

  rule {
    name     = "AWS-AWSManagedRulesSQLiRuleSet"
    priority = 2

    override_action {
      none {}
    }

    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesSQLiRuleSet"
        vendor_name = "AWS"
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = false
      metric_name                = "sqli-rule-set"
      sampled_requests_enabled   = false
    }
  }

  rule {
    name     = "AWS-AWSManagedRulesAmazonIpReputationList"
    priority = 3

    override_action {
      none {}
    }

    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesAmazonIpReputationList"
        vendor_name = "AWS"
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = false
      metric_name                = "ip-reputation-list"
      sampled_requests_enabled   = false
    }
  }

  rule {
    name     = "RateLimitUserEndpoints"
    priority = 4

    action {
      block {}
    }

    statement {
      rate_based_statement {
        limit              = 100
        aggregate_key_type = "IP"

        scope_down_statement {
          byte_match_statement {
            search_string = "/user/"
            field_to_match {
              uri_path {}
            }
            text_transformation {
              priority = 0
              type     = "LOWERCASE"
            }
            positional_constraint = "STARTS_WITH"
          }
        }
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = false
      metric_name                = "rate-limit-user-endpoints"
      sampled_requests_enabled   = false
    }
  }
}


# WAF association to API gateway

resource "aws_wafv2_web_acl_association" "api_gateway" {
  resource_arn = aws_api_gateway_stage.default.arn
  web_acl_arn  = aws_wafv2_web_acl.aws_api_gateway_waf.arn
}

locals {
  method_parent_ids = {
    for key, def in local.method_definitions : key => (
      length(split("/", def.endpoint_path)) > 1
      ? aws_api_gateway_resource.endpoint_sub_resource[key].id
      : aws_api_gateway_resource.endpoint_resource["${def.service_name}/${split("/", def.endpoint_path)[0]}"].id
    )
  }
}

resource "aws_api_gateway_method" "endpoint_method" {
  for_each = local.method_definitions

  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  resource_id   = local.method_parent_ids[each.key]
  http_method   = each.value.method
  authorization = contains(local.public_method_keys, each.key) ? "NONE" : "COGNITO_USER_POOLS"
  authorizer_id = contains(local.public_method_keys, each.key) ? null : aws_api_gateway_authorizer.cognito_authorizer.id
}

resource "aws_api_gateway_integration" "endpoint_integration" {
  for_each = local.method_definitions

  depends_on = [
    aws_api_gateway_method.endpoint_method
  ]

  rest_api_id             = aws_api_gateway_rest_api.main_api.id
  resource_id             = local.method_parent_ids[each.key]
  http_method             = each.value.method
  integration_http_method = each.value.method
  type                    = "HTTP_PROXY"
  uri                     = "${trimsuffix(local.integration_base_urls[each.value.service_name], "/")}/${each.value.service_path}/${each.value.endpoint_path}"
}

resource "aws_api_gateway_deployment" "api_deploy" {
  depends_on = [
    aws_api_gateway_integration.endpoint_integration
  ]

  triggers = {
    redeployment = sha1(jsonencode({
      methods = [
        for key, method in aws_api_gateway_method.endpoint_method :
        "${key}:${method.resource_id}:${method.http_method}:${method.authorization}:${coalesce(method.authorizer_id, "none")}"
      ]
      integrations = [
        for key, integration in aws_api_gateway_integration.endpoint_integration :
        "${key}:${integration.resource_id}:${integration.http_method}:${integration.integration_http_method}:${integration.type}:${integration.uri}"
      ]
      external_integrations = var.external_integration_arns
    }))
  }

  lifecycle {
    create_before_destroy = true
  }

  rest_api_id = aws_api_gateway_rest_api.main_api.id
}

# Null resource to handle dependencies on external modules
resource "null_resource" "external_integrations_dependency" {
  triggers = {
    external_deps = length(var.external_module_depends_on) > 0 ? "depends_on_external" : "no_external_deps"
  }
}

resource "aws_api_gateway_stage" "default" {
  depends_on = [null_resource.external_integrations_dependency]

  deployment_id = aws_api_gateway_deployment.api_deploy.id
  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  stage_name    = var.stage_name
}
