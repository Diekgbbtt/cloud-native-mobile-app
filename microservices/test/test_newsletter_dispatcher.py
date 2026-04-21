"""Tests for the newsletter_dispatcher Lambda handler.

The handler reads env vars and creates boto3 clients at module import time,
so we must re-import inside each fixture (inside the moto mock_aws context
provided by conftest's autouse aws_mocks fixture, which also creates the
Connections, Users, Notifications tables and the newsletter-queue SQS queue).
"""

import os, sys, json, time, boto3, pytest
from unittest.mock import patch, MagicMock
from boto3.dynamodb.conditions import Key as DynamoKey

HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../terraform/modules/notification_lambdas/lambda/newsletter_dispatcher"))

os.environ.pop("DYNAMODB_ENDPOINT", None)
os.environ.pop("SQS_ENDPOINT", None)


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
def nd_handler():
    """Import handler.py inside the active moto mock context."""
    yield _load_handler(HANDLER_DIR)
    if "handler" in sys.modules:
        del sys.modules["handler"]

@pytest.fixture()
def sqs():
    return boto3.client("sqs", region_name="eu-west-3")

@pytest.fixture()
def connections():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Connections")

@pytest.fixture()
def users():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")

@pytest.fixture()
def notifications():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Notifications")


# ---------------------------------------------------------------------------
# Seed helpers
# ---------------------------------------------------------------------------

def _enqueue(sqs, user_id, items=None):
    sqs.send_message(
        QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"],
        MessageBody=json.dumps({"user_id": user_id, "newsletter_items": items or [{"event_id": "e1"}]}),
    )

def _seed_active_connection(connections, user_id, conn_id):
    connections.put_item(Item={
        "PK": f"CONNECTION#{conn_id}",
        "SK": f"USER#{user_id}",
        "status": "ACTIVE",
        "ttl": int(time.time()) + 1800,
    })

def _seed_device_token(users, user_id, token):
    users.put_item(Item={
        "PK": f"USER#{user_id}",
        "SK": "DEVICE_TOKEN#ios",
        "expo_token": token,
    })


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

