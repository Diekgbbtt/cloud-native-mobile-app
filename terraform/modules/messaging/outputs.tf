# Outputs from messaging module

output "sqs_group_chat_queue_url" {
  value       = aws_sqs_queue.group_chat_messages.url
  description = "SQS queue URL for group chat message broadcasting"
}

output "sqs_group_chat_queue_arn" {
  value       = aws_sqs_queue.group_chat_messages.arn
  description = "SQS queue ARN for IAM policies"
}

output "sqs_dlq_url" {
  value       = aws_sqs_queue.group_chat_messages_dlq.url
  description = "Dead Letter Queue URL"
}

output "sqs_dlq_arn" {
  value       = aws_sqs_queue.group_chat_messages_dlq.arn
  description = "Dead Letter Queue ARN"
}

output "eventbridge_rule_arn" {
  value       = aws_cloudwatch_event_rule.group_chat_messages.arn
  description = "EventBridge rule ARN"
}

output "eventbridge_rule_name" {
  value       = aws_cloudwatch_event_rule.group_chat_messages.name
  description = "EventBridge rule name"
}
