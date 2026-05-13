# SQS Queue for Group Chat Message Broadcasting
# Messages published to EventBridge are routed here for delivery to WebSocket connections

resource "aws_sqs_queue" "group_chat_messages" {
  name                      = "bubble-group-chat-messages-${var.environment}"
  message_retention_seconds = 1209600  # 14 days
  visibility_timeout_seconds = 300    # 5 minutes for Lambda processing
  
  tags = {
    Name        = "group-chat-messages"
    Environment = var.environment
    Purpose     = "Real-time group chat message broadcasting"
  }
}

# Dead Letter Queue for messages that fail processing
resource "aws_sqs_queue" "group_chat_messages_dlq" {
  name                      = "bubble-group-chat-messages-dlq-${var.environment}"
  message_retention_seconds = 1209600  # 14 days
  
  tags = {
    Name        = "group-chat-messages-dlq"
    Environment = var.environment
  }
}

# Queue policy allowing EventBridge to send messages
resource "aws_sqs_queue_policy" "group_chat_messages_policy" {
  queue_url = aws_sqs_queue.group_chat_messages.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "events.amazonaws.com"
        }
        Action   = "sqs:SendMessage"
        Resource = aws_sqs_queue.group_chat_messages.arn
        Condition = {
          ArnEquals = {
            "aws:SourceArn" = "arn:aws:events:${var.aws_region}:${var.account_id}:rule/bubble-group-chat-messages-${var.environment}"
          }
        }
      }
    ]
  })
}

# Outputs
output "sqs_group_chat_queue_url" {
  value       = aws_sqs_queue.group_chat_messages.url
  description = "SQS queue URL for group chat message broadcasting"
}

output "sqs_group_chat_queue_arn" {
  value       = aws_sqs_queue.group_chat_messages.arn
  description = "SQS queue ARN"
}

output "sqs_dlq_arn" {
  value       = aws_sqs_queue.group_chat_messages_dlq.arn
  description = "Dead Letter Queue ARN"
}
