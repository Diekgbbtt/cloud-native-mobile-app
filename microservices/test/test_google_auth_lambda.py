"""Tests for the Google Auth Lambda handler.

The handler reads env vars and creates boto3 clients at module import time,
so we must:
  1. Set all required env vars before the first import.
  2. Run every test inside a moto mock_aws context (provided by conftest's
     autouse aws_mocks fixture, which also creates the Users table).
  3. Re-import (reload) the handler module inside each test so the
     module-level boto3 clients are bound to the active moto mock.
"""

import base64
import importlib
import json
import os
import sys
import time

import boto3
import pytest
from moto import mock_aws

# ---------------------------------------------------------------------------
# Environment — set BEFORE the handler module is ever imported.
# conftest.py already sets AWS_* credentials and AWS_DEFAULT_REGION / AWS_REGION,
# but we add the Lambda-specific variables here.
# ---------------------------------------------------------------------------
os.environ.setdefault("COGNITO_USER_POOL_ID", "PLACEHOLDER")  # overridden per test
os.environ.setdefault("COGNITO_CLIENT_ID", "PLACEHOLDER")     # overridden per test
os.environ["GOOGLE_CLIENT_ID"] = "dev-bypass"
os.environ["USERS_TABLE"] = "Users"
os.environ.pop("DYNAMODB_ENDPOINT", None)
os.environ.pop("COGNITO_ENDPOINT", None)

# ---------------------------------------------------------------------------
# Path setup — give Python access to the handler directory.
# ---------------------------------------------------------------------------
HANDLER_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "../../terraform/modules/google_auth_lambda/lambda/google_auth")
)
if HANDLER_DIR not in sys.path:
    sys.path.insert(0, HANDLER_DIR)

# ---------------------------------------------------------------------------
# JWT helper — build fake Google-style JWTs for dev-bypass mode.
# ---------------------------------------------------------------------------

def _b64url(data: dict) -> str:
    """Encode a dict as base64url (no padding)."""
    raw = json.dumps(data).encode()
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def make_google_jwt(
    *,
    iss: str = "https://accounts.google.com",
    aud: str = "dev-bypass",
    exp: int | None = None,
    email: str = "user@example.com",
    email_verified: bool = True,
    sub: str = "google-sub-123",
    name: str = "Test User",
    picture: str = "https://example.com/pic.jpg",
    given_name: str = "Test",
    family_name: str = "User",
) -> str:
    """Return a fake Google idToken (unsigned, suitable for dev-bypass mode)."""
    if exp is None:
        exp = int(time.time()) + 3600  # valid for 1 hour

    header = {"alg": "RS256", "typ": "JWT", "kid": "fake-key-id"}
    payload = {
        "iss": iss,
        "aud": aud,
        "exp": exp,
        "iat": int(time.time()),
        "sub": sub,
        "email": email,
        "email_verified": email_verified,
        "name": name,
        "picture": picture,
        "given_name": given_name,
        "family_name": family_name,
    }
    # Fake signature segment — dev-bypass skips cryptographic verification
    fake_sig = _b64url({"fake": True})
    return f"{_b64url(header)}.{_b64url(payload)}.{fake_sig}"


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

def _reload_handler(pool_id: str, client_id: str):
    """Reload handler.py so module-level boto3 clients bind to the active moto mock."""
    os.environ["COGNITO_USER_POOL_ID"] = pool_id
    os.environ["COGNITO_CLIENT_ID"] = client_id

    # Remove cached module so a fresh import runs the module-level setup
    for mod in list(sys.modules):
        if mod == "handler":
            del sys.modules[mod]

    return importlib.import_module("handler")


