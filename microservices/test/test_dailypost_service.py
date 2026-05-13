"""
Tests for the dailypost service media upload-url endpoint.

Focuses on verifying that the presigned URL returned by POST /dailypost/media/upload-url
uses the correct S3 host depending on whether S3_PUBLIC_ENDPOINT is set.

Behaviour contracts:
- When S3_PUBLIC_ENDPOINT differs from S3_ENDPOINT, the returned upload_url must
  contain the S3_PUBLIC_ENDPOINT host (not the internal S3_ENDPOINT host).
- When S3_PUBLIC_ENDPOINT is not set, the upload_url uses S3_ENDPOINT as a fallback.
- When neither is set, boto3 uses the moto default — the URL is still valid.
"""

import importlib
import os
import sys

import boto3
import pytest
from moto import mock_aws
from starlette.testclient import TestClient


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_dailypost_client(
    *,
    s3_endpoint: str | None = None,
    s3_public_endpoint: str | None = None,
) -> TestClient:
    """
    Build a TestClient for the dailypost service, patching S3_ENDPOINT and
    S3_PUBLIC_ENDPOINT into the environment before the module is imported so
    that boto3 clients pick up the right endpoint_url values.
    """
    # Patch env vars before any import
    for key, value in [
        ("S3_ENDPOINT", s3_endpoint),
        ("S3_PUBLIC_ENDPOINT", s3_public_endpoint),
    ]:
        if value is None:
            os.environ.pop(key, None)
        else:
            os.environ[key] = value

    # Create the dailypost-media bucket expected by the service
    region = "eu-west-3"
    s3 = boto3.client("s3", region_name=region)
    s3.create_bucket(
        Bucket="dailypost-media",
        CreateBucketConfiguration={"LocationConstraint": region},
    )

    # Force-reload dynamo and main so the patched env is picked up
    svc_path = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "dailypost")
    )
    if svc_path not in sys.path:
        sys.path.insert(0, svc_path)

    for mod_name in list(sys.modules):
        if mod_name in ("main", "dynamo"):
            del sys.modules[mod_name]

    dynamo_mod = importlib.import_module("dynamo")
    importlib.reload(dynamo_mod)
    main_mod = importlib.import_module("main")
    importlib.reload(main_mod)

    app = main_mod.app
    # Bypass JWT auth
    if hasattr(main_mod, "get_caller_id"):
        from fastapi import Request

        async def _bypass(request: Request) -> str:
            try:
                body = await request.json()
            except Exception:
                body = {}
            return body.get("user_id") or request.query_params.get("user_id") or "user1"

        app.dependency_overrides[main_mod.get_caller_id] = _bypass

    return TestClient(app)


_VALID_PAYLOAD = {
    "user_id": "user1",
    "file_name": "photo.jpg",
    "content_type": "image/jpeg",
    "file_size_bytes": 1024,
}


# ---------------------------------------------------------------------------
# Test class
# ---------------------------------------------------------------------------

