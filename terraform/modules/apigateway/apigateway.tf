# =====================================================
# LOCAL VARIABLES - Endpoint Definitions
# =====================================================
#
# AVAILABLE ENDPOINTS FOR FRONTEND INTEGRATION
# =====================================================
#
# BASE URL: https://<api-gateway-id>.execute-api.<region>.amazonaws.com/dev
#
# =====================================================
# USER MICROSERVICE (/user)
# =====================================================
# POST   /user/register                    - Register with email/password (G-A1)
# POST   /user/login                       - Login with email/password
# GET    /user/profile                     - Get user profile details (G-A2, G-PB7)
# PUT    /user/profile/update              - Update profile once per week (G-PB9)
# GET    /user/friends                     - Get list of friends (G-A5)
# POST   /user/friends/add                 - Add friend (G-A5)
# GET    /user/subscription                - Get subscription/badge status
#
# =====================================================
# FEED MICROSERVICE (/feed)
# =====================================================
# GET    /feed/main                        - Get main feed (24-hour updates) (G-PB4)
# GET    /feed/search                      - Search for user by username (G-PB7)
# POST   /feed/like                        - Like a post (G-PB5)
# POST   /feed/comment                     - Comment on a post (G-PB5)
#
# =====================================================
# NEWSLETTER MICROSERVICE (/newsletter)
# =====================================================
# GET    /newsletter/daily                 - Get morning newsletter (8:30 AM) (G-PB2, G-N2)
# POST   /newsletter/select-friends        - Select top 15 friends for newsletter (G-PB3)
# GET    /newsletter/settings              - Get newsletter settings
#
# =====================================================
# POSTING MICROSERVICE (/post)
# =====================================================
# POST   /post/journal                     - Post daily journal entry (picture + text) (G-PB1)
#
# =====================================================
# EVENT MICROSERVICE (/event)
# =====================================================
# POST   /event/create                     - Create new event (G-EM1, G-EM2)
# GET    /event/list                       - List user's events
# GET    /event/discover                   - Discover local events (G-GB1, G-GB2)
# GET    /event/details                    - Get event details (G-PB8, G-GB3)
# POST   /event/rsvp                       - RSVP to event (G-EM4, G-EM7, G-EM12)
# POST   /event/cancel                     - Cancel RSVP (G-EM8, G-EM9, G-EM10, G-EM11)
# POST   /event/photo                      - Upload group event photo (G-EM5)
# POST   /event/radius                     - Set alert radius (5-50 km) (G-EM6)
# GET    /event/friends-attending          - See which friends are attending (G-GB3)
#
# =====================================================
# NOTIFICATION MICROSERVICE (/notification)
# =====================================================
# GET    /notification/settings            - Get notification settings
# POST   /notification/mute                - Mute a chat (G-N7)
# POST   /notification/reminder            - Set event reminder time (G-N9)
#
# =====================================================

locals {
  microservices = {
    user = {
      path = "user"
      endpoints = {
        register = {
          path    = "register"
          methods = ["POST"]
          params  = {}
        }
        login = {
          path    = "login"
          methods = ["POST"]
          params  = {}
        }
        profile = {
          path    = "profile"
          methods = ["GET"]
          params  = {}
        }
        profile_update = {
          path    = "profile/update"
          methods = ["PUT"]
          params  = {}
        }
        privacy_policy = {
          path    = "privacy-policy"
          methods = ["GET"]
          params  = {}
        }
        location_permission = {
          path    = "location-permission"
          methods = ["POST"]
          params  = {}
        }
        friends = {
          path    = "friends"
          methods = ["GET"]
          params  = {}
        }
        friends_add = {
          path    = "friends/add"
          methods = ["POST"]
          params  = {}
        }
        subscription = {
          path    = "subscription"
          methods = ["GET"]
          params  = {}
        }
      }
    }
    feed = {
      path = "feed"
      endpoints = {
        main = {
          path    = "main"
          methods = ["GET"]
          params  = {}
        }
        search = {
          path    = "search"
          methods = ["GET"]
          params  = {}
        }
        like = {
          path    = "like"
          methods = ["POST"]
          params  = {}
        }
        comment = {
          path    = "comment"
          methods = ["POST"]
          params  = {}
        }
      }
    }
    newsletter = {
      path = "newsletter"
      endpoints = {
        daily = {
          path    = "daily"
          methods = ["GET"]
          params  = {}
        }
        select_friends = {
          path    = "select-friends"
          methods = ["POST"]
          params  = {}
        }
        settings = {
          path    = "settings"
          methods = ["GET"]
          params  = {}
        }
      }
    }
    post = {
      path = "post"
      endpoints = {
        journal = {
          path    = "journal"
          methods = ["POST"]
          params  = {}
        }
      }
    }
    notification = {
      path = "notification"
      endpoints = {
        settings = {
          path    = "settings"
          methods = ["GET"]
          params  = {}
        }
        mute = {
          path    = "mute"
          methods = ["POST"]
          params  = {}
        }
        reminder = {
          path    = "reminder"
          methods = ["POST"]
          params  = {}
        }
      }
    }
    event = {
      path = "event"
      endpoints = {
        create = {
          path    = "create"
          methods = ["POST"]
          params  = {}
        }
        list = {
          path    = "list"
          methods = ["GET"]
          params  = {}
        }
        discover = {
          path    = "discover"
          methods = ["GET"]
          params  = {}
        }
        detail = {
          path    = "details"
          methods = ["GET"]
          params  = {}
        }
        rsvp = {
          path    = "rsvp"
          methods = ["POST"]
          params  = {}
        }
        cancel_rsvp = {
          path    = "cancel"
          methods = ["POST"]
          params  = {}
        }
        upload_photo = {
          path    = "photo"
          methods = ["POST"]
          params  = {}
        }
        set_radius = {
          path    = "radius"
          methods = ["POST"]
          params  = {}
        }
        attending_friends = {
          path    = "friends-attending"
          methods = ["GET"]
          params  = {}
        }
      }
    }
  }

  # Flatten the structure for easier iteration
  endpoints_flat = flatten([
    for service_key, service in local.microservices : [
      for endpoint_key, endpoint in service.endpoints : {
        service_name  = service_key
        service_path  = service.path
        endpoint_key  = endpoint_key
        endpoint_path = endpoint.path
        methods       = endpoint.methods
        params        = endpoint.params
      }
    ]
  ])
}

