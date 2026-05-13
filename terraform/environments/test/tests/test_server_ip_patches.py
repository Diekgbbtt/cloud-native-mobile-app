"""
test_server_ip_patches.py
=========================
Structural assertions for the nine server-IP patches that distinguish the
test environment from dev.

These tests parse the raw .tf source files — no LocalStack, no terraform
plan, and no AWS credentials required.

Run:
    cd terraform/environments/test/tests
    python -m pytest test_server_ip_patches.py -v
"""

import re
import pathlib

TEST_DIR = pathlib.Path(__file__).parent
ENV_DIR = TEST_DIR.parent

MAIN_TF = (ENV_DIR / "main.tf").read_text()
SEED_TF = (ENV_DIR / "seed.tf").read_text()
FRONTEND_SYNC_TF = (ENV_DIR / "frontend_env_sync.tf").read_text()
VARIABLES_TF = (ENV_DIR / "variables.tf").read_text()


# ---------------------------------------------------------------------------
# RUN BLOCK 1: Variable definition
# ---------------------------------------------------------------------------

class TestVariableDefinition:
    """Patch prerequisite: server_public_ip must be declared as a required variable."""

    def test_server_public_ip_variable_exists(self):
        """
        ASSERT: variables.tf declares 'server_public_ip'.
        Expected: variable block present (source: variables.tf)
        """
        assert 'variable "server_public_ip"' in VARIABLES_TF, (
            "server_public_ip variable must be declared in variables.tf"
        )

    def test_server_public_ip_has_no_default(self):
        """
        ASSERT: server_public_ip has no default (required at runtime).
        Expected: no 'default' line inside the server_public_ip block.
        """
        # Extract the block content
        match = re.search(
            r'variable\s+"server_public_ip"\s*\{([^}]+)\}',
            VARIABLES_TF,
            re.DOTALL,
        )
        assert match, "server_public_ip variable block not found"
        block = match.group(1)
        assert "default" not in block, (
            "server_public_ip must not have a default — it must be supplied at "
            "apply-time so presigned URLs point to the correct server"
        )

    def test_server_public_ip_is_string_type(self):
        """
        ASSERT: server_public_ip is typed as string.
        Expected: type = string (source: variables.tf)
        """
        match = re.search(
            r'variable\s+"server_public_ip"\s*\{([^}]+)\}',
            VARIABLES_TF,
            re.DOTALL,
        )
        assert match, "server_public_ip variable block not found"
        block = match.group(1)
        assert 'type        = string' in block or 'type = string' in block, (
            "server_public_ip must be typed as string"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 2: Patch 1 — media_public_base_url uses server_public_ip
# ---------------------------------------------------------------------------

class TestPatch1MediaPublicBaseUrl:
    """
    Patch 1: media_public_base_url passed to media_storage module must use
    var.server_public_ip so mobile clients on the remote network reach
    LocalStack's S3 via the public IP, not localhost.
    """

    def test_media_storage_module_passes_server_public_ip_as_base_url(self):
        """
        ASSERT: media_storage module call sets media_public_base_url to
                'http://${var.server_public_ip}:4566'.
        Expected: literal string present in main.tf (source: Patch 1 comment)
        """
        assert 'media_public_base_url  = "http://${var.server_public_ip}:4566"' in MAIN_TF, (
            "Patch 1: media_public_base_url must be set to "
            "'http://${var.server_public_ip}:4566' in the media_storage module call"
        )

    def test_media_public_base_url_does_not_use_localhost(self):
        """
        ASSERT: media_public_base_url in the media_storage module call does NOT
                use 'localhost' or '127.0.0.1'.
        Expected: no localhost reference adjacent to media_public_base_url assignment.
        """
        # Extract only the media_storage module block
        match = re.search(
            r'module\s+"media_storage"\s*\{([^}]+)\}',
            MAIN_TF,
            re.DOTALL,
        )
        assert match, "media_storage module block not found"
        block = match.group(1)
        assert "localhost" not in block, (
            "Patch 1: media_public_base_url must not use localhost — "
            "remote clients cannot reach localhost"
        )
        assert "127.0.0.1" not in block, (
            "Patch 1: media_public_base_url must not use 127.0.0.1"
        )

    def test_media_public_base_url_output_uses_server_ip(self):
        """
        ASSERT: the top-level media_public_base_url output in main.tf delegates
                to module.media_storage.media_public_base_url (which is the
                server_public_ip-based URL).
        Expected: output block delegates to module (source: main.tf outputs section)
        """
        assert 'output "media_public_base_url"' in MAIN_TF, (
            "media_public_base_url output must be declared"
        )
        match = re.search(
            r'output\s+"media_public_base_url"\s*\{([^}]+)\}',
            MAIN_TF,
            re.DOTALL,
        )
        assert match, "media_public_base_url output block not found"
        block = match.group(1)
        assert "module.media_storage.media_public_base_url" in block, (
            "media_public_base_url output must delegate to module.media_storage.media_public_base_url"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 3: Patches 4/5/7/8 — S3_PUBLIC_ENDPOINT per microservice
# ---------------------------------------------------------------------------

class TestS3PublicEndpointPatches:
    """
    Patches 4, 5, 7, 8: S3_PUBLIC_ENDPOINT env var in user, event, dailypost,
    and chat microservice task definitions must use var.server_public_ip.
    """

    def _extract_service_block(self, service_name: str) -> str:
        match = re.search(
            rf'module\s+"microservice_{service_name}"\s*\{{(.+?)\n\}}',
            MAIN_TF,
            re.DOTALL,
        )
        assert match, f"microservice_{service_name} module block not found"
        return match.group(1)

    def test_user_s3_public_endpoint_uses_server_public_ip(self):
        """
        ASSERT (Patch 4): user microservice S3_PUBLIC_ENDPOINT uses server_public_ip.
        Expected: S3_PUBLIC_ENDPOINT = "http://${var.server_public_ip}:4566"
        """
        block = self._extract_service_block("user")
        assert 'S3_PUBLIC_ENDPOINT       = "http://${var.server_public_ip}:4566"' in block, (
            "Patch 4: user S3_PUBLIC_ENDPOINT must use var.server_public_ip"
        )

    def test_event_s3_public_endpoint_uses_server_public_ip(self):
        """
        ASSERT (Patch 5): event microservice S3_PUBLIC_ENDPOINT uses server_public_ip.
        Expected: S3_PUBLIC_ENDPOINT = "http://${var.server_public_ip}:4566"
        """
        block = self._extract_service_block("event")
        assert 'S3_PUBLIC_ENDPOINT    = "http://${var.server_public_ip}:4566"' in block, (
            "Patch 5: event S3_PUBLIC_ENDPOINT must use var.server_public_ip"
        )

    def test_dailypost_s3_public_endpoint_uses_server_public_ip(self):
        """
        ASSERT (Patch 7): dailypost microservice S3_PUBLIC_ENDPOINT uses server_public_ip.
        Expected: S3_PUBLIC_ENDPOINT = "http://${var.server_public_ip}:4566"
        """
        block = self._extract_service_block("dailypost")
        assert 'S3_PUBLIC_ENDPOINT     = "http://${var.server_public_ip}:4566"' in block, (
            "Patch 7: dailypost S3_PUBLIC_ENDPOINT must use var.server_public_ip"
        )

    def test_chat_s3_public_endpoint_uses_server_public_ip(self):
        """
        ASSERT (Patch 8): chat microservice S3_PUBLIC_ENDPOINT uses server_public_ip.
        Expected: S3_PUBLIC_ENDPOINT = "http://${var.server_public_ip}:4566"
        """
        block = self._extract_service_block("chat")
        assert 'S3_PUBLIC_ENDPOINT    = "http://${var.server_public_ip}:4566"' in block, (
            "Patch 8: chat S3_PUBLIC_ENDPOINT must use var.server_public_ip"
        )

    def test_no_localhost_in_s3_public_endpoints(self):
        """
        ASSERT: none of the S3_PUBLIC_ENDPOINT values use localhost.
        Expected: all four services use var.server_public_ip (source: patches 4,5,7,8)
        """
        for service in ("user", "event", "dailypost", "chat"):
            block = self._extract_service_block(service)
            # Only check the S3_PUBLIC_ENDPOINT line specifically
            for line in block.splitlines():
                if "S3_PUBLIC_ENDPOINT" in line:
                    assert "localhost" not in line, (
                        f"{service}: S3_PUBLIC_ENDPOINT must not use localhost"
                    )

    def test_social_service_has_no_s3_public_endpoint(self):
        """
        ASSERT: social microservice does not declare S3_PUBLIC_ENDPOINT
                (it has no S3 integration).
        Expected: S3_PUBLIC_ENDPOINT absent from social service block
        """
        block = self._extract_service_block("social")
        assert "S3_PUBLIC_ENDPOINT" not in block, (
            "social microservice must not have S3_PUBLIC_ENDPOINT — it has no S3 dependency"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 4: Patch 9 — SQS queue URL rewrite localhost→host.docker.internal
# ---------------------------------------------------------------------------

class TestPatch9SqsUrlRewrite:
    """
    Patch 6 (labelled Patch 6 in code): EVENTS_NOTIFICATION_QUEUE_URL in the
    event microservice must rewrite 'localhost' to 'host.docker.internal' so
    ECS containers (which do not have a localhost pointing to the host) can
    reach the SQS endpoint published by LocalStack.
    """

    def test_event_sqs_url_uses_replace_function(self):
        """
        ASSERT: event service EVENTS_NOTIFICATION_QUEUE_URL uses replace() to
                rewrite localhost → host.docker.internal.
        Expected: replace(module.notification_lambdas.events_notification_queue_url,
                          "localhost", "host.docker.internal")
                  (source: Patch 6 comment in main.tf)
        """
        match = re.search(
            r'module\s+"microservice_event"\s*\{(.+?)\n\}',
            MAIN_TF,
            re.DOTALL,
        )
        assert match, "microservice_event module block not found"
        block = match.group(1)
        assert 'replace(module.notification_lambdas.events_notification_queue_url' in block, (
            "Patch 6: EVENTS_NOTIFICATION_QUEUE_URL must use replace() to "
            "rewrite localhost to host.docker.internal"
        )
        assert '"localhost"' in block, (
            "Patch 6: replace() must target 'localhost' as the from-string"
        )
        assert '"host.docker.internal"' in block, (
            "Patch 6: replace() must substitute 'host.docker.internal'"
        )

    def test_event_sqs_endpoint_uses_host_docker_internal(self):
        """
        ASSERT: SQS_ENDPOINT in event service uses host.docker.internal.
        Expected: SQS_ENDPOINT = "http://host.docker.internal:4566"
        """
        match = re.search(
            r'module\s+"microservice_event"\s*\{(.+?)\n\}',
            MAIN_TF,
            re.DOTALL,
        )
        assert match, "microservice_event module block not found"
        block = match.group(1)
        assert 'SQS_ENDPOINT                  = "http://host.docker.internal:4566"' in block, (
            "event SQS_ENDPOINT must be http://host.docker.internal:4566"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 5: Patch 9 — WebSocket URL uses server_public_ip on port 4510
# ---------------------------------------------------------------------------

class TestPatch9WebsocketUrl:
    """
    Patch 9: websocket_url output must use var.server_public_ip on port 4510
    so frontend clients on remote devices connect to the correct WS endpoint.
    """

    def test_websocket_url_output_uses_server_public_ip(self):
        """
        ASSERT: websocket_url output embeds var.server_public_ip.
        Expected: ws://${var.server_public_ip}:4510/...
                  (source: Patch 9 comment in main.tf)
        """
        assert 'output "websocket_url"' in MAIN_TF, (
            "websocket_url output must be declared"
        )
        match = re.search(
            r'output\s+"websocket_url"\s*\{([^}]+)\}',
            MAIN_TF,
            re.DOTALL,
        )
        assert match, "websocket_url output block not found"
        block = match.group(1)
        assert "var.server_public_ip" in block, (
            "Patch 9: websocket_url must embed var.server_public_ip"
        )

    def test_websocket_url_output_uses_port_4510(self):
        """
        ASSERT: The 'value' line inside the websocket_url output block contains :4510.
        Expected: ws://${var.server_public_ip}:4510/... in the value assignment.
        Strategy: iterate lines, enter the websocket_url output block, find the value line.
        This avoids regex brace-counting issues with ${...} interpolations.
        """
        lines = MAIN_TF.splitlines()
        in_block = False
        found_value_line = None
        for line in lines:
            if 'output "websocket_url"' in line:
                in_block = True
                continue
            if in_block:
                stripped = line.strip()
                if stripped.startswith("value"):
                    found_value_line = stripped
                    break
                if stripped == "}":
                    break  # exited block without finding value

        assert found_value_line is not None, (
            "websocket_url output 'value' line not found in main.tf"
        )
        assert ":4510" in found_value_line, (
            f"Patch 9: websocket_url value must contain ':4510' (LocalStack WS port), "
            f"got: {found_value_line}"
        )

    def test_websocket_url_does_not_use_localhost(self):
        """
        ASSERT: websocket_url output does not use localhost.
        Expected: no localhost reference in websocket_url output value
        """
        match = re.search(
            r'output\s+"websocket_url"\s*\{([^}]+)\}',
            MAIN_TF,
            re.DOTALL,
        )
        assert match, "websocket_url output block not found"
        block = match.group(1)
        assert "localhost" not in block, (
            "Patch 9: websocket_url must not use localhost — remote clients cannot reach it"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 6: Patch 3 — Monitoring security settings
# ---------------------------------------------------------------------------

class TestPatch3MonitoringSettings:
    """
    Patch 3: When exposed on a public server, monitoring must bind to all
    interfaces (not 127.0.0.1) and Grafana anonymous access must be disabled.
    """

    def test_monitoring_binds_to_all_interfaces(self):
        """
        ASSERT: monitoring module bind_address = "0.0.0.0".
        Expected: bind_address = "0.0.0.0" (source: Patch 3 comment)
        """
        assert 'bind_address             = "0.0.0.0"' in MAIN_TF, (
            "Patch 3: monitoring bind_address must be '0.0.0.0' for public server deployment"
        )

    def test_grafana_anonymous_access_disabled(self):
        """
        ASSERT: monitoring module grafana_anonymous_access = "false".
        Expected: grafana_anonymous_access = "false" (source: Patch 3 comment)
        """
        assert 'grafana_anonymous_access = "false"' in MAIN_TF, (
            "Patch 3: grafana_anonymous_access must be 'false' — anonymous access "
            "is a security risk on a publicly exposed server"
        )

    def test_monitoring_module_is_present(self):
        """
        ASSERT: monitoring module block exists.
        Expected: module 'monitoring' declared in main.tf
        """
        assert 'module "monitoring"' in MAIN_TF, (
            "monitoring module must be declared"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 7: Seed.tf — seeding disabled on every apply (run_once = "true")
# ---------------------------------------------------------------------------

class TestSeedConfiguration:
    """
    The test environment disables timestamp()-driven re-seeding to avoid
    overwriting data between applies in a shared server context.
    """

    def test_seed_database_does_not_use_timestamp_trigger(self):
        """
        ASSERT: seed_database null_resource uses run_once = "true" not timestamp().
        Expected: run_once = "true" (source: seed.tf comment 'TEMPORARILY DISABLED')
        """
        assert 'run_once = "true"' in SEED_TF, (
            "seed_database trigger must use run_once = 'true' not timestamp() "
            "to prevent data wipe on every apply in the test environment"
        )

    def test_seed_database_does_not_use_timestamp(self):
        """
        ASSERT: seed_database trigger key=value pairs do not call timestamp().
        Comments inside the triggers block may mention 'timestamp()' for
        documentation — only the actual assignment lines are checked.
        Expected: no non-comment line containing timestamp() in the triggers block.
        """
        match = re.search(
            r'resource\s+"null_resource"\s+"seed_database"\s*\{(.+?)\n\}',
            SEED_TF,
            re.DOTALL,
        )
        assert match, "seed_database null_resource not found in seed.tf"
        block = match.group(1)
        triggers_match = re.search(r'triggers\s*=\s*\{([^}]+)\}', block)
        assert triggers_match, "triggers block not found in seed_database"
        triggers = triggers_match.group(1)
        # Filter out comment lines (lines starting with #) before checking
        non_comment_lines = [
            line for line in triggers.splitlines()
            if line.strip() and not line.strip().startswith("#")
        ]
        for line in non_comment_lines:
            assert "timestamp()" not in line, (
                f"seed_database trigger must not call timestamp() in test environment; "
                f"offending line: {line.strip()}"
            )

    def test_seed_cognito_does_not_use_timestamp(self):
        """
        ASSERT: seed_cognito_test_user null_resource trigger key=value pairs do
        not call timestamp(). Comments mentioning the word are excluded.
        Expected: run_once = "true" (source: seed.tf comment)
        """
        match = re.search(
            r'resource\s+"null_resource"\s+"seed_cognito_test_user"\s*\{(.+?)\n\}',
            SEED_TF,
            re.DOTALL,
        )
        assert match, "seed_cognito_test_user null_resource not found in seed.tf"
        block = match.group(1)
        triggers_match = re.search(r'triggers\s*=\s*\{([^}]+)\}', block)
        assert triggers_match, "triggers block not found in seed_cognito_test_user"
        triggers = triggers_match.group(1)
        non_comment_lines = [
            line for line in triggers.splitlines()
            if line.strip() and not line.strip().startswith("#")
        ]
        for line in non_comment_lines:
            assert "timestamp()" not in line, (
                f"seed_cognito_test_user trigger must not call timestamp(); "
                f"offending line: {line.strip()}"
            )

    def test_seed_tf_uses_server_public_ip_in_profile_pictures(self):
        """
        ASSERT: profile_picture_url in seed data uses var.server_public_ip.
        Expected: http://${var.server_public_ip}:4566/user-media/ prefix
        """
        assert "${var.server_public_ip}" in SEED_TF, (
            "seed.tf must embed var.server_public_ip in seeded profile_picture_url values "
            "so image URLs point to the correct server"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 8: Frontend env sync — server_public_ip wired into sync trigger
# ---------------------------------------------------------------------------

class TestFrontendEnvSyncWiring:
    """
    frontend_env_sync.tf must propagate server_public_ip through the sync
    trigger so the frontend .env.local is regenerated when the IP changes.
    """

    def test_sync_trigger_includes_server_public_ip(self):
        """
        ASSERT: sync_frontend_env null_resource triggers include server_public_ip.
        Expected: server_public_ip = var.server_public_ip in triggers block
        """
        assert "server_public_ip" in FRONTEND_SYNC_TF, (
            "frontend_env_sync.tf must include server_public_ip in sync triggers "
            "so .env.local is regenerated when the server IP changes"
        )

    def test_sync_provisioner_passes_frontend_host(self):
        """
        ASSERT: local-exec provisioner environment sets FRONTEND_HOST to var.server_public_ip.
        Expected: FRONTEND_HOST = var.server_public_ip (source: frontend_env_sync.tf)
        """
        assert "FRONTEND_HOST           = var.server_public_ip" in FRONTEND_SYNC_TF, (
            "FRONTEND_HOST must be set to var.server_public_ip so sync-frontend-env.sh "
            "writes the correct LAN/public IP into .env.local"
        )
