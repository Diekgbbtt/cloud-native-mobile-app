output "newsletter_queue_url" {
  value = aws_sqs_queue.newsletter.url
}

output "events_notification_queue_url" {
  value = aws_sqs_queue.events_notification.url
}

output "newsletter_dlq_url" {
  value = aws_sqs_queue.newsletter_dlq.url
}

output "events_notification_dlq_url" {
  value = aws_sqs_queue.events_notification_dlq.url
}

output "chat_notification_queue_url" {
  value = aws_sqs_queue.chat_notification.url
}
