"""
Shared fixtures for all microservice tests.

Uses moto to mock AWS DynamoDB and S3 so tests run without any real
AWS infrastructure.
"""

import os
import sys
import boto3
import pytest
from fastapi import Request
from moto import mock_aws

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

# ---------------------------------------------------------------------------
# Environment – must be set BEFORE any service module is imported
# ---------------------------------------------------------------------------

# Remove endpoint overrides so os.getenv returns None → boto uses default (moto)
for _key in ("DYNAMODB_ENDPOINT", "S3_ENDPOINT", "SQS_ENDPOINT"):
    os.environ.pop(_key, None)

os.environ.update(
    {
        "AWS_ACCESS_KEY_ID": "testing",
        "AWS_SECRET_ACCESS_KEY": "testing",
        "AWS_SECURITY_TOKEN": "testing",
        "AWS_SESSION_TOKEN": "testing",
        "AWS_DEFAULT_REGION": "eu-west-3",
        "AWS_REGION": "eu-west-3",
        "USERS_TABLE": "Users",
        "SOCIAL_GRAPH_TABLE": "SocialGraph",
        "CHAT_TABLE": "Chat",
        "CONTENT_TABLE": "Content",
        "DAILY_POSTS_TABLE": "DailyPosts",
        "EVENTS_TABLE": "Events",
        "NEWSLETTERS_TABLE": "Newsletters",
        "CONNECTIONS_TABLE": "Connections",
        "NOTIFICATIONS_TABLE": "Notifications",
        "USER_MEDIA_BUCKET": "user-media",
        "EVENT_MEDIA_BUCKET": "event-media",
        "MEDIA_PUBLIC_BASE_URL": "http://localhost:4566",
        "WS_URL": "ws://test",
        "WS_EXECUTE_API_ENDPOINT": "",
        # Queue URLs are set dynamically inside aws_mocks after queues are created
        "EVENTS_NOTIFICATION_QUEUE_URL": "",
        "NEWSLETTER_QUEUE_URL": "",
        "EVENTS_QUEUE_URL": "",
        "CHATS_TABLE": "Chats",
        "MESSAGES_TABLE": "Messages",
        "AFFINITY_TRACKER_TABLE": "AffinityTracker",
        "AVP_ENABLED": "false",
        "AVP_POLICY_STORE_ID": "test-policy-store",
        "AVP_ENDPOINT_URL": "http://localhost:4566",
    }
)


# ---------------------------------------------------------------------------
# DynamoDB table helpers
# ---------------------------------------------------------------------------

