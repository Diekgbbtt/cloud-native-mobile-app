"""Tests for the WebSocket connection handler Lambda.

The handler reads env vars and creates boto3 clients at module import time,
so we must re-import inside each fixture (inside the moto mock_aws context
provided by conftest's autouse aws_mocks fixture, which also creates the
Connections table).
"""

import os
import sys
import time

import boto3
import pytest

# ---------------------------------------------------------------------------
# Path setup
# ---------------------------------------------------------------------------

HANDLER_DIR = os.path.abspath(
    os.path.join(
        os.path.dirname(__file__),
        "../../terraform/modules/websocket_api/lambda/ws_connect_handler",
    )
)

os.environ.setdefault("CONNECTIONS_TABLE", "Connections")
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
def ws_handler():
    """Import handler inside the moto mock context so module-level boto3 binds to mock."""
    yield _load_handler(HANDLER_DIR)
    if "handler" in sys.modules:
        del sys.modules["handler"]


@pytest.fixture()
def connections():
    """Return the moto-backed Connections DynamoDB Table resource."""
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Connections")


# ---------------------------------------------------------------------------
# Helper
# ---------------------------------------------------------------------------


def _ws_event(route, connection_id, query_params=None):
    """Build a minimal API Gateway WebSocket event dict."""
    return {
        "requestContext": {"routeKey": route, "connectionId": connection_id},
        "queryStringParameters": query_params or {},
    }


def _seed_session(connections, token, user_sk, status="PENDING", ttl=None):
    """Seed a SESSION# record into the Connections table."""
    if ttl is None:
        ttl = int(time.time()) + 3600  # future by default
    connections.put_item(
        Item={
            "PK": f"SESSION#{token}",
            "SK": user_sk,
            "status": status,
            "ttl": ttl,
        }
    )


def _seed_connection(connections, connection_id, user_sk, status="ACTIVE", ttl=None):
    """Seed a CONNECTION# record into the Connections table."""
    if ttl is None:
        ttl = int(time.time()) + 1800
    connections.put_item(
        Item={
            "PK": f"CONNECTION#{connection_id}",
            "SK": user_sk,
            "status": status,
            "ttl": ttl,
        }
    )


# ---------------------------------------------------------------------------
# TestConnect
# ---------------------------------------------------------------------------


class TestConnect:
    def test_connect_missing_token(self, ws_handler):
        """$connect with no token in queryStringParameters must return 401."""
        event = _ws_event("$connect", "conn-missing", query_params={})
        result = ws_handler.lambda_handler(event, {})
        assert result["statusCode"] == 401

    def test_connect_invalid_token(self, ws_handler, connections):
        """$connect with a token that has no SESSION record must return 401."""
        event = _ws_event("$connect", "conn-inv", query_params={"token": "no-such-token"})
        result = ws_handler.lambda_handler(event, {})
        assert result["statusCode"] == 401

    def test_connect_valid_token(self, ws_handler, connections):
        """$connect with a valid PENDING token promotes to ACTIVE and deletes the session."""
        _seed_session(connections, "tok-valid", "USER#u1")
        event = _ws_event("$connect", "conn1", query_params={"token": "tok-valid"})
        result = ws_handler.lambda_handler(event, {})

        assert result["statusCode"] == 200

        # CONNECTION record must exist and be ACTIVE
        conn_item = connections.get_item(
            Key={"PK": "CONNECTION#conn1", "SK": "USER#u1"}
        ).get("Item")
        assert conn_item is not None
        assert conn_item["status"] == "ACTIVE"
        assert int(conn_item["ttl"]) > int(time.time())

        # SESSION record must be deleted
        session_item = connections.get_item(
            Key={"PK": "SESSION#tok-valid", "SK": "USER#u1"}
        ).get("Item")
        assert session_item is None

    def test_connect_expired_token(self, ws_handler, connections):
        """$connect with a PENDING but expired token must return 401."""
        _seed_session(connections, "tok-expired", "USER#u1", status="PENDING", ttl=int(time.time()) - 1)
        event = _ws_event("$connect", "conn-exp", query_params={"token": "tok-expired"})
        result = ws_handler.lambda_handler(event, {})
        assert result["statusCode"] == 401

    def test_connect_already_used_token(self, ws_handler, connections):
        """$connect with a token whose status is not PENDING must return 401."""
        _seed_session(connections, "tok-used", "USER#u1", status="ACTIVE", ttl=int(time.time()) + 3600)
        event = _ws_event("$connect", "conn-used", query_params={"token": "tok-used"})
        result = ws_handler.lambda_handler(event, {})
        assert result["statusCode"] == 401
        assert "already used" in result.get("body", "").lower()


# ---------------------------------------------------------------------------
# TestDisconnect
# ---------------------------------------------------------------------------


class TestDisconnect:
    def test_disconnect_existing(self, ws_handler, connections):
        """$disconnect for a known connection must remove the CONNECTION record and return 200."""
        _seed_connection(connections, "conn-dc", "USER#u1")
        event = _ws_event("$disconnect", "conn-dc")
        result = ws_handler.lambda_handler(event, {})

        assert result["statusCode"] == 200

        item = connections.get_item(
            Key={"PK": "CONNECTION#conn-dc", "SK": "USER#u1"}
        ).get("Item")
        assert item is None

    def test_disconnect_nonexistent(self, ws_handler):
        """$disconnect for an unknown connection must return 200 without error."""
        event = _ws_event("$disconnect", "conn-unknown")
        result = ws_handler.lambda_handler(event, {})
        assert result["statusCode"] == 200


# ---------------------------------------------------------------------------
# TestHeartbeat
# ---------------------------------------------------------------------------


class TestHeartbeat:
    def test_heartbeat_extends_ttl(self, ws_handler, connections):
        """$default (heartbeat) must update the TTL to ~now+1800 and return 200."""
        _seed_connection(connections, "conn-hb", "USER#u1", ttl=100)
        event = _ws_event("$default", "conn-hb")
        before = int(time.time())
        result = ws_handler.lambda_handler(event, {})

        assert result["statusCode"] == 200

        item = connections.get_item(
            Key={"PK": "CONNECTION#conn-hb", "SK": "USER#u1"}
        ).get("Item")
        assert item is not None
        assert int(item["ttl"]) > before + 1700