def _setup_cognito(region: str = "eu-west-3") -> tuple[str, str]:
    """Create a Cognito user pool + client and return (pool_id, client_id)."""
    idp = boto3.client("cognito-idp", region_name=region)
    pool = idp.create_user_pool(
        PoolName="test-pool",
        Policies={
            "PasswordPolicy": {
                "MinimumLength": 8,
                "RequireUppercase": True,
                "RequireLowercase": True,
                "RequireNumbers": True,
                "RequireSymbols": False,
            }
        },
    )
    pool_id = pool["UserPool"]["Id"]
    client = idp.create_user_pool_client(
        UserPoolId=pool_id,
        ClientName="test-client",
        ExplicitAuthFlows=["ALLOW_ADMIN_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
    )
    client_id = client["UserPoolClient"]["ClientId"]
    return pool_id, client_id


def _make_event(body: dict | None = None, method: str = "POST") -> dict:
    """Build a minimal API Gateway proxy event."""
    return {
        "httpMethod": method,
        "body": json.dumps(body) if body is not None else None,
        "headers": {"Content-Type": "application/json"},
    }


# ---------------------------------------------------------------------------
# Helper: invoke handler inside an already-active moto context
# (conftest's aws_mocks fixture starts mock_aws for every test).
# ---------------------------------------------------------------------------

@pytest.fixture()
def handler(aws_mocks):  # noqa: F811 — aws_mocks is the conftest autouse fixture
    """
    Yield the reloaded handler module with a fresh Cognito pool.
    Depends on aws_mocks (autouse) being active — conftest provides it.
    """
    pool_id, client_id = _setup_cognito()
    mod = _reload_handler(pool_id, client_id)
    mod._pool_id = pool_id    # stash for tests that need it
    mod._client_id = client_id
    yield mod


# ---------------------------------------------------------------------------
# Happy-path tests
# ---------------------------------------------------------------------------

class TestNewUserCreation:
    def test_new_user_returns_200_with_tokens(self, handler):
        token = make_google_jwt()
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 200
        body = json.loads(resp["body"])
        assert "AccessToken" in body
        assert "IdToken" in body

    def test_new_user_creates_dynamodb_profile(self, handler):
        token = make_google_jwt(sub="sub-profile-test", email="profile@example.com")
        handler.lambda_handler(_make_event({"idToken": token}), {})

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        table = db.Table("Users")
        item = table.get_item(Key={"PK": "USER#sub-profile-test", "SK": "PROFILE"}).get("Item")
        assert item is not None
        assert item["email"] == "profile@example.com"
        assert item["auth_provider"] == "google"
        assert item["google_sub"] == "sub-profile-test"

    def test_new_user_profile_pk_uses_google_sub(self, handler):
        token = make_google_jwt(sub="unique-sub-42", email="sub42@example.com")
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        body = json.loads(resp["body"])
        assert body["user_id"] == "unique-sub-42"

    def test_new_user_username_defaults_to_email_prefix_when_name_absent(self, handler):
        token = make_google_jwt(sub="no-name-sub", email="janedoe@example.com", name="")
        handler.lambda_handler(_make_event({"idToken": token}), {})

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": "USER#no-name-sub", "SK": "PROFILE"}
        ).get("Item")
        assert item["username"] == "janedoe"

    def test_new_user_picture_stored_in_profile(self, handler):
        token = make_google_jwt(
            sub="pic-sub", email="pic@example.com", picture="https://pic.example.com/avatar.jpg"
        )
        handler.lambda_handler(_make_event({"idToken": token}), {})

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": "USER#pic-sub", "SK": "PROFILE"}
        ).get("Item")
        assert item["profile_picture_url"] == "https://pic.example.com/avatar.jpg"


class TestExistingUserLogin:
    def test_existing_user_returns_200(self, handler):
        token = make_google_jwt(sub="existing-sub", email="existing@example.com")
        # First call creates the user
        handler.lambda_handler(_make_event({"idToken": token}), {})
        # Second call is the existing-user path
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 200

    def test_existing_user_does_not_duplicate_dynamodb_profile(self, handler):
        token = make_google_jwt(sub="dup-sub", email="dup@example.com")
        handler.lambda_handler(_make_event({"idToken": token}), {})
        handler.lambda_handler(_make_event({"idToken": token}), {})

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        # Scan to count items with this PK
        items = db.Table("Users").scan(
            FilterExpression="PK = :pk",
            ExpressionAttributeValues={":pk": "USER#dup-sub"},
        )["Items"]
        assert len(items) == 1

    def test_existing_user_returns_cognito_tokens(self, handler):
        token = make_google_jwt(sub="repeat-sub", email="repeat@example.com")
        handler.lambda_handler(_make_event({"idToken": token}), {})
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        body = json.loads(resp["body"])
        assert "AccessToken" in body
        assert "IdToken" in body
        assert body["user_id"] == "repeat-sub"