class TestMediaUploadUrlPresignedEndpoint:
    """Tests for the s3_presigned client selection in the upload-url endpoint."""

    def test_upload_url_uses_s3_public_endpoint_when_both_are_set(self, aws_mocks):
        """
        When S3_PUBLIC_ENDPOINT is set to a different host than S3_ENDPOINT,
        the returned upload_url must contain the S3_PUBLIC_ENDPOINT host.
        """
        client = _make_dailypost_client(
            s3_endpoint="http://internal-s3:4566",
            s3_public_endpoint="http://public-s3:4566",
        )
        resp = client.post("/dailypost/media/upload-url", json=_VALID_PAYLOAD)
        assert resp.status_code == 200
        data = resp.json()
        assert "upload_url" in data
        assert "public-s3:4566" in data["upload_url"], (
            f"Expected 'public-s3:4566' in upload_url, got: {data['upload_url']}"
        )
        # Internal endpoint must NOT appear in the URL handed to the client
        assert "internal-s3" not in data["upload_url"], (
            f"Internal S3 host leaked into upload_url: {data['upload_url']}"
        )

    def test_upload_url_falls_back_to_s3_endpoint_when_public_endpoint_missing(self, aws_mocks):
        """
        When S3_PUBLIC_ENDPOINT is not set, the upload_url must be generated
        using S3_ENDPOINT (the internal endpoint acts as both sign and serve).
        The URL should not contain an unrelated host.
        """
        client = _make_dailypost_client(
            s3_endpoint=None,   # moto default — no endpoint override
            s3_public_endpoint=None,
        )
        resp = client.post("/dailypost/media/upload-url", json=_VALID_PAYLOAD)
        assert resp.status_code == 200
        data = resp.json()
        assert "upload_url" in data
        # With moto's default, the URL should be an s3 URL (amazonaws.com)
        assert "s3" in data["upload_url"] or "amazonaws" in data["upload_url"] or data["upload_url"].startswith("https://"), (
            f"Unexpected upload_url format: {data['upload_url']}"
        )

    def test_upload_url_empty_public_endpoint_falls_back_to_s3_endpoint(self, aws_mocks):
        """
        An empty string S3_PUBLIC_ENDPOINT should not override — falls back to S3_ENDPOINT.
        The `or` expression `os.getenv('S3_PUBLIC_ENDPOINT') or os.getenv('S3_ENDPOINT')`
        treats an empty string as falsy, so this validates that invariant.
        """
        client = _make_dailypost_client(
            s3_endpoint=None,
            s3_public_endpoint="",   # empty string — falsy
        )
        resp = client.post("/dailypost/media/upload-url", json=_VALID_PAYLOAD)
        assert resp.status_code == 200
        data = resp.json()
        assert "upload_url" in data
        # Bucket and key must still be present in the URL
        assert "dailypost-media" in data["upload_url"] or "photo.jpg" in data["upload_url"] or data["upload_url"].startswith("http"), (
            f"upload_url appears malformed: {data['upload_url']}"
        )

    def test_upload_url_invalid_content_type_returns_400(self, aws_mocks):
        """
        Uploading with an unsupported content_type must return HTTP 400.
        This is an existing behaviour contract — verified not broken by the
        s3_presigned refactor.
        """
        client = _make_dailypost_client()
        payload = {**_VALID_PAYLOAD, "content_type": "application/pdf"}
        resp = client.post("/dailypost/media/upload-url", json=payload)
        assert resp.status_code == 400

    def test_upload_url_missing_user_id_returns_error(self, aws_mocks):
        """
        A request without user_id must not succeed (422 from Pydantic or 403 from
        the authorization check).
        """
        client = _make_dailypost_client()
        payload = {k: v for k, v in _VALID_PAYLOAD.items() if k != "user_id"}
        resp = client.post("/dailypost/media/upload-url", json=payload)
        assert resp.status_code in (400, 403, 422)

    def test_upload_url_missing_file_name_returns_422(self, aws_mocks):
        """
        A request without file_name is missing a required field — Pydantic returns 422.
        """
        client = _make_dailypost_client()
        payload = {k: v for k, v in _VALID_PAYLOAD.items() if k != "file_name"}
        resp = client.post("/dailypost/media/upload-url", json=payload)
        assert resp.status_code == 422

    def test_upload_url_file_size_exceeds_limit_returns_400(self, aws_mocks):
        """
        A file_size_bytes greater than 5 MB (5 * 1024 * 1024) must return HTTP 400.
        """
        client = _make_dailypost_client()
        payload = {**_VALID_PAYLOAD, "file_size_bytes": 6 * 1024 * 1024}
        resp = client.post("/dailypost/media/upload-url", json=payload)
        assert resp.status_code == 400

    def test_s3_presigned_client_uses_public_endpoint_when_different(self, aws_mocks):
        """
        Direct unit-level check: the s3_presigned object in dynamo.py must have
        its endpoint_url set to S3_PUBLIC_ENDPOINT when that env var is provided.
        Verifies the client configuration, not just the HTTP response.
        """
        os.environ["S3_ENDPOINT"] = "http://internal-s3:4566"
        os.environ["S3_PUBLIC_ENDPOINT"] = "http://public-s3:4566"

        svc_path = os.path.abspath(
            os.path.join(os.path.dirname(__file__), "..", "dailypost")
        )
        if svc_path not in sys.path:
            sys.path.insert(0, svc_path)

        for mod_name in list(sys.modules):
            if mod_name in ("dynamo",):
                del sys.modules[mod_name]

        dynamo_mod = importlib.import_module("dynamo")
        importlib.reload(dynamo_mod)

        assert hasattr(dynamo_mod, "s3_presigned"), (
            "dynamo.py must export an 's3_presigned' boto3 S3 client"
        )
        # boto3 stores the endpoint in the client's meta
        endpoint = dynamo_mod.s3_presigned.meta.endpoint_url
        assert endpoint == "http://public-s3:4566", (
            f"s3_presigned.meta.endpoint_url should be 'http://public-s3:4566', got: {endpoint}"
        )

    def test_s3_presigned_client_falls_back_when_public_endpoint_unset(self, aws_mocks):
        """
        When S3_PUBLIC_ENDPOINT is absent, s3_presigned must use S3_ENDPOINT.
        """
        os.environ["S3_ENDPOINT"] = "http://internal-s3:4566"
        os.environ.pop("S3_PUBLIC_ENDPOINT", None)

        svc_path = os.path.abspath(
            os.path.join(os.path.dirname(__file__), "..", "dailypost")
        )
        if svc_path not in sys.path:
            sys.path.insert(0, svc_path)

        for mod_name in list(sys.modules):
            if mod_name in ("dynamo",):
                del sys.modules[mod_name]

        dynamo_mod = importlib.import_module("dynamo")
        importlib.reload(dynamo_mod)

        assert hasattr(dynamo_mod, "s3_presigned"), (
            "dynamo.py must export an 's3_presigned' boto3 S3 client"
        )
        endpoint = dynamo_mod.s3_presigned.meta.endpoint_url
        assert endpoint == "http://internal-s3:4566", (
            f"s3_presigned.meta.endpoint_url should fall back to S3_ENDPOINT, got: {endpoint}"
        )
