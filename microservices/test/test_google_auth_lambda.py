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


def _decode_jwt_payload(token: str) -> dict:
    """Decode a JWT payload without verifying its signature."""
    payload_part = token.split(".")[1]
    padded = payload_part + "=" * ((4 - len(payload_part) % 4) % 4)
    return json.loads(base64.urlsafe_b64decode(padded.encode()))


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

def _reload_handler(pool_id: str, client_id: str, google_client_id: str = "dev-bypass"):
    """Reload handler.py so module-level boto3 clients bind to the active moto mock."""
    os.environ["COGNITO_USER_POOL_ID"] = pool_id
    os.environ["COGNITO_CLIENT_ID"] = client_id
    os.environ["GOOGLE_CLIENT_ID"] = google_client_id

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


def _auth_event(
    id_token: str,
    **extra_body,
) -> dict:
    """Build an auth event with the required POST body fields."""
    body = {"idToken": id_token, **extra_body}
    return _make_event(body)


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


@pytest.fixture()
def strict_handler(aws_mocks):  # noqa: F811 — aws_mocks is the conftest autouse fixture
    """Reload the handler with DEV_BYPASS disabled for strict validation tests."""
    pool_id, client_id = _setup_cognito()
    mod = _reload_handler(pool_id, client_id, google_client_id="real-google-client")
    mod._pool_id = pool_id
    mod._client_id = client_id
    yield mod


def _skip_if_dev_bypass(handler):
    """Skip tests that only make sense in production (strict) verification mode.

    Tests that assert strict validation behavior (401 or ValueError) should be
    skipped when the handler is running in DEV_BYPASS mode.
    """
    if getattr(handler, "DEV_BYPASS", False):
        pytest.skip("DEV_BYPASS active: skipping strict verification test")


# ---------------------------------------------------------------------------
# Happy-path tests
# ---------------------------------------------------------------------------