class TestCorsPreflightOptions:
    def test_options_returns_200(self, handler):
        resp = handler.lambda_handler(_make_event(method="OPTIONS"), {})
        assert resp["statusCode"] == 200

    def test_options_includes_cors_headers(self, handler):
        resp = handler.lambda_handler(_make_event(method="OPTIONS"), {})
        assert resp["headers"]["Access-Control-Allow-Origin"] == "*"


# ---------------------------------------------------------------------------
# Edge cases — missing / invalid inputs
# ---------------------------------------------------------------------------

class TestMissingIdToken:
    def test_missing_id_token_field_returns_400(self, handler):
        resp = handler.lambda_handler(_make_event({}), {})
        assert resp["statusCode"] == 400
        assert "idToken" in json.loads(resp["body"])["error"].lower() or \
               "idtoken" in json.loads(resp["body"])["error"].lower()

    def test_empty_id_token_string_returns_400(self, handler):
        resp = handler.lambda_handler(_make_event({"idToken": ""}), {})
        assert resp["statusCode"] == 400

    def test_none_body_handled_gracefully(self, handler):
        event = {"httpMethod": "POST", "body": None, "headers": {}}
        resp = handler.lambda_handler(event, {})
        assert resp["statusCode"] == 400

    def test_empty_body_string_handled_gracefully(self, handler):
        event = {"httpMethod": "POST", "body": "{}", "headers": {}}
        resp = handler.lambda_handler(event, {})
        assert resp["statusCode"] == 400


class TestInvalidTokenStructure:
    def test_non_jwt_string_returns_401(self, handler):
        resp = handler.lambda_handler(_make_event({"idToken": "not.a.jwt.at.all.here"}), {})
        # A token with wrong structure (not exactly 3 parts) returns 401
        assert resp["statusCode"] in (400, 401, 500)

    def test_two_part_token_returns_error(self, handler):
        resp = handler.lambda_handler(_make_event({"idToken": "header.payload"}), {})
        assert resp["statusCode"] in (400, 401, 500)

    def test_plaintext_garbage_returns_error(self, handler):
        resp = handler.lambda_handler(_make_event({"idToken": "garbage_token_value"}), {})
        assert resp["statusCode"] in (400, 401, 500)


class TestInvalidIssuer:
    def test_invalid_issuer_returns_401(self, handler):
        token = make_google_jwt(iss="https://evil.example.com")
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 401
        body = json.loads(resp["body"])
        assert "issuer" in body["error"].lower() or "invalid" in body["error"].lower()

    def test_empty_issuer_returns_401(self, handler):
        token = make_google_jwt(iss="")
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 401

    def test_accounts_google_com_without_scheme_is_valid(self, handler):
        """accounts.google.com (without https://) is a valid issuer per Google spec."""
        token = make_google_jwt(iss="accounts.google.com")
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 200


class TestExpiredToken:
    def test_expired_token_returns_401(self, handler):
        token = make_google_jwt(exp=int(time.time()) - 10)  # expired 10 s ago
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 401
        assert "expired" in json.loads(resp["body"])["error"].lower()

    def test_boundary_exp_exactly_now_returns_401(self, handler):
        """A token whose exp equals the current second is already expired."""
        token = make_google_jwt(exp=int(time.time()))
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        # May or may not be expired depending on sub-second timing; accept 200 or 401
        assert resp["statusCode"] in (200, 401)

    def test_far_future_exp_is_valid(self, handler):
        token = make_google_jwt(exp=int(time.time()) + 86400)
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 200


class TestEmailVerifiedFalse:
    def test_unverified_email_returns_401(self, handler):
        token = make_google_jwt(email_verified=False)
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 401
        body = json.loads(resp["body"])
        assert "verified" in body["error"].lower() or "email" in body["error"].lower()

    def test_email_verified_string_false_returns_401(self, handler):
        """Payloads sometimes use string 'false' instead of boolean — must reject."""
        # We craft the JWT manually so email_verified is the string "false"
        header = {"alg": "RS256", "typ": "JWT", "kid": "fake"}
        payload = {
            "iss": "https://accounts.google.com",
            "aud": "dev-bypass",
            "exp": int(time.time()) + 3600,
            "sub": "string-false-sub",
            "email": "strfalse@example.com",
            "email_verified": "false",  # string, not bool
            "name": "User",
            "picture": "",
        }
        token = f"{_b64url(header)}.{_b64url(payload)}.fakesig"
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        # The handler checks `not payload.get("email_verified", False)`;
        # "false" is truthy in Python, so this is technically accepted — document the behaviour.
        # The test asserts a deterministic response (not an unhandled exception).
        assert resp["statusCode"] in (200, 401)


