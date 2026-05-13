"""
test_output_wiring.py
=====================
Structural assertions that every output declared in the test environment's
main.tf is:

  1. Present (not silently dropped).
  2. Wired to the correct module source (delegation chain is intact).
  3. Where the value is deterministic at config-parse time (e.g. string
     interpolations involving var.server_public_ip), the shape of the value
     expression is correct.

No LocalStack, no terraform plan, no AWS credentials required.

Run:
    cd terraform/environments/test/tests
    python -m pytest test_output_wiring.py -v
"""

import re
import pathlib

ENV_DIR = pathlib.Path(__file__).parent.parent
MAIN_TF = (ENV_DIR / "main.tf").read_text()

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _output_value_line(name: str) -> str:
    """
    Return the 'value = ...' line from an output block by scanning lines.
    Avoids regex brace-counting issues with ${...} interpolations.
    """
    lines = MAIN_TF.splitlines()
    in_block = False
    for line in lines:
        if f'output "{name}"' in line:
            in_block = True
            continue
        if in_block:
            stripped = line.strip()
            if stripped.startswith("value"):
                return stripped
            if stripped == "}":
                break
    raise AssertionError(f"output '{name}' value line not found in main.tf")


def _output_block(name: str) -> str:
    """
    Extract the body of an output block by name using line scanning.
    Accumulates lines between the opening { and the closing } at indent level 0.
    """
    lines = MAIN_TF.splitlines()
    in_block = False
    depth = 0
    body_lines = []
    for line in lines:
        if not in_block:
            if f'output "{name}"' in line:
                in_block = True
                depth = 1
                continue
        else:
            depth += line.count("{") - line.count("}")
            if depth <= 0:
                break
            body_lines.append(line)
    assert body_lines, f"output '{name}' not found in main.tf"
    return "\n".join(body_lines)


EXPECTED_OUTPUTS = [
    "cognito_user_pool_id",
    "cognito_client_id",
    "api_gateway_url",
    "api_gateway_id",
    "cognito_domain",
    "cognito_authorizer_id",
    "media_public_base_url",
    "user_media_bucket",
    "event_media_bucket",
    "user_media_url_pattern",
    "event_media_url_pattern",
    "dailypost_media_bucket",
    "dailypost_media_url_pattern",
    "ws_api_id",
    "websocket_url",
    "prometheus_url",
    "grafana_url",
    "cadvisor_url",
]


# ---------------------------------------------------------------------------
# RUN BLOCK 1: All required outputs are declared
# ---------------------------------------------------------------------------

