
resource "aws_api_gateway_rest_api" "main_api" {
  name        = "mvp-api"
  description = "API Gateway for MVP services"
}
#Set the root path.
data "aws_api_gateway_resource" "root" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  path        = "/"
}


#users GET /users
resource "aws_api_gateway_resource" "users" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = data.aws_api_gateway_resource.root.id
  path_part   = "users"
}
resource "aws_api_gateway_method" "users_get" {
  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  resource_id   = aws_api_gateway_resource.users.id
  http_method   = "GET"
  authorization = "NONE"
}
#
resource "aws_api_gateway_integration" "users_integration" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  resource_id = aws_api_gateway_resource.users.id
  http_method = aws_api_gateway_method.users_get.http_method
  type        = "MOCK"
}


#Notifications GET /notifications

resource "aws_api_gateway_resource" "notifications" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = data.aws_api_gateway_resource.root.id
  path_part   = "notifications"
}

resource "aws_api_gateway_method" "notifications_get" {
  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  resource_id   = aws_api_gateway_resource.notifications.id
  http_method   = "GET"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "notifications_integration" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  resource_id = aws_api_gateway_resource.notifications.id
  http_method = aws_api_gateway_method.notifications_get.http_method
  type        = "MOCK"
}


#Chat GET /chat
resource "aws_api_gateway_resource" "chat" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = data.aws_api_gateway_resource.root.id
  path_part   = "chat"
}

resource "aws_api_gateway_method" "chat_get" {
  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  resource_id   = aws_api_gateway_resource.chat.id
  http_method   = "GET"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "chat_integration" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  resource_id = aws_api_gateway_resource.chat.id
  http_method = aws_api_gateway_method.chat_get.http_method
  type        = "MOCK"
}


#Content GET /content

resource "aws_api_gateway_resource" "content" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = data.aws_api_gateway_resource.root.id
  path_part   = "content"
}

resource "aws_api_gateway_method" "content_get" {
  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  resource_id   = aws_api_gateway_resource.content.id
  http_method   = "GET"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "content_integration" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  resource_id = aws_api_gateway_resource.content.id
  http_method = aws_api_gateway_method.content_get.http_method
  type        = "MOCK"
}

#Events GET /events

resource "aws_api_gateway_resource" "events" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = data.aws_api_gateway_resource.root.id
  path_part   = "events"
}

resource "aws_api_gateway_method" "events_get" {
  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  resource_id   = aws_api_gateway_resource.events.id
  http_method   = "GET"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "events_integration" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  resource_id = aws_api_gateway_resource.events.id
  http_method = aws_api_gateway_method.events_get.http_method
  type        = "MOCK"
}

#Social Graph GET /socialgraph
resource "aws_api_gateway_resource" "socialgraph" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  parent_id   = data.aws_api_gateway_resource.root.id
  path_part   = "socialgraph"
}

resource "aws_api_gateway_method" "socialgraph_get" {
  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  resource_id   = aws_api_gateway_resource.socialgraph.id
  http_method   = "GET"
  authorization = "NONE"
}

resource "aws_api_gateway_integration" "socialgraph_integration" {
  rest_api_id = aws_api_gateway_rest_api.main_api.id
  resource_id = aws_api_gateway_resource.socialgraph.id
  http_method = aws_api_gateway_method.socialgraph_get.http_method
  type        = "MOCK"
}

#Deployment

resource "aws_api_gateway_deployment" "api_deploy" {
  depends_on = [
    aws_api_gateway_integration.users_integration,
    aws_api_gateway_integration.notifications_integration,
    aws_api_gateway_integration.chat_integration,
    aws_api_gateway_integration.content_integration,
    aws_api_gateway_integration.events_integration,
    aws_api_gateway_integration.socialgraph_integration,
    aws_api_gateway_integration.login_integration
  ]

  rest_api_id = aws_api_gateway_rest_api.main_api.id
}

#Stage name. Basically adding /dev/users instead of just /users.
resource "aws_api_gateway_stage" "dev" {
  deployment_id = aws_api_gateway_deployment.api_deploy.id
  rest_api_id   = aws_api_gateway_rest_api.main_api.id
  stage_name    = "dev"
}