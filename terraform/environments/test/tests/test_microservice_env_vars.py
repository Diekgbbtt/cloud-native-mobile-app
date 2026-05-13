"""
test_microservice_env_vars.py
==============================
Structural assertions that every ECS microservice task definition in the test
environment has the correct environment variables wired.

Key contracts asserted:
  - DYNAMODB_ENDPOINT uses host.docker.internal (not localhost)
  - S3_ENDPOINT / S3_PUBLIC_ENDPOINT correctly split: S3_ENDPOINT=host.docker.internal
    for direct calls; S3_PUBLIC_ENDPOINT uses var.server_public_ip for presigned URLs
  - Table name env vars match the DynamoDB table names defined by the dynamodb module
  - Bucket name env vars are wired from module.media_storage outputs (not hardcoded)
  - AVP (Amazon Verified Permissions) env vars are consistent across enabled services
  - Service-to-service URLs use host.docker.internal with the correct port

No LocalStack, no terraform plan, no AWS credentials required.

Run:
    cd terraform/environments/test/tests
    python -m pytest test_microservice_env_vars.py -v
"""

import re
import pathlib

ENV_DIR = pathlib.Path(__file__).parent.parent
MAIN_TF = (ENV_DIR / "main.tf").read_text()

# Expected DynamoDB table names (from dynamodb module defaults, consistent with CLAUDE.md)
EXPECTED_TABLES = {
    "Users": "USERS_TABLE",
    "SocialGraph": "SOCIAL_GRAPH_TABLE",
    "Content": "CONTENT_TABLE",
    "Events": "EVENTS_TABLE",
    "Chat": "CHAT_TABLE",
    "DailyPosts": "DAILY_POSTS_TABLE",
    "Newsletters": "NEWSLETTERS_TABLE",
}

INTERNAL_DYNAMODB_ENDPOINT = "http://host.docker.internal:4566"
INTERNAL_S3_ENDPOINT = "http://host.docker.internal:4566"


def _service_env_block(service_name: str) -> str:
    """Extract the environment = { ... } block for a given microservice module."""
    match = re.search(
        rf'module\s+"microservice_{re.escape(service_name)}"\s*\{{(.+?)\n\}}',
        MAIN_TF,
        re.DOTALL,
    )
    assert match, f"microservice_{service_name} module block not found in main.tf"
    outer = match.group(1)

    env_match = re.search(r'environment\s*=\s*\{(.+?)\n\s*\}', outer, re.DOTALL)
    assert env_match, f"environment block not found inside microservice_{service_name}"
    return env_match.group(1)


def _env_value(env_block: str, key: str) -> str | None:
    """Return the raw value string for a given env var key, or None if absent."""
    match = re.search(rf'{re.escape(key)}\s*=\s*"([^"]*)"', env_block)
    if match:
        return match.group(1)
    # Also catch interpolated values
    match = re.search(rf'{re.escape(key)}\s*=\s*(.+)', env_block)
    if match:
        return match.group(1).strip()
    return None


# ---------------------------------------------------------------------------
# RUN BLOCK 1: DYNAMODB_ENDPOINT is host.docker.internal for all services
# ---------------------------------------------------------------------------

