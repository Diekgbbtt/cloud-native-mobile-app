locals {
  policy_files = {
    user_read          = file("${path.module}/policies/user_read.cedar")
    user_mutation      = file("${path.module}/policies/user_mutation.cedar")
    event_read         = file("${path.module}/policies/event_read.cedar")
    event_mutation     = file("${path.module}/policies/event_mutation.cedar")
    dailypost_read     = file("${path.module}/policies/dailypost_read.cedar")
    dailypost_mutation = file("${path.module}/policies/dailypost_mutation.cedar")
    social             = file("${path.module}/policies/social.cedar")
    disabled_users     = file("${path.module}/policies/disabled_users.cedar")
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
