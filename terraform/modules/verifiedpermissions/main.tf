locals {
  policy_files = {
    user_read_own               = file("${path.module}/policies/user_read_own.cedar")
    user_read_public            = file("${path.module}/policies/user_read_public.cedar")
    user_read_friend            = file("${path.module}/policies/user_read_friend.cedar")
    user_mutation               = file("${path.module}/policies/user_mutation.cedar")
    event_create_permit         = file("${path.module}/policies/event_create_permit.cedar")
    event_create_forbid_global  = file("${path.module}/policies/event_create_forbid_global.cedar")
    event_create_forbid_normal  = file("${path.module}/policies/event_create_forbid_normal.cedar")
    event_update_delete_media   = file("${path.module}/policies/event_update_delete_media.cedar")
    event_rsvp                  = file("${path.module}/policies/event_rsvp.cedar")
    event_read_own              = file("${path.module}/policies/event_read_own.cedar")
    event_read_friend_circle    = file("${path.module}/policies/event_read_friend_circle.cedar")
    event_read_close_circle     = file("${path.module}/policies/event_read_close_circle.cedar")
    event_read_global           = file("${path.module}/policies/event_read_global.cedar")
    dailypost_read_own          = file("${path.module}/policies/dailypost_read_own.cedar")
    dailypost_read_user_own     = file("${path.module}/policies/dailypost_read_user_own.cedar")
    dailypost_read_public       = file("${path.module}/policies/dailypost_read_public.cedar")
    dailypost_read_friend       = file("${path.module}/policies/dailypost_read_friend.cedar")
    dailypost_mutation          = file("${path.module}/policies/dailypost_mutation.cedar")
    social                      = file("${path.module}/policies/social.cedar")
    disabled_users              = file("${path.module}/policies/disabled_users.cedar")
  }
}

resource "aws_verifiedpermissions_policy_store" "this" {
  validation_settings {
    mode = "OFF"
  }

  description = var.policy_store_description
}

resource "aws_verifiedpermissions_schema" "this" {
  policy_store_id = aws_verifiedpermissions_policy_store.this.policy_store_id

  definition {
    value = file("${path.module}/schema/cedar-schema.json")
  }
}

resource "aws_verifiedpermissions_policy" "static" {
  for_each = local.policy_files

  policy_store_id = aws_verifiedpermissions_policy_store.this.policy_store_id

  definition {
    static {
      statement = each.value
    }
  }

  depends_on = [aws_verifiedpermissions_schema.this]
}
