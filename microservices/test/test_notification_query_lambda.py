"""Tests for the notification_query_lambda handler.

The handler reads env vars and creates boto3 clients at module import time,
so we must re-import inside each fixture (inside the moto mock_aws context
provided by conftest's autouse aws_mocks fixture, which also creates the
Connections and Notifications tables).
"""

import json
import os
import sys
import time

import boto3
import pytest
from boto3.dynamodb.conditions import Attr

# ---------------------------------------------------------------------------
# Path setup
# ---------------------------------------------------------------------------

HANDLER_DIR = os.path.abspath(
    os.path.join(
        os.path.dirname(__file__),
        "../../terraform/modules/notification_lambdas/lambda/notification_query_lambda",
    )
)

os.environ.setdefault("CONNECTIONS_TABLE", "Connections")
os.environ.setdefault("NOTIFICATIONS_TABLE", "Notifications")
os.environ.setdefault("WS_URL", "ws://test")
os.environ.pop("DYNAMODB_ENDPOINT", None)


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


def _load_handler(handler_dir):
    import importlib.util
    for mod in list(sys.modules):
        if mod == "handler":
            del sys.modules[mod]
    spec = importlib.util.spec_from_file_location("handler", os.path.join(handler_dir, "handler.py"))
    module = importlib.util.module_from_spec(spec)
    sys.modules["handler"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture()
def nql_handler():
    """Import handler inside the moto mock context so module-level boto3 binds to mock."""
    yield _load_handler(HANDLER_DIR)
    if "handler" in sys.modules:
        del sys.modules["handler"]


@pytest.fixture()
def connections():
    """Return the moto-backed Connections DynamoDB Table resource."""
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Connections")


@pytest.fixture()
def notifications():
    """Return the moto-backed Notifications DynamoDB Table resource."""
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Notifications")


@pytest.fixture()
def users():
    """Return the moto-backed Users DynamoDB Table resource."""
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")


# ---------------------------------------------------------------------------
# Helper
# ---------------------------------------------------------------------------


def _cognito_event(user_id, *, email=None):
    """Build a minimal API Gateway REST event with Cognito authorizer claims."""
    claims = {"sub": user_id}
    if email is not None:
        claims["email"] = email
    return {
        "requestContext": {
            "authorizer": {
                "claims": claims
            }
        }
    }


def _seed_profile(users_table, user_id, email):
    users_table.put_item(
        Item={
            "PK": f"USER#{user_id}",
            "SK": "PROFILE",
            "email": email,
            "username": user_id,
        }
    )


# ---------------------------------------------------------------------------
# TestBffLoad
# ---------------------------------------------------------------------------


class TestBffLoad:
    def test_returns_session_token_and_ws_url(self, nql_handler):
        """lambda_handler returns statusCode 200 with session_token, ws_url, and notifications."""
        event = _cognito_event("u1")
        result = nql_handler.lambda_handler(event, {})

        assert result["statusCode"] == 200
        body = json.loads(result["body"])
        assert "session_token" in body
        assert isinstance(body["session_token"], str)
        assert len(body["session_token"]) > 0
        assert "ws_url" in body
        assert "notifications" in body
        assert isinstance(body["notifications"], list)

    def test_session_record_written_to_connections(self, nql_handler, connections):
        """lambda_handler writes a PENDING SESSION record to the Connections table."""
        event = _cognito_event("u1")
        result = nql_handler.lambda_handler(event, {})

        body = json.loads(result["body"])
        session_token = body["session_token"]

        # Query for any item with PK=SESSION#{token}
        resp = connections.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq(f"SESSION#{session_token}")
        )
        items = resp.get("Items", [])
        assert len(items) == 1

        item = items[0]
        assert item["status"] == "PENDING"
        assert item["SK"] == "USER#u1"
        assert int(item["ttl"]) > int(time.time())

    def test_returns_existing_notifications(self, nql_handler, notifications):
        """lambda_handler returns pre-seeded notifications for the requesting user."""
        notifications.put_item(
            Item={
                "PK": "USER#u1",
                "SK": "NOTIF#1",
                "type": "EVENT_PING",
                "reference_id": "e1",
            }
        )

        event = _cognito_event("u1")
        result = nql_handler.lambda_handler(event, {})

        body = json.loads(result["body"])
        notif_list = body["notifications"]
        assert any(n.get("reference_id") == "e1" for n in notif_list)

    def test_empty_notifications_when_none_exist(self, nql_handler):
        """lambda_handler returns an empty notifications list when no records exist for the user."""
        event = _cognito_event("u_new")
        result = nql_handler.lambda_handler(event, {})

        body = json.loads(result["body"])
        assert body["notifications"] == []

    def test_missing_user_id_still_returns_200(self, nql_handler, connections):
        """lambda_handler with empty claims returns 200; session written with SK='USER#'."""
        event = {"requestContext": {"authorizer": {"claims": {}}}}
        result = nql_handler.lambda_handler(event, {})

        assert result["statusCode"] == 200
        body = json.loads(result["body"])
        assert "session_token" in body

        # Verify the connection record was written with empty user_id
        session_token = body["session_token"]
        resp = connections.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq(f"SESSION#{session_token}")
        )
        items = resp.get("Items", [])
        assert len(items) == 1
        assert items[0]["SK"] == "USER#"

    def test_missing_request_context_still_returns_200(self, nql_handler):
        """lambda_handler with completely missing requestContext returns 200 gracefully."""
        event = {}
        result = nql_handler.lambda_handler(event, {})
        assert result["statusCode"] == 200

    def test_session_token_is_unique_per_call(self, nql_handler):
        """Each invocation generates a distinct session token (UUID)."""
        event = _cognito_event("u1")
        r1 = nql_handler.lambda_handler(event, {})
        r2 = nql_handler.lambda_handler(event, {})

        token1 = json.loads(r1["body"])["session_token"]
        token2 = json.loads(r2["body"])["session_token"]
        assert token1 != token2

    def test_session_ttl_is_approximately_60_seconds(self, nql_handler, connections):
        """SESSION record TTL must be within [now+55, now+65] seconds."""
        before = int(time.time())
        event = _cognito_event("u1")
        result = nql_handler.lambda_handler(event, {})

        body = json.loads(result["body"])
        resp = connections.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq(
                f"SESSION#{body['session_token']}"
            )
        )
        item = resp["Items"][0]
        ttl = int(item["ttl"])
        assert before + 55 <= ttl <= before + 65

    def test_response_has_correct_content_type_header(self, nql_handler):
        """Response headers must include Content-Type: application/json."""
        event = _cognito_event("u1")
        result = nql_handler.lambda_handler(event, {})
        assert result.get("headers", {}).get("Content-Type") == "application/json"

    def test_multiple_notifications_all_returned(self, nql_handler, notifications):
        """All notifications for a user are returned (not just the first)."""
        for i in range(3):
            notifications.put_item(
                Item={
                    "PK": "USER#u_multi",
                    "SK": f"NOTIF#{i}",
                    "type": "EVENT_PING",
                    "reference_id": f"e{i}",
                }
            )

        event = _cognito_event("u_multi")
        result = nql_handler.lambda_handler(event, {})

        body = json.loads(result["body"])
        assert len(body["notifications"]) == 3

    def test_google_backed_claims_resolve_to_profile_user_id(self, nql_handler, connections, notifications, users):
        _seed_profile(users, "google-user-123", "google@example.com")
        notifications.put_item(
            Item={
                "PK": "USER#google-user-123",
                "SK": "NOTIF#1",
                "type": "NEWSLETTER",
                "reference_id": "NEWSLETTER#google-user-123#2026-04-25",
            }
        )

        result = nql_handler.lambda_handler(
            _cognito_event("cognito-sub-456", email="google@example.com"),
            {},
        )

        body = json.loads(result["body"])
        session_token = body["session_token"]
        session_item = connections.get_item(
            Key={"PK": f"SESSION#{session_token}", "SK": "USER#google-user-123"}
        ).get("Item")

        assert session_item is not None
        assert body["notifications"][0]["reference_id"] == "NEWSLETTER#google-user-123#2026-04-25"

    def test_google_user_id_resolved_when_many_profiles_exist(self, nql_handler, connections, users):
        """_resolve_app_user_id must return the Google sub even when multiple PROFILE items
        precede it in the table (regression for the scan(Limit=1) bug)."""
        # Seed 5 decoy profiles before the target to force the Limit=1 scan to miss it
        for i in range(5):
            _seed_profile(users, f"decoy-user-{i}", f"decoy{i}@example.com")

        _seed_profile(users, "google-real-sub", "real@example.com")

        result = nql_handler.lambda_handler(
            _cognito_event("cognito-sub-xyz", email="real@example.com"),
            {},
        )

        body = json.loads(result["body"])
        session_token = body["session_token"]
        session_item = connections.get_item(
            Key={"PK": f"SESSION#{session_token}", "SK": "USER#google-real-sub"}
        ).get("Item")

        assert session_item is not None, (
            "Session must be stored under the Google sub, not the Cognito sub. "
            "This fails when _resolve_app_user_id uses scan(Limit=1) instead of SKIndex query."
        )

    def test_notifications_isolated_per_user(self, nql_handler, notifications):
        """Notifications for user A are not returned when user B calls the handler."""
        notifications.put_item(
            Item={
                "PK": "USER#user_a",
                "SK": "NOTIF#1",
                "type": "EVENT_PING",
                "reference_id": "only_for_a",
            }
        )

        event = _cognito_event("user_b")
        result = nql_handler.lambda_handler(event, {})

        body = json.loads(result["body"])
        assert body["notifications"] == []
