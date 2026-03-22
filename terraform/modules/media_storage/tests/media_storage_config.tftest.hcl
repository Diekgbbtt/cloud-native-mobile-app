# =============================================================================
# media_storage_config.tftest.hcl
#
# Terraform native tests for the media_storage module.
# Run via: terraform test  (from terraform/modules/media_storage/)
#
# Validates:
#   - Both buckets are created with the names from input variables.
#   - Public access block settings allow bucket policies (all block_ flags = false).
#   - CORS rules allow GET, PUT, HEAD with wildcard origin and expose ETag.
#   - Bucket policies grant anonymous s3:GetObject.
#   - Module outputs propagate the correct values.
# =============================================================================

variables {
  user_media_bucket  = "user-media"
  event_media_bucket = "event-media"
}

run "buckets_are_created_with_correct_names" {
  command = plan

  assert {
    condition     = aws_s3_bucket.user_media.bucket == var.user_media_bucket
    error_message = "user_media bucket name must match var.user_media_bucket"
  }

  assert {
    condition     = aws_s3_bucket.event_media.bucket == var.event_media_bucket
    error_message = "event_media bucket name must match var.event_media_bucket"
  }
}

run "public_access_blocks_allow_bucket_policies" {
  command = plan

  # All four block_* flags must be false to allow the public-read bucket policy
  assert {
    condition     = aws_s3_bucket_public_access_block.user_media.block_public_acls == false
    error_message = "user_media: block_public_acls must be false"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.user_media.block_public_policy == false
    error_message = "user_media: block_public_policy must be false"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.user_media.ignore_public_acls == false
    error_message = "user_media: ignore_public_acls must be false"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.user_media.restrict_public_buckets == false
    error_message = "user_media: restrict_public_buckets must be false"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.event_media.block_public_acls == false
    error_message = "event_media: block_public_acls must be false"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.event_media.block_public_policy == false
    error_message = "event_media: block_public_policy must be false"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.event_media.ignore_public_acls == false
    error_message = "event_media: ignore_public_acls must be false"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.event_media.restrict_public_buckets == false
    error_message = "event_media: restrict_public_buckets must be false"
  }
}

run "cors_rules_allow_required_methods" {
  command = plan

  # user-media: GET
  assert {
    condition = anytrue([
      for rule in aws_s3_bucket_cors_configuration.user_media.cors_rule :
      contains(rule.allowed_methods, "GET")
    ])
    error_message = "user_media CORS must allow GET"
  }

  # user-media: PUT
  assert {
    condition = anytrue([
      for rule in aws_s3_bucket_cors_configuration.user_media.cors_rule :
      contains(rule.allowed_methods, "PUT")
    ])
    error_message = "user_media CORS must allow PUT (presigned upload)"
  }

  # user-media: HEAD
  assert {
    condition = anytrue([
      for rule in aws_s3_bucket_cors_configuration.user_media.cors_rule :
      contains(rule.allowed_methods, "HEAD")
    ])
    error_message = "user_media CORS must allow HEAD"
  }

  # user-media: wildcard origin
  assert {
    condition = anytrue([
      for rule in aws_s3_bucket_cors_configuration.user_media.cors_rule :
      contains(rule.allowed_origins, "*")
    ])
    error_message = "user_media CORS must allow wildcard origin '*'"
  }

  # user-media: expose ETag
  assert {
    condition = anytrue([
      for rule in aws_s3_bucket_cors_configuration.user_media.cors_rule :
      contains(rule.expose_headers, "ETag")
    ])
    error_message = "user_media CORS must expose ETag header"
  }

  # event-media mirrors user-media
  assert {
    condition = anytrue([
      for rule in aws_s3_bucket_cors_configuration.event_media.cors_rule :
      contains(rule.allowed_methods, "GET")
    ])
    error_message = "event_media CORS must allow GET"
  }

  assert {
    condition = anytrue([
      for rule in aws_s3_bucket_cors_configuration.event_media.cors_rule :
      contains(rule.allowed_methods, "PUT")
    ])
    error_message = "event_media CORS must allow PUT (presigned upload)"
  }

  assert {
    condition = anytrue([
      for rule in aws_s3_bucket_cors_configuration.event_media.cors_rule :
      contains(rule.expose_headers, "ETag")
    ])
    error_message = "event_media CORS must expose ETag header"
  }
}

run "bucket_policies_grant_anonymous_get_object" {
  command = plan

  assert {
    condition     = can(jsondecode(aws_s3_bucket_policy.user_media_public_read.policy))
    error_message = "user_media_public_read policy must be valid JSON"
  }

  assert {
    condition = contains(
      jsondecode(aws_s3_bucket_policy.user_media_public_read.policy).Statement[0].Action,
      "s3:GetObject"
    )
    error_message = "user_media bucket policy must grant s3:GetObject"
  }

  assert {
    condition = (
      jsondecode(aws_s3_bucket_policy.user_media_public_read.policy).Statement[0].Principal == "*"
    )
    error_message = "user_media bucket policy must allow Principal '*' (anonymous public read)"
  }

  assert {
    condition = contains(
      jsondecode(aws_s3_bucket_policy.event_media_public_read.policy).Statement[0].Action,
      "s3:GetObject"
    )
    error_message = "event_media bucket policy must grant s3:GetObject"
  }

  assert {
    condition = (
      jsondecode(aws_s3_bucket_policy.event_media_public_read.policy).Statement[0].Principal == "*"
    )
    error_message = "event_media bucket policy must allow Principal '*'"
  }
}

run "module_outputs_propagate_correct_values" {
  command = plan

  assert {
    condition     = output.user_media_bucket == var.user_media_bucket
    error_message = "output.user_media_bucket must equal var.user_media_bucket"
  }

  assert {
    condition     = output.event_media_bucket == var.event_media_bucket
    error_message = "output.event_media_bucket must equal var.event_media_bucket"
  }

  assert {
    condition     = output.media_public_base_url == "http://localhost:4566"
    error_message = "output.media_public_base_url must be 'http://localhost:4566'"
  }
}
