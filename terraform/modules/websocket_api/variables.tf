variable "connections_table" {
  type    = string
  default = "Connections"
}

variable "dynamodb_endpoint" {
  type = string
}

variable "aws_region" {
  type = string
}

variable "connections_table_arn" {
  description = "ARN of the Connections DynamoDB table"
  type        = string
}
