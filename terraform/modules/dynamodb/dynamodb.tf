resource "aws_dynamodb_table" "users" {
  name         = "Users"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "PK"
  range_key = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  global_secondary_index {
    name            = "SKIndex"
    hash_key        = "SK"
    projection_type = "ALL"
  }

  point_in_time_recovery { enabled = true }
}
resource "aws_dynamodb_table" "social_graph" {
  name         = "SocialGraph"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "PK"
  range_key = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  point_in_time_recovery { enabled = true }
}
resource "aws_dynamodb_table" "events" {
  name         = "Events"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "PK"
  range_key = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  attribute {
    name = "event_scope"
    type = "S"
  }

  attribute {
    name = "start_time"
    type = "S"
  }

  attribute {
    name = "created_by"
    type = "S"
  }

  attribute {
    name = "geohash5"
    type = "S"
  }

  attribute {
    name = "is_global"
    type = "S"
  }

  global_secondary_index {
    name            = "GlobalEventsTimeIndex"
    hash_key        = "is_global"
    range_key       = "start_time"
    projection_type = "ALL"
  }

  global_secondary_index {
    name            = "EventScopeStartIndex"
    hash_key        = "event_scope"
    range_key       = "start_time"
    projection_type = "ALL"
  }

  global_secondary_index {
    name            = "CreatedByTimeIndex"
    hash_key        = "created_by"
    range_key       = "start_time"
    projection_type = "ALL"
  }

  global_secondary_index {
    name            = "EventGeohashIndex"
    hash_key        = "geohash5"
    range_key       = "start_time"
    projection_type = "ALL"
  }

  point_in_time_recovery { enabled = true }
}

resource "aws_dynamodb_table" "newsletters" {
  name         = "Newsletters"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "PK"
  range_key = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }

  point_in_time_recovery { enabled = true }
}
resource "aws_dynamodb_table" "content" {
  name         = "Content"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "PK"
  range_key = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  point_in_time_recovery { enabled = true }
}
resource "aws_dynamodb_table" "chat" {
  name         = "Chat"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "PK"
  range_key = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  point_in_time_recovery { enabled = true }
}
resource "aws_dynamodb_table" "daily_posts" {
  name         = "DailyPosts"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "PK"
  range_key = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }

  point_in_time_recovery { enabled = true }
}

resource "aws_dynamodb_table" "notifications" {
  name         = "Notifications"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "PK"
  range_key = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  point_in_time_recovery { enabled = true }
}

resource "aws_dynamodb_table" "connections" {
  name         = "Connections"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "PK"
  range_key = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  ttl {
    attribute_name = "ttl"
    enabled        = true
  }

  global_secondary_index {
    name            = "UserConnectionsIndex"
    hash_key        = "SK"
    projection_type = "ALL"
  }

  point_in_time_recovery { enabled = true }
}

# =====================================================
# E2EE Chat Tables
# =====================================================

resource "aws_dynamodb_table" "chats" {
  name         = "Chats"
  billing_mode = "PAY_PER_REQUEST"

  hash_key = "chat_id"

  attribute {
    name = "chat_id"
    type = "S"
  }

  attribute {
    name = "created_at"
    type = "S"
  }

  attribute {
    name = "event_id"
    type = "S"
  }

  global_secondary_index {
    name            = "EventIdIndex"
    hash_key        = "event_id"
    projection_type = "ALL"
  }

  global_secondary_index {
    name            = "CreatedAtIndex"
    hash_key        = "chat_id"
    range_key       = "created_at"
    projection_type = "ALL"
  }

  point_in_time_recovery { enabled = true }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_dynamodb_table" "messages" {
  name         = "Messages"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "chat_id"
  range_key = "message_id"

  attribute {
    name = "chat_id"
    type = "S"
  }

  attribute {
    name = "message_id"
    type = "S"
  }

  attribute {
    name = "sender_id"
    type = "S"
  }

  global_secondary_index {
    name            = "SenderIdIndex"
    hash_key        = "sender_id"
    range_key       = "message_id"
    projection_type = "ALL"
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }

  point_in_time_recovery { enabled = true }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_dynamodb_table" "verification_codes" {
  name         = "VerificationCodes"
  billing_mode = "PAY_PER_REQUEST"

  hash_key = "username"

  attribute {
    name = "username"
    type = "S"
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }
}

resource "aws_dynamodb_table" "affinity_tracker" {
  name         = "AffinityTracker"
  billing_mode = "PAY_PER_REQUEST"

  hash_key  = "user_a"
  range_key = "user_b"

  attribute {
    name = "user_a"
    type = "S"
  }

  attribute {
    name = "user_b"
    type = "S"
  }

  attribute {
    name = "last_interaction"
    type = "S"
  }

  global_secondary_index {
    name            = "LastInteractionIndex"
    hash_key        = "user_a"
    range_key       = "last_interaction"
    projection_type = "ALL"
  }

  point_in_time_recovery { enabled = true }
}
output "connections_table_arn" {
  value = aws_dynamodb_table.connections.arn
}