class TestNewsletterDispatcher:

    # --- happy path ---

    def test_empty_queue_returns_200(self, nd_handler):
        """An empty queue must return 200 immediately without error."""
        r = nd_handler.lambda_handler({}, {})
        assert r["statusCode"] == 200

    def test_notification_written_for_connected_user(self, nd_handler, sqs, connections, notifications):
        """When user has an active WebSocket connection, a NEWSLETTER notification is written."""
        _enqueue(sqs, "u1")
        _seed_active_connection(connections, "u1", "conn-1")
        with patch("handler._post_to_connection", return_value=True):
            nd_handler.lambda_handler({}, {})
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u1")).get("Items", [])
        assert len(items) == 1
        assert items[0]["type"] == "NEWSLETTER"

    def test_push_sent_when_no_connection(self, nd_handler, sqs, users, notifications):
        """When no active WebSocket, fall back to Expo push and store receipt_id + delivery_verified=False."""
        _enqueue(sqs, "u2")
        _seed_device_token(users, "u2", "ExpoToken[u2]")
        mock_push = MagicMock(return_value="ticket-u2")
        with patch("handler._send_push", mock_push):
            nd_handler.lambda_handler({}, {})
        assert mock_push.called
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u2")).get("Items", [])
        assert items[0]["receipt_id"] == "ticket-u2"
        assert items[0]["delivery_verified"] == False

    def test_notification_written_when_no_delivery_channel(self, nd_handler, sqs, notifications):
        """No WebSocket and no device token: notification still written, no receipt_id."""
        _enqueue(sqs, "u3")
        nd_handler.lambda_handler({}, {})
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u3")).get("Items", [])
        assert len(items) == 1
        assert "receipt_id" not in items[0]

    def test_queue_drained_after_dispatch(self, nd_handler, sqs):
        """After lambda_handler runs, the queue must be empty."""
        _enqueue(sqs, "u4")
        nd_handler.lambda_handler({}, {})
        remaining = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=1
        ).get("Messages", [])
        assert remaining == []

    # --- edge cases ---

    def test_bad_message_body_still_deleted_from_queue(self, nd_handler, sqs):
        """Malformed JSON body must not abort the handler — message is still deleted."""
        sqs.send_message(QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MessageBody="not json")
        nd_handler.lambda_handler({}, {})
        remaining = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=1
        ).get("Messages", [])
        assert remaining == []

    def test_missing_user_id_field_does_not_abort_remaining_messages(self, nd_handler, sqs, notifications):
        """A message missing 'user_id' must not stop processing of valid subsequent messages."""
        # Bad message first
        sqs.send_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"],
            MessageBody=json.dumps({"newsletter_items": [{"event_id": "x"}]}),
        )
        # Good message second
        sqs.send_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"],
            MessageBody=json.dumps({"user_id": "u_good", "newsletter_items": []}),
        )
        nd_handler.lambda_handler({}, {})
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u_good")).get("Items", [])
        assert len(items) == 1

    def test_empty_newsletter_items_still_writes_notification(self, nd_handler, sqs, notifications):
        """An empty newsletter_items list is valid; notification record is still written."""
        _enqueue(sqs, "u5", items=[])
        nd_handler.lambda_handler({}, {})
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u5")).get("Items", [])
        assert len(items) == 1

    def test_multiple_messages_all_processed(self, nd_handler, sqs, notifications):
        """All messages in the queue are processed even when there are multiple."""
        _enqueue(sqs, "ua")
        _enqueue(sqs, "ub")
        _enqueue(sqs, "uc")
        nd_handler.lambda_handler({}, {})
        for uid in ("ua", "ub", "uc"):
            items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq(f"USER#{uid}")).get("Items", [])
            assert len(items) == 1, f"Expected notification for {uid}"

    def test_gone_websocket_connection_falls_back_gracefully(self, nd_handler, sqs, connections, notifications):
        """A GoneException from _post_to_connection must not crash the handler."""
        _enqueue(sqs, "u6")
        _seed_active_connection(connections, "u6", "stale-conn")
        with patch("handler._post_to_connection", return_value=False):
            nd_handler.lambda_handler({}, {})
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u6")).get("Items", [])
        assert len(items) == 1

    def test_push_failure_does_not_abort_notification_write(self, nd_handler, sqs, users, notifications):
        """If Expo push raises an exception, notification must still be written without receipt_id."""
        _enqueue(sqs, "u7")
        _seed_device_token(users, "u7", "ExpoToken[u7]")
        with patch("handler._send_push", side_effect=Exception("network error")):
            nd_handler.lambda_handler({}, {})
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u7")).get("Items", [])
        assert len(items) == 1
        assert "receipt_id" not in items[0]

    def test_notification_sk_has_notif_prefix(self, nd_handler, sqs, notifications):
        """The notification SK must start with 'NOTIF#'."""
        _enqueue(sqs, "u8")
        nd_handler.lambda_handler({}, {})
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u8")).get("Items", [])
        assert len(items) == 1
        assert items[0]["SK"].startswith("NOTIF#")

    def test_notification_reference_id_has_newsletter_prefix(self, nd_handler, sqs, notifications):
        """reference_id must start with 'NEWSLETTER#'."""
        _enqueue(sqs, "u9")
        nd_handler.lambda_handler({}, {})
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u9")).get("Items", [])
        assert items[0]["reference_id"].startswith("NEWSLETTER#")

    def test_inactive_connection_not_used_for_websocket(self, nd_handler, sqs, connections, users, notifications):
        """A connection with status != ACTIVE must be ignored; fallback to push if token exists."""
        _enqueue(sqs, "u10")
        # Seed INACTIVE connection
        connections.put_item(Item={
            "PK": "CONNECTION#stale",
            "SK": "USER#u10",
            "status": "INACTIVE",
            "ttl": int(time.time()) + 1800,
        })
        _seed_device_token(users, "u10", "ExpoToken[u10]")
        mock_push = MagicMock(return_value="ticket-u10")
        with patch("handler._send_push", mock_push):
            nd_handler.lambda_handler({}, {})
        assert mock_push.called

    def test_returns_200_always(self, nd_handler, sqs):
        """Lambda always returns statusCode 200 regardless of queue state."""
        r = nd_handler.lambda_handler({}, {})
        assert r == {"statusCode": 200}