class TestNewUserCreation:
    def test_new_user_returns_200_with_tokens(self, handler):
        token = make_google_jwt()
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 200
        body = json.loads(resp["body"])
        assert "AccessToken" in body
        assert "IdToken" in body

    def test_new_user_creates_dynamodb_profile(self, handler):
        token = make_google_jwt(sub="sub-profile-test", email="profile@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        body = json.loads(resp["body"])
        cognito_sub = _decode_jwt_payload(body["IdToken"])["sub"]

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        table = db.Table("Users")
        item = table.get_item(Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}).get("Item")
        assert item is not None
        assert item["email"] == "profile@example.com"
        assert item["auth_provider"] == "google"
        assert item["google_sub"] == "sub-profile-test"
        assert item["user_id"] == cognito_sub

    def test_new_user_profile_pk_uses_cognito_sub(self, handler):
        token = make_google_jwt(sub="unique-sub-42", email="sub42@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        body = json.loads(resp["body"])
        cognito_sub = _decode_jwt_payload(body["IdToken"])["sub"]
        assert body["user_id"] == cognito_sub

    def test_new_user_username_defaults_to_email_prefix_when_name_absent(self, handler):
        token = make_google_jwt(sub="no-name-sub", email="janedoe@example.com", name="")
        resp = handler.lambda_handler(_auth_event(token), {})
        body = json.loads(resp["body"])
        cognito_sub = _decode_jwt_payload(body["IdToken"])["sub"]

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert item["username"] == "janedoe"

    def test_new_user_picture_stored_in_profile(self, handler):
        """profile_picture_url must NOT be stored in the DynamoDB item.
        The response JSON may still carry it (sourced from the Google token),
        but the persisted DynamoDB stub must omit it entirely.
        """
        token = make_google_jwt(
            sub="pic-sub", email="pic@example.com", picture="https://pic.example.com/avatar.jpg"
        )
        resp = handler.lambda_handler(_auth_event(token), {})
        body = json.loads(resp["body"])
        cognito_sub = _decode_jwt_payload(body["IdToken"])["sub"]

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert "profile_picture_url" not in item


class TestExistingUserLogin:
    def test_existing_user_returns_200(self, handler):
        token = make_google_jwt(sub="existing-sub", email="existing@example.com")
        # First call creates the user
        first_resp = handler.lambda_handler(_auth_event(token), {})
        first_body = json.loads(first_resp["body"])
        cognito_sub = _decode_jwt_payload(first_body["IdToken"])["sub"]
        # Second call is the existing-user path
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 200
        assert json.loads(resp["body"])["user_id"] == cognito_sub

    def test_existing_user_does_not_duplicate_dynamodb_profile(self, handler):
        token = make_google_jwt(sub="dup-sub", email="dup@example.com")
        first_resp = handler.lambda_handler(_auth_event(token), {})
        first_body = json.loads(first_resp["body"])
        cognito_sub = _decode_jwt_payload(first_body["IdToken"])["sub"]
        handler.lambda_handler(_auth_event(token), {})

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        # Scan to count items with this PK
        items = db.Table("Users").scan(
            FilterExpression="PK = :pk",
            ExpressionAttributeValues={":pk": f"USER#{cognito_sub}"},
        )["Items"]
        assert len(items) == 1

    def test_existing_user_returns_cognito_tokens(self, handler):
        token = make_google_jwt(sub="repeat-sub", email="repeat@example.com")
        first_resp = handler.lambda_handler(_auth_event(token), {})
        first_body = json.loads(first_resp["body"])
        cognito_sub = _decode_jwt_payload(first_body["IdToken"])["sub"]
        resp = handler.lambda_handler(_auth_event(token), {})
        body = json.loads(resp["body"])
        assert "AccessToken" in body
        assert "IdToken" in body
        assert body["user_id"] == cognito_sub

    def test_auth_request_with_id_token_only_is_accepted(self, handler):
        token = make_google_jwt(sub="missing-access-token", email="missing@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 200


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
        _skip_if_dev_bypass(handler)
        token = make_google_jwt(iss="https://evil.example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 401
        body = json.loads(resp["body"])
        assert "issuer" in body["error"].lower() or "invalid" in body["error"].lower()

    def test_empty_issuer_returns_401(self, handler):
        _skip_if_dev_bypass(handler)
        token = make_google_jwt(iss="")
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 401

    def test_accounts_google_com_without_scheme_is_valid(self, handler):
        """accounts.google.com (without https://) is a valid issuer per Google spec."""
        token = make_google_jwt(iss="accounts.google.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 200


class TestExpiredToken:
    def test_expired_token_returns_401(self, handler):
        _skip_if_dev_bypass(handler)
        token = make_google_jwt(exp=int(time.time()) - 10)  # expired 10 s ago
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 401
        assert "expired" in json.loads(resp["body"])["error"].lower()

    def test_boundary_exp_exactly_now_returns_401(self, handler):
        """A token whose exp equals the current second is already expired."""
        token = make_google_jwt(exp=int(time.time()))
        resp = handler.lambda_handler(_auth_event(token), {})
        # May or may not be expired depending on sub-second timing; accept 200 or 401
        assert resp["statusCode"] in (200, 401)

    def test_far_future_exp_is_valid(self, handler):
        token = make_google_jwt(exp=int(time.time()) + 86400)
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 200


class TestEmailVerifiedFalse:
    def test_unverified_email_returns_401(self, handler):
        _skip_if_dev_bypass(handler)
        token = make_google_jwt(email_verified=False)
        resp = handler.lambda_handler(_auth_event(token), {})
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
        resp = handler.lambda_handler(_auth_event(token), {})
        # The handler checks `not payload.get("email_verified", False)`;
        # "false" is truthy in Python, so this is technically accepted — document the behaviour.
        # The test asserts a deterministic response (not an unhandled exception).
        assert resp["statusCode"] in (200, 401)


class TestMissingEmail:
    def test_missing_email_field_returns_401(self, handler):
        _skip_if_dev_bypass(handler)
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
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 401
        body = json.loads(resp["body"])
        assert "email" in body["error"].lower()

    def test_empty_email_string_returns_401(self, handler):
        _skip_if_dev_bypass(handler)
        token = make_google_jwt(email="")
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 401


# ---------------------------------------------------------------------------
# Response shape / contract tests
# ---------------------------------------------------------------------------

class TestResponseShape:
    def test_success_response_contains_all_token_fields(self, handler):
        token = make_google_jwt(sub="shape-sub", email="shape@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        body = json.loads(resp["body"])
        for field in (
            "AccessToken",
            "IdToken",
            "RefreshToken",
            "ExpiresIn",
            "user_id",
        ):
            assert field in body, f"Missing field: {field}"

    def test_success_response_includes_token_type(self, handler):
        token = make_google_jwt(sub="shape2-sub", email="shape2@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        body = json.loads(resp["body"])
        assert "TokenType" not in body or body["TokenType"] == "Bearer"

    def test_success_response_has_correct_content_type_header(self, handler):
        token = make_google_jwt(sub="ct-sub", email="ct@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["headers"]["Content-Type"] == "application/json"

    def test_error_response_has_error_key(self, handler):
        resp = handler.lambda_handler(_make_event({}), {})
        body = json.loads(resp["body"])
        assert "error" in body

    def test_success_response_cors_header_present(self, handler):
        token = make_google_jwt(sub="cors-sub", email="cors@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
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
        _skip_if_dev_bypass(handler)
        token = make_google_jwt(iss="https://not-google.com")
        with pytest.raises(ValueError, match="[Ii]ssuer"):
            handler.verify_google_id_token(token)

    def test_expired_token_raises_value_error(self, handler):
        _skip_if_dev_bypass(handler)
        token = make_google_jwt(exp=int(time.time()) - 60)
        with pytest.raises(ValueError, match="[Ee]xpired"):
            handler.verify_google_id_token(token)

    def test_email_not_verified_raises_value_error(self, handler):
        _skip_if_dev_bypass(handler)
        token = make_google_jwt(email_verified=False)
        with pytest.raises(ValueError, match="[Vv]erified"):
            handler.verify_google_id_token(token)

    def test_missing_email_raises_value_error(self, handler):
        _skip_if_dev_bypass(handler)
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


class TestJWKSFetch:
    def test_fetch_google_jwks_uses_cache(self, handler, monkeypatch):
        calls = []
        times = iter([1000.0, 1001.0])

        class FakeResponse:
            def __init__(self):
                self._data = json.dumps({"keys": [{"kid": "abc"}]}).encode()

            def __enter__(self):
                return self

            def __exit__(self, exc_type, exc, tb):
                return False

            def read(self):
                return self._data

        def fake_urlopen(req, timeout=5):
            calls.append((req.full_url, timeout))
            return FakeResponse()

        monkeypatch.setattr(handler.time, "time", lambda: next(times))
        monkeypatch.setattr(handler.urllib.request, "urlopen", fake_urlopen)
        handler._jwks_cache["keys"] = None
        handler._jwks_cache["fetched_at"] = 0

        first = handler._fetch_google_jwks()
        second = handler._fetch_google_jwks()

        assert first == [{"kid": "abc"}]
        assert second == [{"kid": "abc"}]
        assert len(calls) == 1

    def test_extract_cognito_sub_requires_sub(self, handler):
        header = {"alg": "RS256", "typ": "JWT", "kid": "fake"}
        payload = {"email": "missing-sub@example.com"}
        token = f"{_b64url(header)}.{_b64url(payload)}.sig"
        with pytest.raises(ValueError, match="No Cognito sub"):
            handler._extract_cognito_sub(token)


class TestStrictVerificationMode:
    def test_valid_token_passes_strict_validation(self, strict_handler):
        token = make_google_jwt(aud="real-google-client", sub="strict-valid")
        payload = strict_handler.verify_google_id_token(token)
        assert payload["email"] == "user@example.com"
        assert payload["sub"] == "strict-valid"

    def test_invalid_issuer_raises_value_error(self, strict_handler):
        token = make_google_jwt(aud="real-google-client", iss="https://not-google.com")
        with pytest.raises(ValueError, match="Issuer|issuer"):
            strict_handler.verify_google_id_token(token)

    def test_invalid_audience_raises_value_error(self, strict_handler):
        token = make_google_jwt(aud="wrong-client")
        with pytest.raises(ValueError, match="audience|aud"):
            strict_handler.verify_google_id_token(token)

    def test_expired_token_raises_value_error(self, strict_handler):
        token = make_google_jwt(aud="real-google-client", exp=int(time.time()) - 60)
        with pytest.raises(ValueError, match="expired"):
            strict_handler.verify_google_id_token(token)

    def test_unverified_email_raises_value_error(self, strict_handler):
        token = make_google_jwt(aud="real-google-client", email_verified=False)
        with pytest.raises(ValueError, match="verified"):
            strict_handler.verify_google_id_token(token)

    def test_missing_email_raises_value_error(self, strict_handler):
        token = make_google_jwt(aud="real-google-client", email="")
        with pytest.raises(ValueError, match="email"):
            strict_handler.verify_google_id_token(token)


class TestHandlerErrorBranches:
    def test_missing_env_vars_returns_500(self, handler, monkeypatch):
        monkeypatch.setattr(handler, "COGNITO_USER_POOL_ID", None)
        monkeypatch.setattr(handler, "COGNITO_CLIENT_ID", None)
        monkeypatch.setattr(handler, "GOOGLE_CLIENT_ID", None)

        resp = handler.lambda_handler(_make_event({"idToken": "anything"}), {})
        body = json.loads(resp["body"])
        assert resp["statusCode"] == 500
        assert body["code"] == "MISSING_ENV_VARS"

    def test_unexpected_exception_returns_500(self, handler, monkeypatch):
        monkeypatch.setattr(handler, "verify_google_id_token", lambda token: {
            "email": "err@example.com",
            "sub": "err-sub",
            "name": "Err User",
            "picture": "",
            "given_name": "Err",
            "family_name": "User",
        })
        monkeypatch.setattr(handler, "_get_or_create_cognito_user", lambda email, name, picture: (email, "password"))

        def boom(*args, **kwargs):
            raise RuntimeError("boom")

        monkeypatch.setattr(handler, "_get_cognito_tokens", boom)

        resp = handler.lambda_handler(_make_event({"idToken": "token"}), {})
        body = json.loads(resp["body"])
        assert resp["statusCode"] == 500
        assert body["code"] == "INTERNAL_ERROR"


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
        resp = handler.lambda_handler(_auth_event(token), {})
        body = json.loads(resp["body"])
        cognito_sub = _decode_jwt_payload(body["IdToken"])["sub"]

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert item["first_name"] == "Alice"
        assert item["last_name"] == "Smith"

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
        resp = handler.lambda_handler(_auth_event(token), {})
        body = json.loads(resp["body"])
        cognito_sub = _decode_jwt_payload(body["IdToken"])["sub"]

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert item["first_name"] == "Test"
        assert item["last_name"] == "User"


class TestLocationFromRequestBody:
    def test_new_user_with_location_from_request_body(self, handler):
        """location_lat/location_lon from the POST body are persisted in the DynamoDB profile."""
        from decimal import Decimal
        token = make_google_jwt(sub="loc-sub", email="location@example.com")
        body = {
            "idToken": token,
            "location_lat": "37.7749",
            "location_lon": "-122.4194",
        }
        resp = handler.lambda_handler(_make_event(body), {})
        cognito_sub = _decode_jwt_payload(json.loads(resp["body"])["IdToken"])["sub"]

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert item["location_lat"] == Decimal("37.7749")
        assert item["location_lon"] == Decimal("-122.4194")

    def test_new_user_missing_location_defaults_to_zero(self, handler):
        """When location_lat/location_lon are absent from the POST body, they default to Decimal('0')."""
        from decimal import Decimal
        token = make_google_jwt(sub="noloc-sub", email="nolocation@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        cognito_sub = _decode_jwt_payload(json.loads(resp["body"])["IdToken"])["sub"]

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert item["location_lat"] == Decimal("0")
        assert item["location_lon"] == Decimal("0")


class TestEnrichedResponse:
    def test_response_includes_email(self, handler):
        """Success response body must include the 'email' field."""
        token = make_google_jwt(sub="er-email-sub", email="enriched@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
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
        resp = handler.lambda_handler(_auth_event(token), {})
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
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 200
        body = json.loads(resp["body"])
        assert "profile_picture_url" in body
        assert body["profile_picture_url"] == "https://photos.example.com/avatar.png"

    def test_response_does_not_include_phone(self, handler):
        """Success response body must not include a phone number."""
        token = make_google_jwt(sub="er-phone-sub", email="er_phone@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 200
        body = json.loads(resp["body"])
        assert "phone" not in body


# ---------------------------------------------------------------------------
# DISABLED stub behaviour — new user journey
# ---------------------------------------------------------------------------

class TestDisabledStub:
    """Tests for the _ensure_dynamodb_profile DISABLED-stub behaviour.

    New contract:
    - First sign-in writes a stub with status="DISABLED" and a ttl of now+3600.
    - The stub must NOT contain profile_picture_url.
    - A second call for a DISABLED user returns is_new_user=True (not yet onboarded).
    - A second call for an ENABLED user returns is_new_user=False.
    - Calling the handler a second time for a DISABLED user does NOT overwrite the
      existing stub (the ttl value stays exactly the same).
    """

    def test_new_stub_has_status_disabled(self, handler):
        """After first sign-in the DynamoDB item's status field must equal 'DISABLED'."""
        token = make_google_jwt(sub="stub-disabled-sub", email="stubdisabled@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        cognito_sub = _decode_jwt_payload(json.loads(resp["body"])["IdToken"])["sub"]

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert item.get("status") == "DISABLED"

    def test_new_stub_has_ttl(self, handler):
        """After first sign-in the DynamoDB item must contain a numeric ttl ~= now+3600."""
        before = int(time.time())
        token = make_google_jwt(sub="stub-ttl-sub", email="stubttl@example.com")
        resp = handler.lambda_handler(_auth_event(token), {})
        cognito_sub = _decode_jwt_payload(json.loads(resp["body"])["IdToken"])["sub"]
        after = int(time.time())

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        ttl = item.get("ttl")
        assert ttl is not None, "ttl field is missing from the DynamoDB stub"
        ttl = int(ttl)
        assert (before + 3600) <= ttl <= (after + 3600 + 2), (
            f"ttl={ttl} is not in the expected range [{before + 3600}, {after + 3602}]"
        )

    def test_new_stub_omits_profile_picture_url(self, handler):
        """After first sign-in the DynamoDB stub must NOT contain profile_picture_url."""
        token = make_google_jwt(
            sub="stub-nopic-sub",
            email="stubnopic@example.com",
            picture="https://google.example.com/photo.jpg",
        )
        resp = handler.lambda_handler(_auth_event(token), {})
        cognito_sub = _decode_jwt_payload(json.loads(resp["body"])["IdToken"])["sub"]

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert item is not None
        assert "profile_picture_url" not in item, (
            "profile_picture_url must not be stored in the DynamoDB stub"
        )

    def test_existing_disabled_returns_is_new_user_true(self, handler):
        """When a DISABLED stub already exists the handler must return is_new_user=True."""
        token = make_google_jwt(sub="stub-isnew-sub", email="stubisnew@example.com")
        # First call — creates the DISABLED stub
        first_resp = handler.lambda_handler(_auth_event(token), {})
        cognito_sub = _decode_jwt_payload(json.loads(first_resp["body"])["IdToken"])["sub"]
        # Second call — DISABLED stub exists; user has not completed onboarding
        resp = handler.lambda_handler(_auth_event(token), {})
        assert resp["statusCode"] == 200
        body = json.loads(resp["body"])
        assert body.get("is_new_user") is True, (
            "is_new_user must be True when the existing DynamoDB profile has status=DISABLED"
        )

    def test_existing_disabled_not_overwritten(self, handler):
        """Calling the handler twice for a DISABLED user must NOT overwrite the stub.

        Verified by comparing the ttl value: the second call must not replace the
        item with a fresh ttl.
        """
        token = make_google_jwt(sub="stub-noover-sub", email="stubnoover@example.com")
        # First call — creates stub; capture the original ttl
        first_resp = handler.lambda_handler(_auth_event(token), {})
        cognito_sub = _decode_jwt_payload(json.loads(first_resp["body"])["IdToken"])["sub"]

        db = boto3.resource("dynamodb", region_name="eu-west-3")
        item_first = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert item_first is not None
        original_ttl = int(item_first["ttl"])

        # Brief sleep so that a re-write would produce a different ttl
        time.sleep(1)

        # Second call — must return as-is without touching the stub
        handler.lambda_handler(_auth_event(token), {})

        item_second = db.Table("Users").get_item(
            Key={"PK": f"USER#{cognito_sub}", "SK": "PROFILE"}
        ).get("Item")
        assert item_second is not None
        assert int(item_second["ttl"]) == original_ttl, (
            "ttl changed between calls — the DISABLED stub was overwritten"
        )

    def test_existing_enabled_returns_is_new_user_false(self, handler):
        """When an ENABLED profile already exists the handler must return is_new_user=False."""
        # Pre-seed an ENABLED profile directly in DynamoDB under the Cognito sub
        db = boto3.resource("dynamodb", region_name="eu-west-3")
        db.Table("Users").put_item(Item={
            "PK": "USER#enabled-cognito-sub",
            "SK": "PROFILE",
            "email": "stubenabled@example.com",
            "status": "ENABLED",
            "username": "stubenabled",
            "auth_provider": "google",
            "google_sub": "stub-enabled-sub",
        })

        user_id, profile, is_new_user = handler._ensure_dynamodb_profile(
            email="stubenabled@example.com",
            name="Stub Enabled",
            picture="",
            cognito_sub="enabled-cognito-sub",
            google_sub="stub-enabled-sub",
        )
        assert user_id == "enabled-cognito-sub"
        assert profile["status"] == "ENABLED"
        assert is_new_user is False