def _create_table(dynamodb, table_name, pk="PK", sk="SK"):
    dynamodb.create_table(
        TableName=table_name,
        KeySchema=[
            {"AttributeName": pk, "KeyType": "HASH"},
            {"AttributeName": sk, "KeyType": "RANGE"},
        ],
        AttributeDefinitions=[
            {"AttributeName": pk, "AttributeType": "S"},
            {"AttributeName": sk, "AttributeType": "S"},
        ],
        BillingMode="PAY_PER_REQUEST",
    )


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture(autouse=True)
def aws_mocks():
    """Start moto mock for every test, creating all required tables and buckets."""
    with mock_aws():
        region = "eu-west-3"
        dynamodb = boto3.resource("dynamodb", region_name=region)
        s3 = boto3.client("s3", region_name=region)
        sqs = boto3.client("sqs", region_name=region)

        # Simple PK/SK tables (no GSIs needed)
        for table_name in ("SocialGraph", "Chat", "Content", "DailyPosts"):
            _create_table(dynamodb, table_name)
        # Chats table: partition key = chat_id, EventIdIndex GSI for group chat join
        dynamodb.create_table(
            TableName="Chats",
            KeySchema=[
                {"AttributeName": "chat_id", "KeyType": "HASH"},
            ],
            AttributeDefinitions=[
                {"AttributeName": "chat_id", "AttributeType": "S"},
                {"AttributeName": "event_id", "AttributeType": "S"},
            ],
            GlobalSecondaryIndexes=[
                {
                    "IndexName": "EventIdIndex",
                    "KeySchema": [{"AttributeName": "event_id", "KeyType": "HASH"}],
                    "Projection": {"ProjectionType": "ALL"},
                }
            ],
            BillingMode="PAY_PER_REQUEST",
        )

        # Messages table: partition key = chat_id, sort key = message_id
        dynamodb.create_table(
            TableName="Messages",
            KeySchema=[
                {"AttributeName": "chat_id", "KeyType": "HASH"},
                {"AttributeName": "message_id", "KeyType": "RANGE"},
            ],
            AttributeDefinitions=[
                {"AttributeName": "chat_id", "AttributeType": "S"},
                {"AttributeName": "message_id", "AttributeType": "S"},
            ],
            BillingMode="PAY_PER_REQUEST",
        )

        # AffinityTracker table: partition key = user_a, sort key = user_b
        dynamodb.create_table(
            TableName="AffinityTracker",
            KeySchema=[
                {"AttributeName": "user_a", "KeyType": "HASH"},
                {"AttributeName": "user_b", "KeyType": "RANGE"},
            ],
            AttributeDefinitions=[
                {"AttributeName": "user_a", "AttributeType": "S"},
                {"AttributeName": "user_b", "AttributeType": "S"},
            ],
            BillingMode="PAY_PER_REQUEST",
        )
        # Users table with SKIndex GSI
        dynamodb.create_table(
            TableName="Users",
            KeySchema=[
                {"AttributeName": "PK", "KeyType": "HASH"},
                {"AttributeName": "SK", "KeyType": "RANGE"},
            ],
            AttributeDefinitions=[
                {"AttributeName": "PK", "AttributeType": "S"},
                {"AttributeName": "SK", "AttributeType": "S"},
            ],
            GlobalSecondaryIndexes=[
                {
                    "IndexName": "SKIndex",
                    "KeySchema": [{"AttributeName": "SK", "KeyType": "HASH"}],
                    "Projection": {"ProjectionType": "ALL"},
                }
            ],
            BillingMode="PAY_PER_REQUEST",
        )

        # Events table with CreatedByTimeIndex and EventScopeStartIndex GSIs
        dynamodb.create_table(
            TableName="Events",
            KeySchema=[
                {"AttributeName": "PK", "KeyType": "HASH"},
                {"AttributeName": "SK", "KeyType": "RANGE"},
            ],
            AttributeDefinitions=[
                {"AttributeName": "PK", "AttributeType": "S"},
                {"AttributeName": "SK", "AttributeType": "S"},
                {"AttributeName": "created_by", "AttributeType": "S"},
                {"AttributeName": "start_time", "AttributeType": "S"},
                {"AttributeName": "event_scope", "AttributeType": "S"},
                {"AttributeName": "is_global", "AttributeType": "S"},
            ],
            GlobalSecondaryIndexes=[
                {
                    "IndexName": "CreatedByTimeIndex",
                    "KeySchema": [
                        {"AttributeName": "created_by", "KeyType": "HASH"},
                        {"AttributeName": "start_time", "KeyType": "RANGE"},
                    ],
                    "Projection": {"ProjectionType": "ALL"},
                },
                {
                    "IndexName": "EventScopeStartIndex",
                    "KeySchema": [
                        {"AttributeName": "event_scope", "KeyType": "HASH"},
                        {"AttributeName": "start_time", "KeyType": "RANGE"},
                    ],
                    "Projection": {"ProjectionType": "ALL"},
                },
                {
                    "IndexName": "GlobalEventsTimeIndex",
                    "KeySchema": [
                        {"AttributeName": "is_global", "KeyType": "HASH"},
                        {"AttributeName": "start_time", "KeyType": "RANGE"},
                    ],
                    "Projection": {"ProjectionType": "ALL"},
                },
            ],
            BillingMode="PAY_PER_REQUEST",
        )

        # Newsletters table stores persisted snapshots keyed by user + date.
        _create_table(dynamodb, "Newsletters")

        # Connections table with UserConnectionsIndex GSI + TTL
        dynamodb.create_table(
            TableName="Connections",
            KeySchema=[
                {"AttributeName": "PK", "KeyType": "HASH"},
                {"AttributeName": "SK", "KeyType": "RANGE"},
            ],
            AttributeDefinitions=[
                {"AttributeName": "PK", "AttributeType": "S"},
                {"AttributeName": "SK", "AttributeType": "S"},
            ],
            GlobalSecondaryIndexes=[
                {
                    "IndexName": "UserConnectionsIndex",
                    "KeySchema": [{"AttributeName": "SK", "KeyType": "HASH"}],
                    "Projection": {"ProjectionType": "ALL"},
                }
            ],
            BillingMode="PAY_PER_REQUEST",
        )

        # Notifications table (plain PK/SK)
        _create_table(dynamodb, "Notifications")

        # VerificationCodes table — PK: username (email or RESET:{email})
        dynamodb.create_table(
            TableName="VerificationCodes",
            KeySchema=[{"AttributeName": "username", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "username", "AttributeType": "S"}],
            BillingMode="PAY_PER_REQUEST",
        )

        # Create S3 buckets
        for bucket in ("user-media", "event-media"):
            s3.create_bucket(
                Bucket=bucket,
                CreateBucketConfiguration={"LocationConstraint": region},
            )

        # Create SQS queues and inject URLs into environment
        newsletter_queue = sqs.create_queue(
            QueueName="newsletter-queue",
            Attributes={"MessageRetentionPeriod": "86400"},
        )
        events_queue = sqs.create_queue(
            QueueName="events-notification-queue",
            Attributes={"MessageRetentionPeriod": "86400"},
        )
        os.environ["NEWSLETTER_QUEUE_URL"] = newsletter_queue["QueueUrl"]
        os.environ["EVENTS_NOTIFICATION_QUEUE_URL"] = events_queue["QueueUrl"]
        os.environ["EVENTS_QUEUE_URL"] = events_queue["QueueUrl"]

        yield


