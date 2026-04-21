"""Tests for the newsletter_scheduler Lambda handler.

The handler reads env vars and creates boto3 clients at module import time,
so we must re-import inside each fixture (inside the moto mock_aws context
provided by conftest's autouse aws_mocks fixture, which also creates the
Users and Events tables plus the newsletter-queue SQS queue).
"""

import datetime
import json
import os
import sys

import boto3
import pytest

# ---------------------------------------------------------------------------
# Path setup
# ---------------------------------------------------------------------------

HANDLER_DIR = os.path.abspath(
    os.path.join(
        os.path.dirname(__file__),
        "../../terraform/modules/notification_lambdas/lambda/newsletter_scheduler",
    )
)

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
def ns_handler():
    """Import handler.py inside the active moto mock context."""
    yield _load_handler(HANDLER_DIR)
    if "handler" in sys.modules:
        del sys.modules["handler"]


@pytest.fixture()
def users():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")


@pytest.fixture()
def events():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Events")


@pytest.fixture()
def sqs():
    return boto3.client("sqs", region_name="eu-west-3")


# ---------------------------------------------------------------------------
# Seed helpers
# ---------------------------------------------------------------------------

def _seed_newsletter_selection(users_table, user_id, friend_ids):
    users_table.put_item(
        Item={
            "PK": f"USER#{user_id}",
            "SK": "NEWSLETTER_SELECTION",
            "friends": friend_ids,
        }
    )


def _seed_event(events_table, event_id, creator_id, start_time):
    events_table.put_item(
        Item={
            "PK": f"EVENT#{event_id}",
            "SK": "METADATA",
            "creator_id": creator_id,
            "start_time": start_time,
            "event_scope": "public",
        }
    )


def _recent():
    """Timestamp 1 hour ago — within the 24h window."""
    return (datetime.datetime.utcnow() - datetime.timedelta(hours=1)).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )


def _old():
    """Timestamp 48 hours ago — outside the 24h window."""
    return (datetime.datetime.utcnow() - datetime.timedelta(hours=48)).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

class TestNewsletterScheduler:

    # --- happy path ---

    def test_subscribed_user_with_friend_event_sends_message(
        self, ns_handler, users, events, sqs
    ):
        _seed_newsletter_selection(users, "u1", ["friend1"])
        _seed_event(events, "e1", "friend1", _recent())

        ns_handler.lambda_handler({}, {})

        msgs = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=10
        ).get("Messages", [])
        assert len(msgs) == 1
        body = json.loads(msgs[0]["Body"])
        assert body["user_id"] == "u1"
        assert len(body["newsletter_items"]) == 1

    def test_multiple_friends_events_aggregated_into_single_message(
        self, ns_handler, users, events, sqs
    ):
        _seed_newsletter_selection(users, "u4", ["fa", "fb"])
        _seed_event(events, "ea", "fa", _recent())
        _seed_event(events, "eb", "fb", _recent())

        ns_handler.lambda_handler({}, {})

        msgs = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=10
        ).get("Messages", [])
        assert len(msgs) == 1
        body = json.loads(msgs[0]["Body"])
        assert body["user_id"] == "u4"
        assert len(body["newsletter_items"]) == 2

    def test_multiple_subscribed_users_each_get_own_message(
        self, ns_handler, users, events, sqs
    ):
        _seed_newsletter_selection(users, "ua", ["friendA"])
        _seed_newsletter_selection(users, "ub", ["friendB"])
        _seed_event(events, "e_a", "friendA", _recent())
        _seed_event(events, "e_b", "friendB", _recent())

        ns_handler.lambda_handler({}, {})

        msgs = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=10
        ).get("Messages", [])
        assert len(msgs) == 2
        user_ids = {json.loads(m["Body"])["user_id"] for m in msgs}
        assert user_ids == {"ua", "ub"}

    def test_returns_200_status_code(self, ns_handler):
        result = ns_handler.lambda_handler({}, {})
        assert result["statusCode"] == 200

    # --- edge cases: empty / missing data ---

    def test_no_subscribed_users_sends_no_messages(self, ns_handler, sqs):
        ns_handler.lambda_handler({}, {})

        msgs = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=1
        ).get("Messages", [])
        assert msgs == []

    def test_no_message_when_user_has_empty_friends_list(
        self, ns_handler, users, sqs
    ):
        _seed_newsletter_selection(users, "u3", [])
        ns_handler.lambda_handler({}, {})

        msgs = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=1
        ).get("Messages", [])
        assert msgs == []

    def test_no_message_when_friend_has_no_recent_events(
        self, ns_handler, users, events, sqs
    ):
        _seed_newsletter_selection(users, "u2", ["friend2"])
        _seed_event(events, "e_old", "friend2", _old())

        ns_handler.lambda_handler({}, {})

        msgs = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=1
        ).get("Messages", [])
        assert msgs == []

    def test_no_message_when_friends_list_key_missing_from_item(
        self, ns_handler, users, sqs
    ):
        """Item with SK=NEWSLETTER_SELECTION but no 'friends' key must not crash."""
        users.put_item(
            Item={"PK": "USER#u_no_friends_key", "SK": "NEWSLETTER_SELECTION"}
        )
        ns_handler.lambda_handler({}, {})

        msgs = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=1
        ).get("Messages", [])
        assert msgs == []

    def test_no_message_when_friend_has_only_future_events(
        self, ns_handler, users, events, sqs
    ):
        """Events starting in the future are outside the 24h look-back window."""
        future = (
            datetime.datetime.utcnow() + datetime.timedelta(hours=2)
        ).strftime("%Y-%m-%dT%H:%M:%SZ")
        _seed_newsletter_selection(users, "u_future", ["f_future"])
        _seed_event(events, "e_future", "f_future", future)

        ns_handler.lambda_handler({}, {})

        msgs = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=1
        ).get("Messages", [])
        assert msgs == []

    def test_user_id_stripped_of_prefix_in_message(
        self, ns_handler, users, events, sqs
    ):
        """user_id in the SQS payload must not include the 'USER#' prefix."""
        _seed_newsletter_selection(users, "strip_test", ["f_strip"])
        _seed_event(events, "e_strip", "f_strip", _recent())

        ns_handler.lambda_handler({}, {})

        msgs = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=10
        ).get("Messages", [])
        assert len(msgs) == 1
        body = json.loads(msgs[0]["Body"])
        assert body["user_id"] == "strip_test"
        assert "USER#" not in body["user_id"]

    def test_message_body_is_valid_json(
        self, ns_handler, users, events, sqs
    ):
        _seed_newsletter_selection(users, "json_test", ["f_json"])
        _seed_event(events, "e_json", "f_json", _recent())

        ns_handler.lambda_handler({}, {})

        msgs = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"], MaxNumberOfMessages=10
        ).get("Messages", [])
        assert len(msgs) == 1
        # Must not raise
        body = json.loads(msgs[0]["Body"])
        assert "user_id" in body
        assert "newsletter_items" in body