# =====================================================
# API GATEWAY SETUP
# =====================================================

resource "aws_api_gateway_rest_api" "main_api" {
  name        = "mvp-api"
  description = "API Gateway for MVP microservices - User, Feed, Newsletter, Posting, Event, Notification"
}

# Set the root path
data "aws_api_gateway_resource" "root" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  path        = "/"
}

# =====================================================
# MICROSERVICE ROOT RESOURCES
# =====================================================

resource "aws_api_gateway_resource" "microservice_root" {
  for_each    = local.microservices
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = data.aws_api_gateway_resource.root.id
  path_part   = each.value.path
}

# =====================================================
# ENDPOINT RESOURCES & METHODS
# =====================================================

resource "aws_api_gateway_resource" "endpoint_resource" {
  for_each = {
    for ep in local.endpoints_flat : "${ep.service_name}/${ep.endpoint_key}" => ep
  }

  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = aws_api_gateway_resource.microservice_root[each.value.service_name].id
  path_part   = split("/", each.value.endpoint_path)[0]
}

resource "aws_api_gateway_resource" "endpoint_sub_resource" {
  for_each = {
    for ep in local.endpoints_flat : "${ep.service_name}/${ep.endpoint_key}" => ep
    if length(split("/", ep.endpoint_path)) > 1
  }

  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = aws_api_gateway_resource.endpoint_resource["${each.value.service_name}/${each.value.endpoint_key}"].id
  path_part   = split("/", each.value.endpoint_path)[1]
}

resource "aws_api_gateway_resource" "endpoint_sub_sub_resource" {
  for_each = {
    for ep in local.endpoints_flat : "${ep.service_name}/${ep.endpoint_key}" => ep
    if length(split("/", ep.endpoint_path)) > 2
  }

  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = aws_api_gateway_resource.endpoint_sub_resource["${each.value.service_name}/${each.value.endpoint_key}"].id
  path_part   = split("/", each.value.endpoint_path)[2]
}

# Get the correct resource ID for methods (handles nested paths)
locals {
  method_parent_ids = {
    for ep in local.endpoints_flat : "${ep.service_name}/${ep.endpoint_key}" => (
      length(split("/", ep.endpoint_path)) == 3
      ? aws_api_gateway_resource.endpoint_sub_sub_resource["${ep.service_name}/${ep.endpoint_key}"].id
      : length(split("/", ep.endpoint_path)) == 2
      ? aws_api_gateway_resource.endpoint_sub_resource["${ep.service_name}/${ep.endpoint_key}"].id
      : aws_api_gateway_resource.endpoint_resource["${ep.service_name}/${ep.endpoint_key}"].id
    )
  }
}

# Create HTTP methods for each endpoint
resource "aws_api_gateway_method" "endpoint_method" {
  for_each = {
    for combo in flatten([
      for ep in local.endpoints_flat : [
        for method in ep.methods : {
          key         = "${ep.service_name}/${ep.endpoint_key}/${method}"
          service     = ep.service_name
          endpoint_key = ep.endpoint_key
          method      = method
          params      = ep.params
        }
      ]
    ]) : combo.key => combo
  }

  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  resource_id   = local.method_parent_ids["${each.value.service}/${each.value.endpoint_key}"]
  http_method   = each.value.method
  authorization = "NONE"

  request_parameters = each.value.params
}

# Create integrations for each method
resource "aws_api_gateway_integration" "endpoint_integration" {
  for_each = aws_api_gateway_method.endpoint_method

  rest_api_id = aws_api_gateway_rest_api.main_api.id
  resource_id = each.value.resource_id
  http_method = each.value.http_method
  type        = "MOCK"
}

# =====================================================
# DEPLOYMENT & STAGE
# =====================================================

resource "aws_api_gateway_deployment" "api_deploy" {
  depends_on = [
    aws_api_gateway_integration.endpoint_integration
  ]

  rest_api_id = aws_api_gateway_rest_api.main_api.id
}

# Stage - Adding /dev prefix to all endpoints
resource "aws_api_gateway_stage" "dev" {
  deployment_id = aws_api_gateway_deployment.api_deploy.id
  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  stage_name    = "dev"
}