class TestDynamoDbEndpoint:
    """
    All microservices that query DynamoDB must reach it via
    http://host.docker.internal:4566 — not localhost, which is invisible
    from inside an ECS container running on LocalStack.
    """

    SERVICES_WITH_DYNAMO = [
        "user", "feed", "newsletter", "event", "chat", "dailypost", "social"
    ]

    def _assert_dynamodb_endpoint(self, service: str):
        env = _service_env_block(service)
        value = _env_value(env, "DYNAMODB_ENDPOINT")
        assert value is not None, (
            f"{service}: DYNAMODB_ENDPOINT env var is missing"
        )
        assert "host.docker.internal" in value, (
            f"{service}: DYNAMODB_ENDPOINT must use host.docker.internal, got: {value}"
        )
        assert "localhost" not in value, (
            f"{service}: DYNAMODB_ENDPOINT must not use localhost"
        )

    def test_user_dynamodb_endpoint(self):
        self._assert_dynamodb_endpoint("user")

    def test_feed_dynamodb_endpoint(self):
        self._assert_dynamodb_endpoint("feed")

    def test_newsletter_dynamodb_endpoint(self):
        self._assert_dynamodb_endpoint("newsletter")

    def test_event_dynamodb_endpoint(self):
        self._assert_dynamodb_endpoint("event")

    def test_chat_dynamodb_endpoint(self):
        self._assert_dynamodb_endpoint("chat")

    def test_dailypost_dynamodb_endpoint(self):
        self._assert_dynamodb_endpoint("dailypost")

    def test_social_dynamodb_endpoint(self):
        self._assert_dynamodb_endpoint("social")

    def test_location_has_no_dynamodb_endpoint(self):
        """location service does not use DynamoDB — must not declare DYNAMODB_ENDPOINT."""
        env = _service_env_block("location")
        assert "DYNAMODB_ENDPOINT" not in env, (
            "location service must not declare DYNAMODB_ENDPOINT — it has no DynamoDB dependency"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 2: S3 endpoint split (internal vs public)
# ---------------------------------------------------------------------------

class TestS3EndpointSplit:
    """
    Services with S3 access must have two separate endpoint env vars:
      S3_ENDPOINT         = host.docker.internal (for direct service→S3 calls)
      S3_PUBLIC_ENDPOINT  = var.server_public_ip  (for presigned URL generation)
    """

    SERVICES_WITH_S3 = ["user", "event", "chat", "dailypost"]

    def _assert_s3_split(self, service: str):
        env = _service_env_block(service)

        s3_ep = _env_value(env, "S3_ENDPOINT")
        assert s3_ep is not None, f"{service}: S3_ENDPOINT is missing"
        assert "host.docker.internal" in s3_ep, (
            f"{service}: S3_ENDPOINT must use host.docker.internal for direct S3 access"
        )

        # S3_PUBLIC_ENDPOINT is an interpolated value, not a plain string
        assert "S3_PUBLIC_ENDPOINT" in env, (
            f"{service}: S3_PUBLIC_ENDPOINT env var is missing"
        )
        # Verify it references server_public_ip
        pub_line = next(
            (l for l in env.splitlines() if "S3_PUBLIC_ENDPOINT" in l), None
        )
        assert pub_line is not None
        assert "server_public_ip" in pub_line, (
            f"{service}: S3_PUBLIC_ENDPOINT must embed var.server_public_ip"
        )
        assert "localhost" not in pub_line, (
            f"{service}: S3_PUBLIC_ENDPOINT must not use localhost"
        )

    def test_user_s3_split(self):
        self._assert_s3_split("user")

    def test_event_s3_split(self):
        self._assert_s3_split("event")

    def test_chat_s3_split(self):
        self._assert_s3_split("chat")

    def test_dailypost_s3_split(self):
        self._assert_s3_split("dailypost")

    def test_feed_has_no_s3_endpoints(self):
        """feed service does not perform S3 operations — no S3_ENDPOINT expected."""
        env = _service_env_block("feed")
        assert "S3_ENDPOINT" not in env, (
            "feed service must not declare S3_ENDPOINT"
        )

    def test_newsletter_has_no_s3_endpoints(self):
        """newsletter service does not perform S3 operations."""
        env = _service_env_block("newsletter")
        assert "S3_ENDPOINT" not in env, (
            "newsletter service must not declare S3_ENDPOINT"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 3: Table name env vars use the correct DynamoDB table names
# ---------------------------------------------------------------------------

class TestTableNameEnvVars:
    """
    Table name env vars must match the exact names created by the dynamodb
    module, consistent with CLAUDE.md PK/SK schema documentation.
    """

    def test_user_service_users_table(self):
        env = _service_env_block("user")
        value = _env_value(env, "USERS_TABLE")
        assert value == "Users", (
            f"user: USERS_TABLE must be 'Users', got: {value}"
        )

    def test_user_service_chat_table(self):
        env = _service_env_block("user")
        value = _env_value(env, "CHAT_TABLE")
        assert value == "Chat", (
            f"user: CHAT_TABLE must be 'Chat', got: {value}"
        )

    def test_feed_service_content_table(self):
        env = _service_env_block("feed")
        value = _env_value(env, "CONTENT_TABLE")
        assert value == "Content", (
            f"feed: CONTENT_TABLE must be 'Content', got: {value}"
        )

    def test_feed_service_social_graph_table(self):
        env = _service_env_block("feed")
        value = _env_value(env, "SOCIAL_GRAPH_TABLE")
        assert value == "SocialGraph", (
            f"feed: SOCIAL_GRAPH_TABLE must be 'SocialGraph', got: {value}"
        )

    def test_feed_service_events_table(self):
        env = _service_env_block("feed")
        value = _env_value(env, "EVENTS_TABLE")
        assert value == "Events", (
            f"feed: EVENTS_TABLE must be 'Events', got: {value}"
        )

    def test_event_service_events_table(self):
        env = _service_env_block("event")
        value = _env_value(env, "EVENTS_TABLE")
        assert value == "Events", (
            f"event: EVENTS_TABLE must be 'Events', got: {value}"
        )

    def test_event_service_social_graph_table(self):
        env = _service_env_block("event")
        value = _env_value(env, "SOCIAL_GRAPH_TABLE")
        assert value == "SocialGraph", (
            f"event: SOCIAL_GRAPH_TABLE must be 'SocialGraph', got: {value}"
        )

    def test_chat_service_chat_table(self):
        env = _service_env_block("chat")
        value = _env_value(env, "CHAT_TABLE")
        assert value == "Chat", (
            f"chat: CHAT_TABLE must be 'Chat', got: {value}"
        )

    def test_newsletter_service_newsletters_table(self):
        env = _service_env_block("newsletter")
        value = _env_value(env, "NEWSLETTERS_TABLE")
        assert value == "Newsletters", (
            f"newsletter: NEWSLETTERS_TABLE must be 'Newsletters', got: {value}"
        )

    def test_social_service_social_graph_table(self):
        env = _service_env_block("social")
        value = _env_value(env, "SOCIAL_GRAPH_TABLE")
        assert value == "SocialGraph", (
            f"social: SOCIAL_GRAPH_TABLE must be 'SocialGraph', got: {value}"
        )

    def test_dailypost_service_daily_posts_table(self):
        env = _service_env_block("dailypost")
        value = _env_value(env, "DAILY_POSTS_TABLE")
        assert value == "DailyPosts", (
            f"dailypost: DAILY_POSTS_TABLE must be 'DailyPosts', got: {value}"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 4: Bucket name env vars come from module.media_storage
# ---------------------------------------------------------------------------

class TestBucketNameEnvVarWiring:
    """
    Bucket name env vars must reference module.media_storage outputs, not
    hardcoded strings. This ensures the single source of truth for bucket
    names is the media_storage module.
    """

    def _assert_bucket_from_module(self, service: str, env_var: str, expected_output: str):
        outer_match = re.search(
            rf'module\s+"microservice_{re.escape(service)}"\s*\{{(.+?)\n\}}',
            MAIN_TF,
            re.DOTALL,
        )
        assert outer_match, f"microservice_{service} block not found"
        outer = outer_match.group(1)
        line = next(
            (l for l in outer.splitlines() if env_var in l and "=" in l), None
        )
        assert line is not None, f"{service}: {env_var} line not found"
        assert expected_output in line, (
            f"{service}: {env_var} must reference {expected_output}, got: {line.strip()}"
        )

    def test_user_media_bucket_from_module(self):
        self._assert_bucket_from_module(
            "user", "USER_MEDIA_BUCKET", "module.media_storage.user_media_bucket"
        )

    def test_event_media_bucket_from_module(self):
        self._assert_bucket_from_module(
            "event", "EVENT_MEDIA_BUCKET", "module.media_storage.event_media_bucket"
        )

    def test_chat_media_bucket_from_module(self):
        self._assert_bucket_from_module(
            "chat", "CHAT_MEDIA_BUCKET", "module.media_storage.chat_media_bucket"
        )

    def test_dailypost_media_bucket_from_module(self):
        self._assert_bucket_from_module(
            "dailypost", "DAILYPOST_MEDIA_BUCKET", "module.media_storage.dailypost_media_bucket"
        )

    def test_media_public_base_url_from_module_for_user(self):
        self._assert_bucket_from_module(
            "user", "MEDIA_PUBLIC_BASE_URL", "module.media_storage.media_public_base_url"
        )

    def test_media_public_base_url_from_module_for_event(self):
        self._assert_bucket_from_module(
            "event", "MEDIA_PUBLIC_BASE_URL", "module.media_storage.media_public_base_url"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 5: AVP env vars consistent across enabled services
# ---------------------------------------------------------------------------

class TestAvpEnvVars:
    """
    Services with AVP_ENABLED=true must also declare AVP_POLICY_STORE_ID
    (wired from module.verifiedpermissions.policy_store_id) and
    AVP_ENDPOINT_URL pointing to host.docker.internal.
    """

    AVP_ENABLED_SERVICES = ["user", "event", "dailypost", "social"]
    AVP_DISABLED_SERVICES = ["feed"]

    def _assert_avp_enabled(self, service: str):
        env = _service_env_block(service)
        avp_enabled = _env_value(env, "AVP_ENABLED")
        assert avp_enabled == "true", (
            f"{service}: AVP_ENABLED must be 'true', got: {avp_enabled}"
        )
        assert "AVP_POLICY_STORE_ID" in env, (
            f"{service}: AVP_POLICY_STORE_ID must be present when AVP is enabled"
        )
        policy_line = next(
            (l for l in env.splitlines() if "AVP_POLICY_STORE_ID" in l), None
        )
        assert "module.verifiedpermissions.policy_store_id" in policy_line, (
            f"{service}: AVP_POLICY_STORE_ID must reference "
            "module.verifiedpermissions.policy_store_id"
        )
        avp_endpoint = _env_value(env, "AVP_ENDPOINT_URL")
        assert avp_endpoint is not None, (
            f"{service}: AVP_ENDPOINT_URL must be declared"
        )
        assert "host.docker.internal" in avp_endpoint, (
            f"{service}: AVP_ENDPOINT_URL must use host.docker.internal"
        )

    def test_user_avp_enabled(self):
        self._assert_avp_enabled("user")

    def test_event_avp_enabled(self):
        self._assert_avp_enabled("event")

    def test_dailypost_avp_enabled(self):
        self._assert_avp_enabled("dailypost")

    def test_social_avp_enabled(self):
        self._assert_avp_enabled("social")

    def test_feed_avp_disabled(self):
        env = _service_env_block("feed")
        avp_enabled = _env_value(env, "AVP_ENABLED")
        assert avp_enabled == "false", (
            f"feed: AVP_ENABLED must be 'false', got: {avp_enabled}"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 6: Service-to-service URLs use host.docker.internal + correct service ref
# ---------------------------------------------------------------------------

class TestServiceToServiceUrls:
    """
    Inter-service URLs wired into environment vars must use
    host.docker.internal:<port> — not localhost, which is inaccessible from
    inside ECS container network in LocalStack.

    Ports are referenced via HCL interpolation (e.g. ${local.microservices.dailypost.port})
    not as literal numbers — so we assert the correct local variable reference is used,
    not the numeric value (which would break if the local block is the authoritative
    source of truth and port numbers changed).
    """

    def _assert_service_url(
        self, consumer: str, env_var: str, target_service_name: str
    ):
        """
        Assert that env_var in consumer service:
        - is present
        - uses host.docker.internal
        - references local.microservices.<target_service_name>.port
          (the canonical port source)
        """
        env = _service_env_block(consumer)
        line = next(
            (l for l in env.splitlines() if env_var in l), None
        )
        assert line is not None, (
            f"{consumer}: {env_var} not found in environment block"
        )
        assert "host.docker.internal" in line, (
            f"{consumer}: {env_var} must use host.docker.internal, got: {line.strip()}"
        )
        assert "localhost" not in line, (
            f"{consumer}: {env_var} must not use localhost, got: {line.strip()}"
        )
        # Port must be sourced from the local.microservices map, not hardcoded
        assert f"local.microservices.{target_service_name}.port" in line, (
            f"{consumer}: {env_var} must reference "
            f"local.microservices.{target_service_name}.port, got: {line.strip()}"
        )

    def test_feed_dailypost_service_url(self):
        self._assert_service_url("feed", "DAILYPOST_SERVICE_URL", "dailypost")

    def test_newsletter_dailypost_service_url(self):
        self._assert_service_url("newsletter", "DAILYPOST_SERVICE_URL", "dailypost")

    def test_event_location_service_url(self):
        self._assert_service_url("event", "LOCATION_SERVICE_URL", "location")

    def test_dailypost_event_service_url(self):
        self._assert_service_url("dailypost", "EVENT_SERVICE_URL", "event")

    def test_dailypost_social_service_url(self):
        self._assert_service_url("dailypost", "SOCIAL_SERVICE_URL", "social")

    def test_dailypost_user_service_url(self):
        self._assert_service_url("dailypost", "USER_SERVICE_URL", "user")

    def test_social_user_service_url(self):
        self._assert_service_url("social", "USER_SERVICE_URL", "user")


# ---------------------------------------------------------------------------
# RUN BLOCK 7: AWS credential placeholder values are consistently set
# ---------------------------------------------------------------------------

class TestAwsCredentialPlaceholders:
    """
    All microservices must use the NO_CREDENTIALS_REQUIRED placeholder for
    AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY. Using any other value risks
    accidentally enabling real AWS credential resolution.
    """

    SERVICES_WITH_AWS_CREDS = [
        "user", "feed", "newsletter", "event", "chat", "dailypost", "social"
    ]

    def _assert_cred_placeholders(self, service: str):
        env = _service_env_block(service)
        ak = _env_value(env, "AWS_ACCESS_KEY_ID")
        sk = _env_value(env, "AWS_SECRET_ACCESS_KEY")
        assert ak == "NO_CREDENTIALS_REQUIRED", (
            f"{service}: AWS_ACCESS_KEY_ID must be 'NO_CREDENTIALS_REQUIRED', got: {ak}"
        )
        assert sk == "NO_CREDENTIALS_REQUIRED", (
            f"{service}: AWS_SECRET_ACCESS_KEY must be 'NO_CREDENTIALS_REQUIRED', got: {sk}"
        )

    def test_user_aws_placeholders(self):
        self._assert_cred_placeholders("user")

    def test_feed_aws_placeholders(self):
        self._assert_cred_placeholders("feed")

    def test_newsletter_aws_placeholders(self):
        self._assert_cred_placeholders("newsletter")

    def test_event_aws_placeholders(self):
        self._assert_cred_placeholders("event")

    def test_chat_aws_placeholders(self):
        self._assert_cred_placeholders("chat")

    def test_dailypost_aws_placeholders(self):
        self._assert_cred_placeholders("dailypost")

    def test_social_aws_placeholders(self):
        self._assert_cred_placeholders("social")

    def test_aws_region_is_eu_west_3_for_all_services(self):
        """All services must use eu-west-3 to match the provider configuration."""
        for service in self.SERVICES_WITH_AWS_CREDS:
            env = _service_env_block(service)
            region = _env_value(env, "AWS_REGION")
            assert region == "eu-west-3", (
                f"{service}: AWS_REGION must be 'eu-west-3', got: {region}"
            )