async def _test_get_caller_id(request: Request) -> str:
    """
    Universal JWT bypass for tests.  Reads caller identity from:
    1. ?caller_id= query param (explicit override for 403 tests)
    2. ?user_id= query param (used by many endpoints)
    3. Request body: user_id → sender_id → from_user_id (common field names)
    4. "alice" fallback (alice is always a participant in chat test fixtures)
    """
    caller_override = request.query_params.get("caller_id")
    if caller_override:
        return caller_override
    user_id = request.query_params.get("user_id")
    if user_id:
        return user_id
    try:
        body = await request.json()
        return (
            body.get("user_id")
            or body.get("sender_id")
            or body.get("from_user_id")
            or "alice"
        )
    except Exception:
        return "alice"


def _make_client(service_dir, app_attr="app"):
    """
    Import a service's FastAPI app and return an httpx TestClient.
    Adds the service directory to sys.path temporarily.
    Automatically overrides get_caller_id so tests run without real JWTs.
    """
    from starlette.testclient import TestClient

    svc_path = os.path.join(os.path.dirname(__file__), "..", service_dir)
    svc_path = os.path.abspath(svc_path)

    if svc_path in sys.path:
        sys.path.remove(svc_path)
    sys.path.insert(0, svc_path)

    # Force re-import so moto-patched boto3 is used
    for mod_name in list(sys.modules):
        if mod_name in ("main", "dynamo"):
            del sys.modules[mod_name]

    import importlib
    try:
        dynamo_mod = importlib.import_module("dynamo")
        importlib.reload(dynamo_mod)
    except ModuleNotFoundError:
        # Some services (for example location) have no dynamo module.
        pass
    main_mod = importlib.import_module("main")
    importlib.reload(main_mod)

    app = getattr(main_mod, app_attr)
    if hasattr(main_mod, "get_caller_id"):
        from fastapi import Request

        async def _test_get_caller_id(request: Request) -> str:
            params = request.query_params
            if params.get("caller_id"):
                return params.get("caller_id")
            try:
                body = await request.json()
            except Exception:
                body = {}
            return (
                body.get("user_id")
                or body.get("from_user_id")
                or body.get("sender_id")
                or body.get("viewer_id")
                or params.get("user_id")
                or params.get("viewer_id")
                or params.get("creator_id")
                or "test-user"
            )

        app.dependency_overrides[main_mod.get_caller_id] = _test_get_caller_id
    return TestClient(app)


@pytest.fixture()
def user_client():
    return _make_client("user")


@pytest.fixture()
def chat_client():
    return _make_client("chat")


@pytest.fixture()
def feed_client():
    return _make_client("feed")


@pytest.fixture()
def event_client():
    return _make_client("event")


@pytest.fixture()
def newsletter_client():
    return _make_client("newsletter")


@pytest.fixture()
def social_client():
    return _make_client("social")


@pytest.fixture()
def location_client():
    return _make_client("location")


def _jwt_payload(sub: str) -> str:
    import base64
    import json

    payload = json.dumps({"sub": sub}).encode()
    return base64.urlsafe_b64encode(payload).decode().rstrip("=")


@pytest.fixture()
def auth_header_for():
    def _factory(sub: str) -> dict[str, str]:
        return {"Authorization": f"Bearer header.{_jwt_payload(sub)}.sig"}

    return _factory
