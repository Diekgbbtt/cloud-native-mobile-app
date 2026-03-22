"""
Shared fixtures for all microservice tests.

Uses moto to mock AWS DynamoDB and S3 so tests run without any real
AWS infrastructure.
"""

import os
import sys
import boto3
import pytest
from moto import mock_aws


# ---------------------------------------------------------------------------
# Environment – must be set BEFORE any service module is imported
# ---------------------------------------------------------------------------

# Remove endpoint overrides so os.getenv returns None → boto uses default (moto)
for _key in ("DYNAMODB_ENDPOINT", "S3_ENDPOINT"):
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
        "EVENTS_TABLE": "Events",
        "USER_MEDIA_BUCKET": "user-media",
        "EVENT_MEDIA_BUCKET": "event-media",
        "MEDIA_PUBLIC_BASE_URL": "http://localhost:4566",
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

        # Create tables
        for table_name in ("Users", "SocialGraph", "Chat", "Content", "Events"):
            _create_table(dynamodb, table_name)

        # Create S3 buckets
        for bucket in ("user-media", "event-media"):
            s3.create_bucket(
                Bucket=bucket,
                CreateBucketConfiguration={"LocationConstraint": region},
            )

        yield


def _make_client(service_dir, app_attr="app"):
    """
    Import a service's FastAPI app and return an httpx TestClient.
    Adds the service directory to sys.path temporarily.
    """
    from httpx import ASGITransport, AsyncClient
    from starlette.testclient import TestClient

    svc_path = os.path.join(os.path.dirname(__file__), "..", service_dir)
    svc_path = os.path.abspath(svc_path)

    if svc_path not in sys.path:
        sys.path.insert(0, svc_path)

    # Force re-import so moto-patched boto3 is used
    for mod_name in list(sys.modules):
        if mod_name in ("main", "dynamo"):
            del sys.modules[mod_name]

    import importlib
    dynamo_mod = importlib.import_module("dynamo")
    importlib.reload(dynamo_mod)
    main_mod = importlib.import_module("main")
    importlib.reload(main_mod)

    app = getattr(main_mod, app_attr)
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
