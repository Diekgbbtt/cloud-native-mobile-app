variable "user_media_bucket" {
  description = "Bucket name for user profile photos"
  type        = string
}

variable "event_media_bucket" {
  description = "Bucket name for event photos"
  type        = string
}

variable "dailypost_media_bucket" {
  description = "Bucket name for daily post photos and videos"
  type        = string
}

variable "chat_media_bucket" {
  description = "Bucket name for chat media (voice notes, images, GIFs)"
  type        = string
}

variable "media_public_base_url" {
  description = "Fixed LocalStack edge endpoint used by frontend to access media"
  type        = string
  default     = "http://localhost:4566"
}