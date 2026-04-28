"""Tests for the User microservice."""

import pytest


# ── helpers ──────────────────────────────────────────────

def _register_payload(**overrides):
    base = {
        "user_id": "u1",
        "username": "alice",
        "email": "alice@example.com",
        "location_lat": 48.8566,
        "location_lon": 2.3522,
        "event_discovery_radius_km": 25,
        "account_type": "USER",
        "profile_picture_url": "https://cdn.example.com/pic.jpg",
    }
    base.update(overrides)
    return base


# ── root / health ────────────────────────────────────────

class TestHealth:
    def test_root(self, user_client):
        r = user_client.get("/")
        assert r.status_code == 200
        assert r.json()["service"] == "user"

    def test_health(self, user_client):
        r = user_client.get("/health")
        assert r.json() == {"ok": True}


# ── registration ─────────────────────────────────────────

class TestRegister:
    def test_register_success(self, user_client):
        r = user_client.post("/user/register", json=_register_payload())
        assert r.status_code == 200
        data = r.json()
        assert data["PK"] == "USER#u1"
        assert data["SK"] == "PROFILE"
        assert data["username"] == "alice"

    def test_register_duplicate(self, user_client):
        user_client.post("/user/register", json=_register_payload())
        r = user_client.post("/user/register", json=_register_payload())
        assert r.status_code == 409

    def test_register_normalizes_s3_url(self, user_client):
        payload = _register_payload(
            profile_picture_url="s3://user-media/u1/pic.jpg"
        )
        r = user_client.post("/user/register", json=payload)
        assert r.status_code == 200
        assert "localhost:4566" in r.json()["profile_picture_url"]
        assert "s3://" not in r.json()["profile_picture_url"]

    def test_register_sets_created_at(self, user_client):
        r = user_client.post("/user/register", json=_register_payload())
        assert "created_at" in r.json()

    def test_register_custom_created_at(self, user_client):
        payload = _register_payload(created_at="2024-01-01T00:00:00Z")
        r = user_client.post("/user/register", json=payload)
        assert r.json()["created_at"] == "2024-01-01T00:00:00Z"

    def test_register_response_does_not_include_phone(self, user_client):
        r = user_client.post("/user/register", json=_register_payload())
        assert r.status_code == 200
        assert "phone" not in r.json()

    def test_register_response_does_not_include_is_verified(self, user_client):
        """The register schema no longer exposes is_verified in responses or stored profiles."""
        r = user_client.post("/user/register", json=_register_payload(user_id="u15"))
        assert r.status_code == 200
        data = r.json()
        assert "is_verified" not in data

        profile = user_client.get("/user/profile", params={"user_id": "u15"}).json()
        assert "is_verified" not in profile


# ── profile ──────────────────────────────────────────────

class TestProfile:
    def test_get_profile(self, user_client):
        user_client.post("/user/register", json=_register_payload())
        r = user_client.get("/user/profile", params={"user_id": "u1"})
        assert r.status_code == 200
        assert r.json()["username"] == "alice"

    def test_profile_not_found(self, user_client):
        r = user_client.get("/user/profile", params={"user_id": "nonexistent"})
        assert r.status_code == 404

    def test_profile_normalizes_s3_url(self, user_client):
        payload = _register_payload(
            profile_picture_url="s3://user-media/u1/pic.jpg"
        )
        user_client.post("/user/register", json=payload)
        r = user_client.get("/user/profile", params={"user_id": "u1"})
        assert "s3://" not in r.json()["profile_picture_url"]


# ── PATCH /user/location ─────────────────────────────────


def _seed_user(user_id="u1"):
    import boto3
    ddb = boto3.resource("dynamodb", region_name="eu-west-3")
    ddb.Table("Users").put_item(Item={
        "PK": f"USER#{user_id}",
        "SK": "PROFILE",
        "username": "alice",
        "email": "alice@example.com",
    })


class TestPatchLocation:
    def test_updates_lat_lon_and_timestamp(self, user_client):
        _seed_user("u1")
        r = user_client.patch(
            "/user/location",
            params={"user_id": "u1"},
            json={"lat": 47.3769, "lon": 8.5417, "captured_at": "2026-04-27T10:00:00Z"},
        )
        assert r.status_code == 204
        import boto3
        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users").get_item(
            Key={"PK": "USER#u1", "SK": "PROFILE"}
        )["Item"]
        assert float(item["location_lat"]) == 47.3769
        assert float(item["location_lon"]) == 8.5417
        assert "location_updated_at" in item

    def test_rejects_out_of_range_lat(self, user_client):
        _seed_user("u1")
        r = user_client.patch(
            "/user/location",
            params={"user_id": "u1"},
            json={"lat": 999.0, "lon": 0.0, "captured_at": "2026-04-27T10:00:00Z"},
        )
        assert r.status_code == 400

    def test_missing_profile_returns_404(self, user_client):
        r = user_client.patch(
            "/user/location",
            params={"user_id": "ghost"},
            json={"lat": 1.0, "lon": 2.0, "captured_at": "2026-04-27T10:00:00Z"},
        )
        assert r.status_code == 404


