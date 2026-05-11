terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

resource "aws_s3_bucket" "user_media" {
  bucket = var.user_media_bucket
}

resource "aws_s3_bucket" "event_media" {
  bucket = var.event_media_bucket
}

resource "aws_s3_bucket" "dailypost_media" {
  bucket = var.dailypost_media_bucket
}

resource "aws_s3_bucket" "chat_media" {
  bucket = var.chat_media_bucket
}

resource "aws_s3_bucket_public_access_block" "chat_media" {
  bucket = aws_s3_bucket.chat_media.id

  block_public_acls       = false
  block_public_policy     = false
  ignore_public_acls      = false
  restrict_public_buckets = false
}

resource "aws_s3_bucket_cors_configuration" "chat_media" {
  bucket = aws_s3_bucket.chat_media.id

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "PUT", "HEAD"]
    allowed_origins = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

resource "aws_s3_bucket_policy" "chat_media_public_read" {
  bucket = aws_s3_bucket.chat_media.id

  depends_on = [aws_s3_bucket_public_access_block.chat_media]

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "PublicReadObjects"
        Effect    = "Allow"
        Principal = "*"
        Action    = ["s3:GetObject"]
        Resource  = "${aws_s3_bucket.chat_media.arn}/*"
      }
    ]
  })
}

resource "aws_s3_bucket_public_access_block" "dailypost_media" {
  bucket = aws_s3_bucket.dailypost_media.id

  block_public_acls       = false
  block_public_policy     = false
  ignore_public_acls      = false
  restrict_public_buckets = false
}

resource "aws_s3_bucket_cors_configuration" "dailypost_media" {
  bucket = aws_s3_bucket.dailypost_media.id

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "PUT", "HEAD"]
    allowed_origins = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

resource "aws_s3_bucket_policy" "dailypost_media_public_read" {
  bucket = aws_s3_bucket.dailypost_media.id

  depends_on = [aws_s3_bucket_public_access_block.dailypost_media]

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "PublicReadObjects"
        Effect    = "Allow"
        Principal = "*"
        Action    = ["s3:GetObject"]
        Resource  = "${aws_s3_bucket.dailypost_media.arn}/*"
      }
    ]
  })
}

resource "aws_s3_bucket_public_access_block" "user_media" {
  bucket = aws_s3_bucket.user_media.id

  block_public_acls       = false
  block_public_policy     = false
  ignore_public_acls      = false
  restrict_public_buckets = false
}

resource "aws_s3_bucket_public_access_block" "event_media" {
  bucket = aws_s3_bucket.event_media.id

  block_public_acls       = false
  block_public_policy     = false
  ignore_public_acls      = false
  restrict_public_buckets = false
}

resource "aws_s3_bucket_cors_configuration" "user_media" {
  bucket = aws_s3_bucket.user_media.id

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "PUT", "HEAD"]
    allowed_origins = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

resource "aws_s3_bucket_cors_configuration" "event_media" {
  bucket = aws_s3_bucket.event_media.id

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "PUT", "HEAD"]
    allowed_origins = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

resource "aws_s3_bucket_policy" "user_media_public_read" {
  bucket = aws_s3_bucket.user_media.id

  depends_on = [aws_s3_bucket_public_access_block.user_media]

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "PublicReadObjects"
        Effect    = "Allow"
        Principal = "*"
        Action    = ["s3:GetObject"]
        Resource  = "${aws_s3_bucket.user_media.arn}/*"
      }
    ]
  })
}

resource "aws_s3_bucket_policy" "event_media_public_read" {
  bucket = aws_s3_bucket.event_media.id

  depends_on = [aws_s3_bucket_public_access_block.event_media]

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "PublicReadObjects"
        Effect    = "Allow"
        Principal = "*"
        Action    = ["s3:GetObject"]
        Resource  = "${aws_s3_bucket.event_media.arn}/*"
      }
    ]
  })
}