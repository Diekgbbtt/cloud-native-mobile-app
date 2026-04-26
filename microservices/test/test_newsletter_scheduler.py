"""Tests for the newsletter_scheduler Lambda handler."""

import datetime
import json
import os
import sys
from decimal import Decimal

import boto3
import pytest

HANDLER_DIR = os.path.abspath(
    os.path.join(
        os.path.dirname(__file__),
        "../../terraform/modules/notification_lambdas/lambda/newsletter_scheduler",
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
def ns_handler():
    yield _load_handler(HANDLER_DIR)
    if "handler" in sys.modules:
        del sys.modules["handler"]


@pytest.fixture()
def users():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")


@pytest.fixture()
def social_graph():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")


@pytest.fixture()
def daily_posts():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("DailyPosts")


@pytest.fixture()
def events():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Events")


@pytest.fixture()
def newsletters():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Newsletters")


@pytest.fixture()
def sqs():
    return boto3.client("sqs", region_name="eu-west-3")


def _seed_profile(users_table, user_id, *, username=None, timezone="UTC", avatar_url=None):
    users_table.put_item(
        Item={
            "PK": f"USER#{user_id}",
            "SK": "PROFILE",
            "user_id": user_id,
            "username": username or user_id,
            "timezone": timezone,
            "profile_picture_url": avatar_url,
        }
    )


def _seed_friendship(social_graph_table, user_id, friend_id, status="FRIENDS"):
    social_graph_table.put_item(
        Item={
            "PK": f"USER#{user_id}",
            "SK": f"FRIEND#{friend_id}",
            "status": status,
        }
    )


def _seed_daily_post(daily_posts_table, user_id, post_id, created_at, *, post_text="hello", likes_count=0, expires_at=None):
    daily_posts_table.put_item(
        Item={
            "PK": f"USER#{user_id}",
            "SK": f"POST#{post_id}",
            "post_id": post_id,
            "content_id": post_id,
            "user_id": user_id,
            "post": post_text,
            "post_text": post_text,
            "created_at": created_at,
            "likes_count": likes_count,
            "expires_at": expires_at or int((datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=24)).timestamp()),
        }
    )


def _seed_event(events_table, event_id, creator_id, start_time, *, title="event", attendees=None, created_at=None):
    events_table.put_item(
        Item={
            "PK": f"EVENT#{event_id}",
            "SK": "METADATA",
            "event_id": event_id,
            "created_by": creator_id,
            "title": title,
            "event_type": "SPONTANEOUS",
            "start_time": start_time,
            "created_at": created_at if created_at is not None else start_time,
            "attendees": attendees or [],
            "location_lat": 10,
            "location_lon": 20,
        }
    )


def _recent_hours_ago(hours: int) -> str:
    return (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")


class TestNewsletterScheduler:
    def test_compiles_snapshot_and_enqueues_reference_only_message(
        self, ns_handler, users, social_graph, daily_posts, events, newsletters, sqs
    ):
        _seed_profile(users, "u1", username="alice")
        _seed_profile(users, "friend1", username="friend-one")
        _seed_friendship(social_graph, "u1", "friend1")
        _seed_daily_post(daily_posts, "friend1", "post-1", _recent_hours_ago(2), post_text="morning post", likes_count=7)
        _seed_event(events, "event-1", "friend1", _recent_hours_ago(1), title="coffee")

        ns_handler.lambda_handler({}, {})

        messages = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"],
            MaxNumberOfMessages=10,
        ).get("Messages", [])
        assert len(messages) == 1
        body = json.loads(messages[0]["Body"])
        assert body == {"user_id": "u1", "newsletter_id": "NEWSLETTER#u1#" + datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")}

        snapshots = newsletters.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#u1")
        ).get("Items", [])
        assert len(snapshots) == 1
        snapshot = snapshots[0]
        assert snapshot["newsletter_id"].startswith("NEWSLETTER#u1#")
        assert snapshot["metadata"]["total_friends_featured"] == 1
        assert snapshot["metadata"]["total_posts"] == 1
        assert snapshot["metadata"]["total_events"] == 1
        assert snapshot["items"][0]["friend_id"] == "friend1"
        assert snapshot["items"][0]["activity_score"] == 4

    def test_skips_users_without_friend_activity(self, ns_handler, users, social_graph, newsletters, sqs):
        _seed_profile(users, "u2", username="bob")
        _seed_profile(users, "friend2", username="quiet-friend")
        _seed_friendship(social_graph, "u2", "friend2")

        ns_handler.lambda_handler({}, {})

        messages = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"],
            MaxNumberOfMessages=1,
        ).get("Messages", [])
        assert messages == []

        snapshots = newsletters.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#u2")
        ).get("Items", [])
        assert snapshots == []

    def test_only_friends_status_is_included(self, ns_handler, users, social_graph, daily_posts, newsletters, sqs):
        _seed_profile(users, "u3", username="carol")
        _seed_profile(users, "friend3", username="ignored")
        _seed_friendship(social_graph, "u3", "friend3", status="BLOCKED")
        _seed_daily_post(daily_posts, "friend3", "post-3", _recent_hours_ago(1), post_text="should not appear")

        ns_handler.lambda_handler({}, {})

        messages = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"],
            MaxNumberOfMessages=1,
        ).get("Messages", [])
        assert messages == []
        assert newsletters.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#u3")).get("Items", []) == []

    def test_multiple_users_each_get_own_snapshot(self, ns_handler, users, social_graph, daily_posts, newsletters, sqs):
        _seed_profile(users, "ua", username="alpha")
        _seed_profile(users, "ub", username="beta")
        _seed_profile(users, "fa", username="fa")
        _seed_profile(users, "fb", username="fb")
        _seed_friendship(social_graph, "ua", "fa")
        _seed_friendship(social_graph, "ub", "fb")
        _seed_daily_post(daily_posts, "fa", "post-a", _recent_hours_ago(3), post_text="a")
        _seed_daily_post(daily_posts, "fb", "post-b", _recent_hours_ago(4), post_text="b")

        ns_handler.lambda_handler({}, {})

        messages = sqs.receive_message(
            QueueUrl=os.environ["NEWSLETTER_QUEUE_URL"],
            MaxNumberOfMessages=10,
        ).get("Messages", [])
        user_ids = {json.loads(message["Body"])["user_id"] for message in messages}
        assert user_ids == {"ua", "ub"}

        for user_id in ("ua", "ub"):
            snapshots = newsletters.query(
                KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq(f"USER#{user_id}")
            ).get("Items", [])
            assert len(snapshots) == 1

    # ------------------------------------------------------------------
    # Edge cases: _recent_events must filter by created_at, not start_time
    # ------------------------------------------------------------------

    def test_event_included_when_created_at_inside_window_but_start_time_outside(
        self, ns_handler, users, social_graph, events, newsletters, sqs
    ):
        """
        An event whose start_time is 30 hours ago (outside 24h window) but whose
        created_at is 2 hours ago (inside window) MUST appear in the newsletter.
        This validates that _recent_events filters on created_at, not start_time.
        """
        _seed_profile(users, "u_ca_in", username="owner-ca-in")
        _seed_profile(users, "f_ca_in", username="friend-ca-in")
        _seed_friendship(social_graph, "u_ca_in", "f_ca_in")

        # start_time is well outside the 24h window; created_at is inside
        outside_window_start_time = _recent_hours_ago(30)
        inside_window_created_at = _recent_hours_ago(2)
        _seed_event(
            events,
            "evt-ca-in",
            "f_ca_in",
            outside_window_start_time,
            title="scheduled long ago but created recently",
            created_at=inside_window_created_at,
        )

        ns_handler.lambda_handler({}, {})

        snapshots = newsletters.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#u_ca_in")
        ).get("Items", [])
        assert len(snapshots) == 1, "Expected snapshot because event created_at is within 24h window"
        assert snapshots[0]["metadata"]["total_events"] == 1

    def test_event_excluded_when_start_time_inside_window_but_created_at_outside(
        self, ns_handler, users, social_graph, events, newsletters, sqs
    ):
        """
        An event whose start_time is 2 hours ago (inside window) but whose
        created_at is 30 hours ago (outside window) MUST NOT appear in the newsletter.
        This validates the filter is on created_at, not start_time.
        """
        _seed_profile(users, "u_ca_out", username="owner-ca-out")
        _seed_profile(users, "f_ca_out", username="friend-ca-out")
        _seed_friendship(social_graph, "u_ca_out", "f_ca_out")

        # start_time is inside the 24h window; created_at is outside
        inside_window_start_time = _recent_hours_ago(2)
        outside_window_created_at = _recent_hours_ago(30)
        _seed_event(
            events,
            "evt-ca-out",
            "f_ca_out",
            inside_window_start_time,
            title="starting soon but created long ago",
            created_at=outside_window_created_at,
        )

        ns_handler.lambda_handler({}, {})

        snapshots = newsletters.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#u_ca_out")
        ).get("Items", [])
        assert snapshots == [], "Expected no snapshot because event created_at is outside 24h window"

    def test_event_excluded_when_both_start_time_and_created_at_outside_window(
        self, ns_handler, users, social_graph, events, newsletters, sqs
    ):
        """
        An event where both start_time and created_at are outside the 24h window
        must not be included. Boundary / double-outside case.
        """
        _seed_profile(users, "u_both_out", username="owner-both-out")
        _seed_profile(users, "f_both_out", username="friend-both-out")
        _seed_friendship(social_graph, "u_both_out", "f_both_out")

        old_time = _recent_hours_ago(48)
        _seed_event(
            events,
            "evt-both-out",
            "f_both_out",
            old_time,
            title="stale event",
            created_at=old_time,
        )

        ns_handler.lambda_handler({}, {})

        snapshots = newsletters.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#u_both_out")
        ).get("Items", [])
        assert snapshots == [], "Stale event (both start_time and created_at outside window) must not produce a snapshot"

    def test_event_excluded_when_created_at_is_missing_empty_string(
        self, ns_handler, users, social_graph, events, newsletters, sqs
    ):
        """
        An event with an empty-string created_at must be excluded (not cause a crash)
        and must not appear in the newsletter — guards against missing/empty created_at.
        """
        _seed_profile(users, "u_empty_ca", username="owner-empty-ca")
        _seed_profile(users, "f_empty_ca", username="friend-empty-ca")
        _seed_friendship(social_graph, "u_empty_ca", "f_empty_ca")

        _seed_event(
            events,
            "evt-empty-ca",
            "f_empty_ca",
            _recent_hours_ago(1),  # start_time is recent (inside window)
            title="event without created_at",
            created_at="",  # empty string — must be treated as missing
        )

        ns_handler.lambda_handler({}, {})

        snapshots = newsletters.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#u_empty_ca")
        ).get("Items", [])
        assert snapshots == [], "Event with empty created_at must be excluded; no snapshot expected"

    def test_snapshot_keeps_decimal_event_coordinates_and_utc_z_timestamp(
        self, ns_handler, users, social_graph, events, newsletters
    ):
        _seed_profile(users, "u_decimal", username="owner-decimal")
        _seed_profile(users, "f_decimal", username="friend-decimal")
        _seed_friendship(social_graph, "u_decimal", "f_decimal")

        events.put_item(
            Item={
                "PK": "EVENT#evt-decimal",
                "SK": "METADATA",
                "event_id": "evt-decimal",
                "created_by": "f_decimal",
                "title": "decimal-coordinates",
                "event_type": "SPONTANEOUS",
                "start_time": _recent_hours_ago(1),
                "created_at": _recent_hours_ago(2),
                "attendees": [],
                "location_lat": Decimal("47.3769"),
                "location_lon": Decimal("8.5417"),
            }
        )

        ns_handler.lambda_handler({}, {})

        snapshots = newsletters.query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#u_decimal")
        ).get("Items", [])
        assert len(snapshots) == 1

        snapshot = snapshots[0]
        assert snapshot["generated_at_utc"].endswith("Z")
        assert snapshot["items"][0]["events"][0]["location_lat"] == Decimal("47.3769")
        assert snapshot["items"][0]["events"][0]["location_lon"] == Decimal("8.5417")