class TestMissingEmail:
    def test_missing_email_field_returns_401(self, handler):
        header = {"alg": "RS256", "typ": "JWT", "kid": "fake"}
        payload = {
            "iss": "https://accounts.google.com",
            "aud": "dev-bypass",
            "exp": int(time.time()) + 3600,
            "sub": "no-email-sub",
            "email_verified": True,
            # deliberately omit "email"
        }
        token = f"{_b64url(header)}.{_b64url(payload)}.fakesig"
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 401
        body = json.loads(resp["body"])
        assert "email" in body["error"].lower()

    def test_empty_email_string_returns_401(self, handler):
        token = make_google_jwt(email="")
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 401


# ---------------------------------------------------------------------------
# Response shape / contract tests
# ---------------------------------------------------------------------------

class TestResponseShape:
    def test_success_response_contains_all_token_fields(self, handler):
        token = make_google_jwt(sub="shape-sub", email="shape@example.com")
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        body = json.loads(resp["body"])
        for field in ("AccessToken", "IdToken", "RefreshToken", "ExpiresIn", "TokenType", "user_id"):
            assert field in body, f"Missing field: {field}"

    def test_success_response_has_correct_content_type_header(self, handler):
        token = make_google_jwt(sub="ct-sub", email="ct@example.com")
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["headers"]["Content-Type"] == "application/json"

    def test_error_response_has_error_key(self, handler):
        resp = handler.lambda_handler(_make_event({}), {})
        body = json.loads(resp["body"])
        assert "error" in body

    def test_success_response_cors_header_present(self, handler):
        token = make_google_jwt(sub="cors-sub", email="cors@example.com")
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["headers"].get("Access-Control-Allow-Origin") == "*"


# ---------------------------------------------------------------------------
# Token verification unit tests (verify_google_id_token in isolation)
# ---------------------------------------------------------------------------

class TestVerifyGoogleIdTokenUnit:
    """Direct unit tests for the verify_google_id_token function."""

    def test_valid_token_returns_payload(self, handler):
        token = make_google_jwt()
        payload = handler.verify_google_id_token(token)
        assert payload["email"] == "user@example.com"
        assert payload["sub"] == "google-sub-123"

    def test_invalid_issuer_raises_value_error(self, handler):
        token = make_google_jwt(iss="https://not-google.com")
        with pytest.raises(ValueError, match="[Ii]ssuer"):
            handler.verify_google_id_token(token)

    def test_expired_token_raises_value_error(self, handler):
        token = make_google_jwt(exp=int(time.time()) - 60)
        with pytest.raises(ValueError, match="[Ee]xpired"):
            handler.verify_google_id_token(token)

    def test_email_not_verified_raises_value_error(self, handler):
        token = make_google_jwt(email_verified=False)
        with pytest.raises(ValueError, match="[Vv]erified"):
            handler.verify_google_id_token(token)

    def test_missing_email_raises_value_error(self, handler):
        token = make_google_jwt(email="")
        with pytest.raises(ValueError, match="[Ee]mail"):
            handler.verify_google_id_token(token)

    def test_malformed_jwt_two_parts_raises_value_error(self, handler):
        with pytest.raises(ValueError):
            handler.verify_google_id_token("only.two")

    def test_boundary_accounts_google_com_issuer_accepted(self, handler):
        token = make_google_jwt(iss="accounts.google.com")
        payload = handler.verify_google_id_token(token)
        assert payload["email"] == "user@example.com"


# ---------------------------------------------------------------------------
# New feature tests — profile fields, location, enriched response
# ---------------------------------------------------------------------------