# ── media upload URL ─────────────────────────────────────

class TestMediaUpload:
    def test_presigned_url(self, user_client):
        r = user_client.post(
            "/user/media/profile-upload-url",
            json={"user_id": "u1", "file_name": "avatar.jpg"},
        )
        assert r.status_code == 200
        data = r.json()
        assert data["bucket"] == "user-media"
        assert data["object_key"] == "u1/avatar.jpg"
        assert "upload_url" in data
        assert data["expires_in_seconds"] == 900

    def test_presigned_url_custom_content_type(self, user_client):
        r = user_client.post(
            "/user/media/profile-upload-url",
            json={
                "user_id": "u1",
                "file_name": "avatar.png",
                "content_type": "image/png",
            },
        )
        assert r.status_code == 200


# ── search ───────────────────────────────────────────────

class TestSearch:
    def test_search_by_username(self, user_client):
        user_client.post("/user/register", json=_register_payload())
        r = user_client.get("/user/search", params={"username": "alice"})
        assert r.status_code == 200
        data = r.json()
        assert data["count"] == 1
        assert data["items"][0]["username"] == "alice"

    def test_search_no_params(self, user_client):
        r = user_client.get("/user/search")
        assert r.status_code == 400

    def test_search_no_results(self, user_client):
        r = user_client.get("/user/search", params={"username": "nobody"})
        assert r.json()["count"] == 0

    def test_search_by_account_type(self, user_client):
        user_client.post("/user/register", json=_register_payload())
        r = user_client.get("/user/search", params={"account_type": "USER"})
        assert r.json()["count"] == 1

    def test_search_by_user_id(self, user_client):
        user_client.post("/user/register", json=_register_payload())
        r = user_client.get("/user/search", params={"user_id": "u1"})
        assert r.json()["count"] == 1


# ── social ───────────────────────────────────────────────

class TestSocial:
    def test_create_friendship(self, user_client):
        r = user_client.post(
            "/user/social",
            json={
                "action": "create",
                "user_id": "u1",
                "friend_id": "u2",
            },
        )
        assert r.status_code == 200
        assert r.json()["PK"] == "USER#u1"
        assert r.json()["SK"] == "FRIEND#u2"

    def test_duplicate_friendship(self, user_client):
        payload = {"action": "create", "user_id": "u1", "friend_id": "u2"}
        user_client.post("/user/social", json=payload)
        r = user_client.post("/user/social", json=payload)
        assert r.status_code == 409

    def test_delete_friendship(self, user_client):
        user_client.post(
            "/user/social",
            json={"action": "create", "user_id": "u1", "friend_id": "u2"},
        )
        r = user_client.post(
            "/user/social",
            json={"action": "delete", "user_id": "u1", "friend_id": "u2"},
        )
        assert r.status_code == 200
        assert r.json()["deleted"] is True

    def test_delete_nonexistent_friendship(self, user_client):
        r = user_client.post(
            "/user/social",
            json={"action": "delete", "user_id": "u1", "friend_id": "u2"},
        )
        assert r.status_code == 404

    def test_update_close_friend(self, user_client):
        user_client.post(
            "/user/social",
            json={"action": "create", "user_id": "u1", "friend_id": "u2"},
        )
        r = user_client.post(
            "/user/social",
            json={
                "action": "update_close_friend",
                "user_id": "u1",
                "friend_id": "u2",
                "is_close_friend": True,
            },
        )
        assert r.status_code == 200
        assert r.json()["is_close_friend"] is True

    def test_update_close_friend_not_found(self, user_client):
        r = user_client.post(
            "/user/social",
            json={
                "action": "update_close_friend",
                "user_id": "u1",
                "friend_id": "u99",
            },
        )
        assert r.status_code == 404

    def test_unsupported_action(self, user_client):
        r = user_client.post(
            "/user/social",
            json={"action": "block", "user_id": "u1", "friend_id": "u2"},
        )
        assert r.status_code == 400


# ── new optional registration fields ─────────────────────

