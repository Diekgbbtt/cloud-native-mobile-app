variable "dynamodb_endpoint" {
  type = string
}

variable "sqs_endpoint" {
  type = string
}

variable "aws_region" {
  type    = string
  default = "eu-west-3"
}

variable "connections_table" {
  type    = string
  default = "Connections"
}

variable "notifications_table" {
  type    = string
  default = "Notifications"
}

variable "users_table" {
  type    = string
  default = "Users"
}

variable "events_table" {
  type    = string
  default = "Events"
}

variable "daily_posts_table" {
  type    = string
  default = "DailyPosts"
}

variable "newsletters_table" {
  type    = string
  default = "Newsletters"
}

variable "social_graph_table" {
  type    = string
  default = "SocialGraph"
}

variable "rest_api_id" {
  type = string
}

variable "root_resource_id" {
  type = string
}

variable "cognito_authorizer_id" {
  type = string
}

variable "ws_url" {
  type        = string
  description = "WebSocket URL for clients (ws://...)"
}

variable "ws_execute_api_endpoint" {
  type        = string
  description = "HTTP endpoint for PostToConnection (http://...)"
}
