# =====================================================
# DYNAMODB TABLES MODULE
# 
# Creates DynamoDB tables for user profiles and data.
# =====================================================

# ---------------------------------------------------------------------------
# Users Table
# ---------------------------------------------------------------------------
resource "aws_dynamodb_table" "users" {
  name           = var.users_table_name
  billing_mode   = "PAY_PER_REQUEST"  # On-demand billing for dev/test
  hash_key       = "PK"
  range_key      = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  # GSI for email lookups (email as partition key, PK as sort key)
  global_secondary_index {
    name            = "EmailIndex"
    hash_key        = "email"
    range_key       = "PK"
    projection_type = "ALL"
  }

  attribute {
    name = "email"
    type = "S"
  }

  # GSI for google_sub lookups (for OAuth user linking)
  global_secondary_index {
    name            = "GoogleSubIndex"
    hash_key        = "google_sub"
    range_key       = "PK"
    projection_type = "ALL"
  }

  attribute {
    name = "google_sub"
    type = "S"
  }

  tags = {
    Name = var.users_table_name
  }
}

# Wait a bit for table to be created (LocalStack may need time)
resource "null_resource" "wait_for_users_table" {
  depends_on = [aws_dynamodb_table.users]

  provisioner "local-exec" {
    command = "sleep 2"
  }
}
