"""Tests for the device_token_lambda handler.

The handler reads env vars and creates boto3 clients at module import time,
so we must re-import inside each fixture (inside the moto mock_aws context
provided by conftest's autouse aws_mocks fixture, which also creates the
Users table).
"""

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
        "../../terraform/modules/notification_lambdas/lambda/device_token_lambda",
    )
)

os.environ.setdefault("USERS_TABLE", "Users")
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
def dtl_handler():
    """Import handler inside the moto mock context so module-level boto3 binds to mock."""
    yield _load_handler(HANDLER_DIR)
    if "handler" in sys.modules:
        del sys.modules["handler"]


@pytest.fixture()
def users():
    """Return the moto-backed Users DynamoDB Table resource."""
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")


# ---------------------------------------------------------------------------
# Helper
# ---------------------------------------------------------------------------


def _event(user_id, body_dict):
    """Build a minimal API Gateway REST event with Cognito authorizer claims."""
    return {
        "requestContext": {"authorizer": {"claims": {"sub": user_id}}},
        "body": json.dumps(body_dict),
    }


# ---------------------------------------------------------------------------
# TestDeviceToken
# ---------------------------------------------------------------------------


class TestDeviceToken:
    def test_registers_ios_token(self, dtl_handler, users):
        """Valid ios registration returns 200 and writes the item to Users table."""
        event = _event("u1", {"expo_token": "ExpoToken[abc]", "platform": "ios"})
        result = dtl_handler.lambda_handler(event, {})

        assert result["statusCode"] == 200
        body = json.loads(result["body"])
        assert body.get("ok") is True

        item = users.get_item(
            Key={"PK": "USER#u1", "SK": "DEVICE_TOKEN#ios"}
        ).get("Item")
        assert item is not None
        assert item["expo_token"] == "ExpoToken[abc]"

    def test_registers_android_token(self, dtl_handler, users):
        """Valid android registration returns 200 and writes the item to Users table."""
        event = _event("u2", {"expo_token": "ExpoToken[xyz]", "platform": "android"})
        result = dtl_handler.lambda_handler(event, {})

        assert result["statusCode"] == 200

        item = users.get_item(
            Key={"PK": "USER#u2", "SK": "DEVICE_TOKEN#android"}
        ).get("Item")
        assert item is not None
        assert item["expo_token"] == "ExpoToken[xyz]"

    def test_overwrites_existing_token(self, dtl_handler, users):
        """A second registration with a different token replaces the first."""
        event1 = _event("u3", {"expo_token": "ExpoToken[old]", "platform": "ios"})
        dtl_handler.lambda_handler(event1, {})

        event2 = _event("u3", {"expo_token": "ExpoToken[new]", "platform": "ios"})
        result = dtl_handler.lambda_handler(event2, {})

        assert result["statusCode"] == 200

        item = users.get_item(
            Key={"PK": "USER#u3", "SK": "DEVICE_TOKEN#ios"}
        ).get("Item")
        assert item["expo_token"] == "ExpoToken[new]"

    def test_missing_expo_token(self, dtl_handler):
        """Body with only platform (missing expo_token) returns 400."""
        event = _event("u4", {"platform": "ios"})
        result = dtl_handler.lambda_handler(event, {})

        assert result["statusCode"] == 400

    def test_missing_platform(self, dtl_handler):
        """Body with only expo_token (missing platform) returns 400."""
        event = _event("u5", {"expo_token": "ExpoToken[abc]"})
        result = dtl_handler.lambda_handler(event, {})

        assert result["statusCode"] == 400

    def test_invalid_platform(self, dtl_handler):
        """platform='web' is not a supported platform — returns 400 with error message."""
        event = _event("u6", {"expo_token": "ExpoToken[abc]", "platform": "web"})
        result = dtl_handler.lambda_handler(event, {})

        assert result["statusCode"] == 400
        body = json.loads(result["body"])
        assert "platform must be ios or android" in body.get("error", "")

    def test_invalid_json_body(self, dtl_handler):
        """Malformed JSON body returns 400."""
        event = {
            "requestContext": {"authorizer": {"claims": {"sub": "u7"}}},
            "body": "not json",
        }
        result = dtl_handler.lambda_handler(event, {})

        assert result["statusCode"] == 400

    def test_null_body(self, dtl_handler):
        """None/null body returns 400 (not a 500)."""
        event = {
            "requestContext": {"authorizer": {"claims": {"sub": "u8"}}},
            "body": None,
        }
        result = dtl_handler.lambda_handler(event, {})

        assert result["statusCode"] == 400

    def test_registered_at_is_iso_timestamp(self, dtl_handler, users):
        """The registered_at field stored in DynamoDB is an ISO 8601 UTC timestamp."""
        event = _event("u9", {"expo_token": "ExpoToken[ts]", "platform": "ios"})
        dtl_handler.lambda_handler(event, {})

        item = users.get_item(
            Key={"PK": "USER#u9", "SK": "DEVICE_TOKEN#ios"}
        ).get("Item")
        assert item is not None
        registered_at = item.get("registered_at", "")
        assert "T" in registered_at
        assert registered_at.endswith("Z")

    def test_google_backed_claims_store_token_under_profile_user_id(self, dtl_handler, users):
        users.put_item(
            Item={
                "PK": "USER#google-user-123",
                "SK": "PROFILE",
                "email": "google@example.com",
                "username": "google-user-123",
            }
        )
        event = {
            "requestContext": {
                "authorizer": {
                    "claims": {
                        "sub": "cognito-sub-456",
                        "email": "google@example.com",
                    }
                }
            },
            "body": json.dumps({"expo_token": "ExpoToken[google]", "platform": "ios"}),
        }

        result = dtl_handler.lambda_handler(event, {})

        assert result["statusCode"] == 200
        item = users.get_item(
            Key={"PK": "USER#google-user-123", "SK": "DEVICE_TOKEN#ios"}
        ).get("Item")
        assert item is not None
        assert item["expo_token"] == "ExpoToken[google]"