class TestRegisterNewFields:
    def test_register_with_first_last_name(self, user_client):
        """first_name and last_name supplied — both must be stored and returned via GET /user/profile."""
        payload = _register_payload(user_id="u10", first_name="John", last_name="Doe")
        r = user_client.post("/user/register", json=payload)
        assert r.status_code == 200
        assert r.json()["first_name"] == "John"
        assert r.json()["last_name"] == "Doe"

        profile = user_client.get("/user/profile", params={"user_id": "u10"}).json()
        assert profile["first_name"] == "John"
        assert profile["last_name"] == "Doe"

    def test_register_default_first_last_name_empty(self, user_client):
        """Omitting first_name / last_name must default to empty string in stored profile."""
        payload = _register_payload(user_id="u11")
        # ensure the keys are absent from the payload
        payload.pop("first_name", None)
        payload.pop("last_name", None)
        r = user_client.post("/user/register", json=payload)
        assert r.status_code == 200

        profile = user_client.get("/user/profile", params={"user_id": "u11"}).json()
        assert profile.get("first_name", None) == ""
        assert profile.get("last_name", None) == ""

    def test_register_with_all_new_fields(self, user_client):
        """The optional registration fields must round-trip correctly."""
        payload = _register_payload(
            user_id="u14",
            first_name="Jane",
            last_name="Smith",
        )
        r = user_client.post("/user/register", json=payload)
        assert r.status_code == 200
        data = r.json()
        assert data["first_name"] == "Jane"
        assert data["last_name"] == "Smith"

        profile = user_client.get("/user/profile", params={"user_id": "u14"}).json()
        assert profile["first_name"] == "Jane"
        assert profile["last_name"] == "Smith"


# ── complete-registration helpers ────────────────────────

def _put_disabled_stub(user_id="u1", **overrides):
    from decimal import Decimal
    import boto3
    import time
    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")
    item = {
        "PK": f"USER#{user_id}",
        "SK": "PROFILE",
        "status": "DISABLED",
        "ttl": int(time.time()) + 3600,
        "email": overrides.get("email", f"{user_id}@example.com"),
        "username": "tmp",
        "first_name": "",
        "last_name": "",
        "location_lat": Decimal("0"),
        "location_lon": Decimal("0"),
        "account_type": "NORMAL",
    }
    item.update(overrides)
    table.put_item(Item=item)


def _complete_payload(**overrides):
    base = {
        "user_id": "u1",
        "username": "alice",
        "account_type": "NORMAL",
        "visibility": "public",
        "location_lat": 48.8566,
        "location_lon": 2.3522,
    }
    base.update(overrides)
    return base


# ── complete-registration tests ──────────────────────────

class TestCompleteRegistration:
    def test_success_returns_200(self, user_client):
        """Happy path: DISABLED stub exists → POST → 200 with updated profile."""
        _put_disabled_stub()
        r = user_client.post("/user/complete-registration", json=_complete_payload())
        assert r.status_code == 200

    def test_success_sets_status_enabled(self, user_client):
        """After completion, DynamoDB item must have status == 'ENABLED'."""
        import boto3
        _put_disabled_stub()
        user_client.post("/user/complete-registration", json=_complete_payload())
        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")
        item = table.get_item(Key={"PK": "USER#u1", "SK": "PROFILE"}).get("Item")
        assert item is not None
        assert item["status"] == "ENABLED"

    def test_success_removes_ttl(self, user_client):
        """After completion, the ttl attribute must be absent from the DynamoDB item."""
        import boto3
        _put_disabled_stub()
        user_client.post("/user/complete-registration", json=_complete_payload())
        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")
        item = table.get_item(Key={"PK": "USER#u1", "SK": "PROFILE"}).get("Item")
        assert item is not None
        assert "ttl" not in item

    def test_already_enabled_returns_409(self, user_client):
        """If user stub already has status ENABLED, endpoint must return 409."""
        _put_disabled_stub(status="ENABLED")
        r = user_client.post("/user/complete-registration", json=_complete_payload())
        assert r.status_code == 409

    def test_missing_user_returns_404(self, user_client):
        """No DynamoDB item for the given user_id → must return 404."""
        r = user_client.post("/user/complete-registration", json=_complete_payload(user_id="nonexistent"))
        assert r.status_code == 404

    def test_sets_profile_picture_when_provided(self, user_client):
        """profile_picture_url in payload must be persisted to the DynamoDB item."""
        import boto3
        _put_disabled_stub()
        payload = _complete_payload(profile_picture_url="https://cdn.example.com/avatar.jpg")
        user_client.post("/user/complete-registration", json=payload)
        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")
        item = table.get_item(Key={"PK": "USER#u1", "SK": "PROFILE"}).get("Item")
        assert item is not None
        assert item.get("profile_picture_url") == "https://cdn.example.com/avatar.jpg"

    def test_missing_profile_picture_not_set(self, user_client):
        """Omitting profile_picture_url must not inject a null/empty value into the item."""
        import boto3
        _put_disabled_stub()
        payload = _complete_payload()  # no profile_picture_url key
        user_client.post("/user/complete-registration", json=payload)
        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")
        item = table.get_item(Key={"PK": "USER#u1", "SK": "PROFILE"}).get("Item")
        assert item is not None
        # profile_picture_url should be absent OR have a falsy value — not a spurious empty string
        pic = item.get("profile_picture_url")
        assert not pic  # None, absent, or empty string are all acceptable
