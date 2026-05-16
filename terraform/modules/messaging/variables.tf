# Variables for messaging module (SQS + EventBridge)

variable "environment" {
  description = "Environment name (dev, staging, prod)"
  type        = string
}

variable "aws_region" {
  description = "AWS region"
  type        = string
  default     = "eu-west-3"
}

variable "account_id" {
  description = "AWS Account ID"
  type        = string
}

variable "sqs_group_chat_queue_arn" {
  description = "ARN of the SQS queue for group chat messages"
  type        = string
}

variable "sqs_dlq_arn" {
  description = "ARN of the Dead Letter Queue"
  type        = string
}
