"""Tests for the newsletter_dispatcher Lambda handler."""

import json
import os
import sys
import time
from unittest.mock import MagicMock, patch

import boto3
import pytest
from boto3.dynamodb.conditions import Key as DynamoKey

HANDLER_DIR = os.path.abspath(
    os.path.join(
        os.path.dirname(__file__),
        "../../terraform/modules/notification_lambdas/lambda/newsletter_dispatcher",
    )
)

os.environ.pop("DYNAMODB_ENDPOINT", None)
os.environ.pop("SQS_ENDPOINT", None)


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


def _enqueue(sqs_client, user_id, newsletter_id):
    sqs_client.send_message(
        QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"],
        MessageBody=json.dumps({"user_id": user_id, "newsletter_id": newsletter_id}),
    )


def _seed_active_connection(connections_table, user_id, connection_id):
    connections_table.put_item(
        Item={
            "PK": f"CONNECTION#{connection_id}",
            "SK": f"USER#{user_id}",
            "status": "ACTIVE",
            "ttl": int(time.time()) + 1800,
        }
    )


def _seed_device_token(users_table, user_id, token):
    users_table.put_item(
        Item={
            "PK": f"USER#{user_id}",
            "SK": "DEVICE_TOKEN#ios",
            "expo_token": token,
        }
    )


class TestNewsletterDispatcher:
    def test_empty_queue_returns_200(self, nd_handler):
        assert nd_handler.lambda_handler({}, {}) == {"statusCode": 200}

    def test_notification_written_for_connected_user(
        self, nd_handler, sqs, connections, notifications
    ):
        _enqueue(sqs, "u1", "NEWSLETTER#u1#2026-04-23")
        _seed_active_connection(connections, "u1", "conn-1")
        with patch("handler._post_to_connection", return_value=True):
            nd_handler.lambda_handler({}, {})

        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u1")).get("Items", [])
        assert len(items) == 1
        assert items[0]["type"] == "NEWSLETTER"
        assert items[0]["reference_id"] == "NEWSLETTER#u1#2026-04-23"

    def test_push_sent_when_no_connection(self, nd_handler, sqs, users, notifications):
        _enqueue(sqs, "u2", "NEWSLETTER#u2#2026-04-23")
        _seed_device_token(users, "u2", "ExpoToken[u2]")
        mock_push = MagicMock(return_value="ticket-u2")

        with patch("handler._send_push", mock_push):
            nd_handler.lambda_handler({}, {})

        assert mock_push.called
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u2")).get("Items", [])
        assert items[0]["reference_id"] == "NEWSLETTER#u2#2026-04-23"
        assert items[0]["receipt_id"] == "ticket-u2"
        assert items[0]["delivery_verified"] is False

    def test_notification_written_when_no_delivery_channel(self, nd_handler, sqs, notifications):
        _enqueue(sqs, "u3", "NEWSLETTER#u3#2026-04-23")
        nd_handler.lambda_handler({}, {})
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u3")).get("Items", [])
        assert len(items) == 1
        assert items[0]["reference_id"] == "NEWSLETTER#u3#2026-04-23"

    def test_bad_message_body_still_deleted_from_queue(self, nd_handler, sqs):
        sqs.send_message(QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MessageBody="not json")
        nd_handler.lambda_handler({}, {})
        remaining = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=1
        ).get("Messages", [])
        assert remaining == []

    def test_missing_newsletter_id_does_not_abort_remaining_messages(self, nd_handler, sqs, notifications):
        sqs.send_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"],
            MessageBody=json.dumps({"user_id": "u_bad"}),
        )
        _enqueue(sqs, "u_good", "NEWSLETTER#u_good#2026-04-23")

        nd_handler.lambda_handler({}, {})

        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u_good")).get("Items", [])
        assert len(items) == 1

    def test_queue_drained_after_dispatch(self, nd_handler, sqs, notifications):
        _enqueue(sqs, "u4", "NEWSLETTER#u4#2026-04-23")
        nd_handler.lambda_handler({}, {})
        remaining = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=1
        ).get("Messages", [])
        assert remaining == []
        items = notifications.query(KeyConditionExpression=DynamoKey("PK").eq("USER#u4")).get("Items", [])
        assert len(items) == 1