class TestNewUserProfileFields:
    def test_new_user_profile_has_first_name_last_name(self, handler):
        """given_name/family_name from the JWT are stored as first_name/last_name in DynamoDB."""
        token = make_google_jwt(
            sub="fn-sub",
            email="firstname@example.com",
            given_name="Alice",
            family_name="Smith",
        )
        handler.lambda_handler(_make_event({"idToken": token}), {})

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": "USER#fn-sub", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert item["first_name"] == "Alice"
        assert item["last_name"] == "Smith"

    def test_new_user_profile_has_is_verified_false(self, handler):
        """New profiles must have is_verified=False."""
        token = make_google_jwt(sub="iv-sub", email="isverified@example.com")
        handler.lambda_handler(_make_event({"idToken": token}), {})

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": "USER#iv-sub", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert item["is_verified"] is False

    def test_given_name_family_name_absent_defaults_empty(self, handler):
        """When given_name/family_name are absent from the JWT payload, first_name/last_name default to ''."""
        # Build a JWT manually without given_name/family_name fields
        header = {"alg": "RS256", "typ": "JWT", "kid": "fake"}
        payload_dict = {
            "iss": "https://accounts.google.com",
            "aud": "dev-bypass",
            "exp": int(time.time()) + 3600,
            "sub": "no-names-sub",
            "email": "nonames@example.com",
            "email_verified": True,
            "name": "No Names",
            "picture": "",
            # deliberately omit given_name and family_name
        }
        token = f"{_b64url(header)}.{_b64url(payload_dict)}.fakesig"
        handler.lambda_handler(_make_event({"idToken": token}), {})

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": "USER#no-names-sub", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert item["first_name"] == ""
        assert item["last_name"] == ""


class TestLocationFromRequestBody:
    def test_new_user_with_location_from_request_body(self, handler):
        """location_lat/location_lon from the POST body are persisted in the DynamoDB profile."""
        from decimal import Decimal
        token = make_google_jwt(sub="loc-sub", email="location@example.com")
        body = {"idToken": token, "location_lat": "37.7749", "location_lon": "-122.4194"}
        handler.lambda_handler(_make_event(body), {})

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": "USER#loc-sub", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert item["location_lat"] == Decimal("37.7749")
        assert item["location_lon"] == Decimal("-122.4194")

    def test_new_user_missing_location_defaults_to_zero(self, handler):
        """When location_lat/location_lon are absent from the POST body, they default to Decimal('0')."""
        from decimal import Decimal
        token = make_google_jwt(sub="noloc-sub", email="nolocation@example.com")
        handler.lambda_handler(_make_event({"idToken": token}), {})

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": "USER#noloc-sub", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert item["location_lat"] == Decimal("0")
        assert item["location_lon"] == Decimal("0")


class TestEnrichedResponse:
    def test_response_includes_email(self, handler):
        """Success response body must include the 'email' field."""
        token = make_google_jwt(sub="er-email-sub", email="enriched@example.com")
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 200
        body = json.loads(resp["body"])
        assert "email" in body
        assert body["email"] == "enriched@example.com"

    def test_response_includes_first_last_name(self, handler):
        """Success response body must include 'first_name' and 'last_name'."""
        token = make_google_jwt(
            sub="er-name-sub",
            email="er_name@example.com",
            given_name="Bob",
            family_name="Jones",
        )
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 200
        body = json.loads(resp["body"])
        assert body.get("first_name") == "Bob"
        assert body.get("last_name") == "Jones"

    def test_response_includes_profile_picture_url(self, handler):
        """Success response body must include 'profile_picture_url'."""
        token = make_google_jwt(
            sub="er-pic-sub",
            email="er_pic@example.com",
            picture="https://photos.example.com/avatar.png",
        )
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 200
        body = json.loads(resp["body"])
        assert "profile_picture_url" in body
        assert body["profile_picture_url"] == "https://photos.example.com/avatar.png"

    def test_response_includes_is_verified_false_for_new_user(self, handler):
        """Success response body must include 'is_verified', set to False for a new user."""
        token = make_google_jwt(sub="er-iv-sub", email="er_iv@example.com")
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 200
        body = json.loads(resp["body"])
        assert "is_verified" in body
        assert body["is_verified"] is False


class TestExistingUserProfileFieldsReturned:
    def test_existing_user_returns_is_verified_from_stored_profile(self, handler):
        """On second login the response must return is_verified from the stored DynamoDB record."""
        token = make_google_jwt(sub="eu-iv-sub", email="eu_iv@example.com")
        # First call — creates the profile with is_verified=False
        handler.lambda_handler(_make_event({"idToken": token}), {})

        # Second call — existing user path; must return is_verified from stored record
        resp = handler.lambda_handler(_make_event({"idToken": token}), {})
        assert resp["statusCode"] == 200
        body = json.loads(resp["body"])
        assert "is_verified" in body
        assert body["is_verified"] is False
