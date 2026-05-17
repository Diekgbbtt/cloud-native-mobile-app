output "user_media_bucket" {
  description = "Bucket name for user media"
  value       = aws_s3_bucket.user_media.bucket
}

output "event_media_bucket" {
  description = "Bucket name for event media"
  value       = aws_s3_bucket.event_media.bucket
}

output "dailypost_media_bucket" {
  description = "Bucket name for daily post media"
  value       = aws_s3_bucket.dailypost_media.bucket
}

output "chat_media_bucket" {
  description = "Bucket name for chat media (voice notes, images)"
  value       = aws_s3_bucket.chat_media.bucket
}

output "media_public_base_url" {
  description = "Fixed base URL for direct media access"
  value       = var.media_public_base_url
}