class TestAllOutputsDeclared:
    """Every output that the test environment must expose is declared."""

    def test_cognito_user_pool_id_declared(self):
        assert 'output "cognito_user_pool_id"' in MAIN_TF

    def test_cognito_client_id_declared(self):
        assert 'output "cognito_client_id"' in MAIN_TF

    def test_api_gateway_url_declared(self):
        assert 'output "api_gateway_url"' in MAIN_TF

    def test_api_gateway_id_declared(self):
        assert 'output "api_gateway_id"' in MAIN_TF

    def test_cognito_domain_declared(self):
        assert 'output "cognito_domain"' in MAIN_TF

    def test_cognito_authorizer_id_declared(self):
        assert 'output "cognito_authorizer_id"' in MAIN_TF

    def test_media_public_base_url_declared(self):
        assert 'output "media_public_base_url"' in MAIN_TF

    def test_user_media_bucket_declared(self):
        assert 'output "user_media_bucket"' in MAIN_TF

    def test_event_media_bucket_declared(self):
        assert 'output "event_media_bucket"' in MAIN_TF

    def test_user_media_url_pattern_declared(self):
        assert 'output "user_media_url_pattern"' in MAIN_TF

    def test_event_media_url_pattern_declared(self):
        assert 'output "event_media_url_pattern"' in MAIN_TF

    def test_dailypost_media_bucket_declared(self):
        assert 'output "dailypost_media_bucket"' in MAIN_TF

    def test_dailypost_media_url_pattern_declared(self):
        assert 'output "dailypost_media_url_pattern"' in MAIN_TF

    def test_ws_api_id_declared(self):
        assert 'output "ws_api_id"' in MAIN_TF

    def test_websocket_url_declared(self):
        assert 'output "websocket_url"' in MAIN_TF

    def test_prometheus_url_declared(self):
        assert 'output "prometheus_url"' in MAIN_TF

    def test_grafana_url_declared(self):
        assert 'output "grafana_url"' in MAIN_TF

    def test_cadvisor_url_declared(self):
        assert 'output "cadvisor_url"' in MAIN_TF

    def test_output_count_not_less_than_expected(self):
        """Guard against accidentally removing outputs."""
        declared = set(re.findall(r'output\s+"([^"]+)"', MAIN_TF))
        missing = [o for o in EXPECTED_OUTPUTS if o not in declared]
        assert not missing, (
            f"The following expected outputs are missing from main.tf: {missing}"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 2: Cognito outputs delegate to module.cognito
# ---------------------------------------------------------------------------

class TestCognitoOutputWiring:
    """Cognito outputs must delegate to module.cognito.*."""

    def test_cognito_user_pool_id_delegates_to_module(self):
        block = _output_block("cognito_user_pool_id")
        assert "module.cognito.cognito_user_pool_id" in block, (
            "cognito_user_pool_id must delegate to module.cognito.cognito_user_pool_id"
        )

    def test_cognito_client_id_delegates_to_module(self):
        block = _output_block("cognito_client_id")
        assert "module.cognito.cognito_client_id" in block, (
            "cognito_client_id must delegate to module.cognito.cognito_client_id"
        )

    def test_cognito_domain_delegates_to_module(self):
        block = _output_block("cognito_domain")
        assert "module.cognito.cognito_domain" in block, (
            "cognito_domain must delegate to module.cognito.cognito_domain"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 3: API Gateway outputs delegate to module.apigateway
# ---------------------------------------------------------------------------

class TestApiGatewayOutputWiring:
    """API Gateway outputs must delegate to module.apigateway.*."""

    def test_api_gateway_url_delegates_to_module(self):
        block = _output_block("api_gateway_url")
        assert "module.apigateway.api_gateway_url" in block, (
            "api_gateway_url must delegate to module.apigateway.api_gateway_url"
        )

    def test_api_gateway_id_delegates_to_module(self):
        block = _output_block("api_gateway_id")
        assert "module.apigateway.rest_api_id" in block, (
            "api_gateway_id must delegate to module.apigateway.rest_api_id"
        )

    def test_cognito_authorizer_id_delegates_to_apigateway_module(self):
        block = _output_block("cognito_authorizer_id")
        assert "module.apigateway.cognito_authorizer_id" in block, (
            "cognito_authorizer_id must delegate to module.apigateway.cognito_authorizer_id"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 4: Media storage outputs delegate to module.media_storage
# ---------------------------------------------------------------------------

class TestMediaStorageOutputWiring:
    """Media storage outputs must delegate to module.media_storage.*."""

    def test_user_media_bucket_delegates_to_module(self):
        block = _output_block("user_media_bucket")
        assert "module.media_storage.user_media_bucket" in block, (
            "user_media_bucket must delegate to module.media_storage.user_media_bucket"
        )

    def test_event_media_bucket_delegates_to_module(self):
        block = _output_block("event_media_bucket")
        assert "module.media_storage.event_media_bucket" in block, (
            "event_media_bucket must delegate to module.media_storage.event_media_bucket"
        )

    def test_dailypost_media_bucket_delegates_to_module(self):
        block = _output_block("dailypost_media_bucket")
        assert "module.media_storage.dailypost_media_bucket" in block, (
            "dailypost_media_bucket must delegate to module.media_storage.dailypost_media_bucket"
        )

    def test_media_public_base_url_delegates_to_module(self):
        block = _output_block("media_public_base_url")
        assert "module.media_storage.media_public_base_url" in block, (
            "media_public_base_url must delegate to module.media_storage.media_public_base_url"
        )

    def test_user_media_url_pattern_contains_base_and_bucket(self):
        """
        URL pattern outputs interpolate the base URL and bucket name together.
        Both references must be present. Use value-line scanning to avoid
        regex ${} brace issues.
        """
        line = _output_value_line("user_media_url_pattern")
        assert "module.media_storage.media_public_base_url" in line, (
            f"user_media_url_pattern must embed media_public_base_url; got: {line}"
        )
        assert "module.media_storage.user_media_bucket" in line, (
            f"user_media_url_pattern must embed user_media_bucket; got: {line}"
        )

    def test_event_media_url_pattern_contains_base_and_bucket(self):
        line = _output_value_line("event_media_url_pattern")
        assert "module.media_storage.media_public_base_url" in line, (
            f"event_media_url_pattern must embed media_public_base_url; got: {line}"
        )
        assert "module.media_storage.event_media_bucket" in line, (
            f"event_media_url_pattern must embed event_media_bucket; got: {line}"
        )

    def test_dailypost_media_url_pattern_contains_base_and_bucket(self):
        line = _output_value_line("dailypost_media_url_pattern")
        assert "module.media_storage.media_public_base_url" in line, (
            f"dailypost_media_url_pattern must embed media_public_base_url; got: {line}"
        )
        assert "module.media_storage.dailypost_media_bucket" in line, (
            f"dailypost_media_url_pattern must embed dailypost_media_bucket; got: {line}"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 5: WebSocket outputs
# ---------------------------------------------------------------------------

class TestWebSocketOutputWiring:
    """WebSocket outputs must be correctly wired."""

    def test_ws_api_id_delegates_to_websocket_api_module(self):
        block = _output_block("ws_api_id")
        assert "module.websocket_api.ws_api_id" in block, (
            "ws_api_id must delegate to module.websocket_api.ws_api_id"
        )

    def test_websocket_url_embeds_ws_api_id_from_module(self):
        line = _output_value_line("websocket_url")
        assert "module.websocket_api.ws_api_id" in line, (
            f"websocket_url must embed module.websocket_api.ws_api_id; got: {line}"
        )

    def test_websocket_url_uses_ws_scheme(self):
        line = _output_value_line("websocket_url")
        assert "ws://" in line, (
            f"websocket_url must use the ws:// scheme; got: {line}"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 6: Monitoring outputs delegate to module.monitoring
# ---------------------------------------------------------------------------

class TestMonitoringOutputWiring:
    """Monitoring outputs must delegate to module.monitoring.*."""

    def test_prometheus_url_delegates_to_module(self):
        block = _output_block("prometheus_url")
        assert "module.monitoring.prometheus_url" in block, (
            "prometheus_url must delegate to module.monitoring.prometheus_url"
        )

    def test_grafana_url_delegates_to_module(self):
        block = _output_block("grafana_url")
        assert "module.monitoring.grafana_url" in block, (
            "grafana_url must delegate to module.monitoring.grafana_url"
        )

    def test_cadvisor_url_delegates_to_module(self):
        block = _output_block("cadvisor_url")
        assert "module.monitoring.cadvisor_url" in block, (
            "cadvisor_url must delegate to module.monitoring.cadvisor_url"
        )


# ---------------------------------------------------------------------------
# RUN BLOCK 7: Cross-module wiring for notification_lambdas and apigateway
# ---------------------------------------------------------------------------

class TestCrossModuleWiring:
    """
    The notification_lambdas module consumes outputs from apigateway and
    websocket_api — verify those wiring references are intact in main.tf.
    """

    def _notification_lambdas_block(self) -> str:
        match = re.search(
            r'module\s+"notification_lambdas"\s*\{(.+?)\n\}',
            MAIN_TF,
            re.DOTALL,
        )
        assert match, "notification_lambdas module block not found"
        return match.group(1)

    def test_notification_lambdas_receives_rest_api_id(self):
        block = self._notification_lambdas_block()
        assert "rest_api_id           = module.apigateway.rest_api_id" in block, (
            "notification_lambdas must receive rest_api_id from module.apigateway"
        )

    def test_notification_lambdas_receives_root_resource_id(self):
        block = self._notification_lambdas_block()
        assert "root_resource_id      = module.apigateway.root_resource_id" in block, (
            "notification_lambdas must receive root_resource_id from module.apigateway"
        )

    def test_notification_lambdas_receives_cognito_authorizer_id(self):
        block = self._notification_lambdas_block()
        assert "cognito_authorizer_id = module.apigateway.cognito_authorizer_id" in block, (
            "notification_lambdas must receive cognito_authorizer_id from module.apigateway"
        )

    def test_notification_lambdas_ws_url_uses_host_docker_internal(self):
        """
        The ws_url passed to notification_lambdas must use host.docker.internal
        so Lambda containers (running inside LocalStack) can reach the WS server.
        This is distinct from Patch 9 (the frontend-facing URL uses server_public_ip).
        """
        block = self._notification_lambdas_block()
        ws_url_line = next(
            (line for line in block.splitlines() if "ws_url" in line and "execute-api" in line),
            None,
        )
        assert ws_url_line is not None, "ws_url line not found in notification_lambdas block"
        assert "host.docker.internal" in ws_url_line, (
            "notification_lambdas ws_url must use host.docker.internal — "
            "Lambda containers cannot reach localhost or the server public IP"
        )

    def test_google_auth_lambda_receives_cognito_outputs(self):
        match = re.search(
            r'module\s+"google_auth_lambda"\s*\{(.+?)\n\}',
            MAIN_TF,
            re.DOTALL,
        )
        assert match, "google_auth_lambda module block not found"
        block = match.group(1)
        assert "module.cognito.cognito_user_pool_id" in block, (
            "google_auth_lambda must receive cognito_user_pool_id from module.cognito"
        )
        assert "module.cognito.cognito_client_id" in block, (
            "google_auth_lambda must receive cognito_client_id from module.cognito"
        )

    def test_apigateway_receives_cognito_user_pool_arn(self):
        match = re.search(
            r'module\s+"apigateway"\s*\{(.+?)\n\}',
            MAIN_TF,
            re.DOTALL,
        )
        assert match, "apigateway module block not found"
        block = match.group(1)
        assert "module.cognito.cognito_user_pool_arn" in block, (
            "apigateway module must receive cognito_user_pool_arn from module.cognito "
            "to wire the Cognito authorizer"
        )
