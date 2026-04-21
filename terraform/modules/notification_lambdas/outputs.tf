output "newsletter_queue_url" {
  value = aws_sqs_queue.newsletter.url
}

output "events_notification_queue_url" {
  value = aws_sqs_queue.events_notification.url
}
