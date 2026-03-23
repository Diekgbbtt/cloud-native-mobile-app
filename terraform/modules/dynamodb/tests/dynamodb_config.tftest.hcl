# =============================================================================
# dynamodb_config.tftest.hcl
#
# Terraform native tests for the dynamodb module.
# Run via: terraform test  (from terraform/modules/dynamodb/)
#
# Validates:
#   - All 6 required tables are declared in the module plan.
#   - Every table uses PK (hash) + SK (range) composite key schema.
#   - All tables use PAY_PER_REQUEST billing.
#   - Events table declares the EventScopeStartIndex GSI with correct keys.
# =============================================================================

run "all_six_tables_are_declared" {
  command = plan

  assert {
    condition     = aws_dynamodb_table.users.name == "Users"
    error_message = "Users table must be named exactly 'Users'"
  }

  assert {
    condition     = aws_dynamodb_table.social_graph.name == "SocialGraph"
    error_message = "SocialGraph table must be named exactly 'SocialGraph'"
  }

  assert {
    condition     = aws_dynamodb_table.events.name == "Events"
    error_message = "Events table must be named exactly 'Events'"
  }

  assert {
    condition     = aws_dynamodb_table.content.name == "Content"
    error_message = "Content table must be named exactly 'Content'"
  }

  assert {
    condition     = aws_dynamodb_table.chat.name == "Chat"
    error_message = "Chat table must be named exactly 'Chat'"
  }

  assert {
    condition     = aws_dynamodb_table.notifications.name == "Notifications"
    error_message = "Notifications table must be named exactly 'Notifications'"
  }
}

run "all_tables_use_pay_per_request_billing" {
  command = plan

  assert {
    condition     = aws_dynamodb_table.users.billing_mode == "PAY_PER_REQUEST"
    error_message = "Users table billing_mode must be PAY_PER_REQUEST"
  }

  assert {
    condition     = aws_dynamodb_table.social_graph.billing_mode == "PAY_PER_REQUEST"
    error_message = "SocialGraph table billing_mode must be PAY_PER_REQUEST"
  }

  assert {
    condition     = aws_dynamodb_table.events.billing_mode == "PAY_PER_REQUEST"
    error_message = "Events table billing_mode must be PAY_PER_REQUEST"
  }

  assert {
    condition     = aws_dynamodb_table.content.billing_mode == "PAY_PER_REQUEST"
    error_message = "Content table billing_mode must be PAY_PER_REQUEST"
  }

  assert {
    condition     = aws_dynamodb_table.chat.billing_mode == "PAY_PER_REQUEST"
    error_message = "Chat table billing_mode must be PAY_PER_REQUEST"
  }

  assert {
    condition     = aws_dynamodb_table.notifications.billing_mode == "PAY_PER_REQUEST"
    error_message = "Notifications table billing_mode must be PAY_PER_REQUEST"
  }
}

run "all_tables_have_pk_hash_key" {
  command = plan

  assert {
    condition     = aws_dynamodb_table.users.hash_key == "PK"
    error_message = "Users hash_key must be PK — single-table design contract"
  }

  assert {
    condition     = aws_dynamodb_table.social_graph.hash_key == "PK"
    error_message = "SocialGraph hash_key must be PK"
  }

  assert {
    condition     = aws_dynamodb_table.events.hash_key == "PK"
    error_message = "Events hash_key must be PK"
  }

  assert {
    condition     = aws_dynamodb_table.content.hash_key == "PK"
    error_message = "Content hash_key must be PK"
  }

  assert {
    condition     = aws_dynamodb_table.chat.hash_key == "PK"
    error_message = "Chat hash_key must be PK"
  }

  assert {
    condition     = aws_dynamodb_table.notifications.hash_key == "PK"
    error_message = "Notifications hash_key must be PK"
  }
}

run "all_tables_have_sk_range_key" {
  command = plan

  assert {
    condition     = aws_dynamodb_table.users.range_key == "SK"
    error_message = "Users range_key must be SK — single-table design contract"
  }

  assert {
    condition     = aws_dynamodb_table.social_graph.range_key == "SK"
    error_message = "SocialGraph range_key must be SK"
  }

  assert {
    condition     = aws_dynamodb_table.events.range_key == "SK"
    error_message = "Events range_key must be SK"
  }

  assert {
    condition     = aws_dynamodb_table.content.range_key == "SK"
    error_message = "Content range_key must be SK"
  }

  assert {
    condition     = aws_dynamodb_table.chat.range_key == "SK"
    error_message = "Chat range_key must be SK"
  }

  assert {
    condition     = aws_dynamodb_table.notifications.range_key == "SK"
    error_message = "Notifications range_key must be SK"
  }
}

run "events_table_has_event_scope_start_index_gsi" {
  command = plan

  # Exactly one GSI
  assert {
    condition     = length(aws_dynamodb_table.events.global_secondary_index) == 1
    error_message = "Events table must declare exactly 1 GSI (EventScopeStartIndex)"
  }

  # GSI name
  assert {
    condition = contains(
      [for gsi in aws_dynamodb_table.events.global_secondary_index : gsi.name],
      "EventScopeStartIndex"
    )
    error_message = "Events GSI must be named 'EventScopeStartIndex'"
  }

  # GSI hash key
  assert {
    condition = alltrue([
      for gsi in aws_dynamodb_table.events.global_secondary_index :
      gsi.hash_key == "event_scope"
      if gsi.name == "EventScopeStartIndex"
    ])
    error_message = "EventScopeStartIndex GSI hash_key must be 'event_scope'"
  }

  # GSI range key
  assert {
    condition = alltrue([
      for gsi in aws_dynamodb_table.events.global_secondary_index :
      gsi.range_key == "start_time"
      if gsi.name == "EventScopeStartIndex"
    ])
    error_message = "EventScopeStartIndex GSI range_key must be 'start_time'"
  }

  # GSI projection
  assert {
    condition = alltrue([
      for gsi in aws_dynamodb_table.events.global_secondary_index :
      gsi.projection_type == "ALL"
      if gsi.name == "EventScopeStartIndex"
    ])
    error_message = "EventScopeStartIndex GSI projection_type must be 'ALL'"
  }
}

run "other_tables_have_no_gsi" {
  command = plan

  assert {
    condition     = length(aws_dynamodb_table.users.global_secondary_index) == 0
    error_message = "Users table must not declare any GSI"
  }

  assert {
    condition     = length(aws_dynamodb_table.social_graph.global_secondary_index) == 0
    error_message = "SocialGraph table must not declare any GSI"
  }

  assert {
    condition     = length(aws_dynamodb_table.content.global_secondary_index) == 0
    error_message = "Content table must not declare any GSI"
  }

  assert {
    condition     = length(aws_dynamodb_table.chat.global_secondary_index) == 0
    error_message = "Chat table must not declare any GSI"
  }

  assert {
    condition     = length(aws_dynamodb_table.notifications.global_secondary_index) == 0
    error_message = "Notifications table must not declare any GSI"
  }
}
