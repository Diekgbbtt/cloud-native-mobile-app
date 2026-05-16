# EventBridge Rule for routing GroupChatMessage events to SQS
# Messages published by chat.service with detail-type "GroupChatMessage" are routed here

resource "aws_cloudwatch_event_rule" "group_chat_messages" {
  name        = "bubble-group-chat-messages-${var.environment}"
  description = "Route group chat messages to SQS for real-time broadcast to WebSocket connections"

  event_pattern = jsonencode({
    source      = ["chat.service"]
    detail-type = ["GroupChatMessage"]
  })

  state = "ENABLED"

  tags = {
    Name        = "group-chat-messages"
    Environment = var.environment
  }
}

# EventBridge target: route events to SQS queue
resource "aws_cloudwatch_event_target" "group_chat_messages_sqs" {
  rule      = aws_cloudwatch_event_rule.group_chat_messages.name
  target_id = "GroupChatMessagesSQS"
  arn       = var.sqs_group_chat_queue_arn

  # Retry policy: retry twice if Lambda fails
  retry_policy {
    maximum_event_age       = 3600        # 1 hour
    maximum_retry_attempts  = 2
  }

  # Dead Letter Queue for messages that exhaust retries
  dead_letter_config {
    arn = var.sqs_dlq_arn
  }

  # SQS-specific configuration
  role_arn = aws_iam_role.eventbridge_sqs_role.arn
}

# IAM Role for EventBridge to put messages to SQS
resource "aws_iam_role" "eventbridge_sqs_role" {
  name = "bubble-eventbridge-sqs-${var.environment}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "events.amazonaws.com"
        }
        Action = "sts:AssumeRole"
      }
    ]
  })

  tags = {
    Name        = "eventbridge-sqs-role"
    Environment = var.environment
  }
}

# IAM Policy for EventBridge to send messages to SQS
resource "aws_iam_role_policy" "eventbridge_sqs_policy" {
  name   = "bubble-eventbridge-sqs-${var.environment}"
  role   = aws_iam_role.eventbridge_sqs_role.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "sqs:SendMessage"
        ]
        Resource = var.sqs_group_chat_queue_arn
      },
      {
        Effect = "Allow"
        Action = [
          "sqs:SendMessage"
        ]
        Resource = var.sqs_dlq_arn
      }
    ]
  })
}

# Outputs
output "eventbridge_rule_arn" {
  value       = aws_cloudwatch_event_rule.group_chat_messages.arn
  description = "EventBridge rule ARN for group chat messages"
}

output "eventbridge_rule_name" {
  value       = aws_cloudwatch_event_rule.group_chat_messages.name
  description = "EventBridge rule name"
}
