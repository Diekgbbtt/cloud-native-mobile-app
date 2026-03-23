# =============================================================================
# config_validation.tftest.hcl
#
# Terraform native test file (.tftest.hcl format).
# Tests run via: terraform test -filter=tests/config_validation.tftest.hcl
#
# Scope: plan-time structural and configuration validation.
#   - Verifies the dev environment assembles a valid plan against LocalStack.
#   - Verifies all required outputs are declared.
#   - Verifies module variable wiring is correct.
#
# These tests do NOT require LocalStack to be running — they only call
# `terraform plan`. For full integration/deployment tests see run_tests.sh.
# =============================================================================

# ---------------------------------------------------------------------------
# Provider override: use LocalStack for all services.
# The real provider block in main.tf is sufficient; this is a passthrough.
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# RUN 1: Plan succeeds and all required outputs are present
# ---------------------------------------------------------------------------
run "plan_succeeds_and_outputs_are_declared" {
  command = plan

  # The plan must complete without error.
  # We assert on output declarations by checking they are accessible.
  assert {
    condition     = output.cognito_user_pool_id != null
    error_message = "cognito_user_pool_id output must be declared and non-null"
  }

  assert {
    condition     = output.cognito_client_id != null
    error_message = "cognito_client_id output must be declared and non-null"
  }

  assert {
    condition     = output.api_gateway_url != null
    error_message = "api_gateway_url output must be declared and non-null"
  }

  assert {
    condition     = output.cognito_domain != null
    error_message = "cognito_domain output must be declared and non-null"
  }

  assert {
    condition     = output.cognito_authorizer_id != null
    error_message = "cognito_authorizer_id output must be declared and non-null"
  }

  assert {
    condition     = output.media_public_base_url != null
    error_message = "media_public_base_url output must be declared and non-null"
  }

  assert {
    condition     = output.user_media_bucket != null
    error_message = "user_media_bucket output must be declared and non-null"
  }

  assert {
    condition     = output.event_media_bucket != null
    error_message = "event_media_bucket output must be declared and non-null"
  }

  assert {
    condition     = output.user_media_url_pattern != null
    error_message = "user_media_url_pattern output must be declared and non-null"
  }

  assert {
    condition     = output.event_media_url_pattern != null
    error_message = "event_media_url_pattern output must be declared and non-null"
  }
}

# ---------------------------------------------------------------------------
# RUN 2: S3 bucket name outputs match expected literal values
# (These are fixed names used by microservices as env vars — changing them
#  would break all service -> S3 wiring without a coordinated deploy.)
# ---------------------------------------------------------------------------
run "s3_bucket_name_outputs_match_expected_literals" {
  command = plan

  assert {
    condition     = output.user_media_bucket == "user-media"
    error_message = "user_media_bucket must be 'user-media' — microservice env var USER_MEDIA_BUCKET depends on this exact name"
  }

  assert {
    condition     = output.event_media_bucket == "event-media"
    error_message = "event_media_bucket must be 'event-media' — microservice env var EVENT_MEDIA_BUCKET depends on this exact name"
  }
}

# ---------------------------------------------------------------------------
# RUN 3: media_public_base_url is the LocalStack endpoint
# (This is hardcoded in microservice MEDIA_PUBLIC_BASE_URL env var and
#  used by user and event services to build public object URLs.)
# ---------------------------------------------------------------------------
run "media_public_base_url_is_localstack_endpoint" {
  command = plan

  assert {
    condition     = output.media_public_base_url == "http://localhost:4566"
    error_message = "media_public_base_url must be 'http://localhost:4566' — microservices use this to build public S3 URLs"
  }
}

# ---------------------------------------------------------------------------
# RUN 4: URL pattern outputs encode correct bucket names and separators
# ---------------------------------------------------------------------------
run "url_pattern_outputs_encode_correct_buckets" {
  command = plan

  assert {
    condition     = can(regex("user-media", output.user_media_url_pattern))
    error_message = "user_media_url_pattern must contain 'user-media'"
  }

  assert {
    condition     = can(regex("event-media", output.event_media_url_pattern))
    error_message = "event_media_url_pattern must contain 'event-media'"
  }

  assert {
    condition     = can(regex("http://localhost:4566", output.user_media_url_pattern))
    error_message = "user_media_url_pattern must start with LocalStack base URL"
  }

  assert {
    condition     = can(regex("http://localhost:4566", output.event_media_url_pattern))
    error_message = "event_media_url_pattern must start with LocalStack base URL"
  }
}

# ---------------------------------------------------------------------------
# RUN 5: api_gateway_url encodes the LocalStack execute-api hostname pattern
# (The module outputs a LocalStack-specific URL — not the AWS regional one.)
# ---------------------------------------------------------------------------
run "api_gateway_url_uses_localstack_routing" {
  command = plan

  assert {
    condition = (
      can(regex("localhost", output.api_gateway_url)) ||
      can(regex("localstack", output.api_gateway_url))
    )
    error_message = "api_gateway_url must resolve to a LocalStack address (localhost or localstack.cloud)"
  }

  assert {
    condition     = can(regex("/api$", output.api_gateway_url))
    error_message = "api_gateway_url must end with the stage name '/api' (default stage_name = 'api')"
  }
}
