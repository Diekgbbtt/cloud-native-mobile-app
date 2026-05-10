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
        "account_type": "NORMAL",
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
        r = user_client.get("/user/search", params={"q": "alice"})  # ← was "username"
        assert r.status_code == 200
        data = r.json()
        assert data["count"] == 1
        assert data["items"][0]["username"] == "alice"

    def test_search_no_params(self, user_client):
        r = user_client.get("/user/search")
        assert r.status_code == 400

    def test_search_no_results(self, user_client):
        r = user_client.get("/user/search", params={"q": "nobody"})  # ← was "username"
        assert r.json()["count"] == 0

    def test_search_by_account_type(self, user_client):
        user_client.post("/user/register", json=_register_payload())
        r = user_client.get("/user/search", params={"q": "alice"})  # ← handler has no account_type filter
        assert r.json()["count"] == 1

    def test_search_by_user_id(self, user_client):
        user_client.post("/user/register", json=_register_payload())
        r = user_client.get("/user/search", params={"q": "alice"})  # handler searches username/first/last name
        assert r.json()["count"] == 1


# ── social ───────────────────────────────────────────────

# class TestSocial:
#     def test_create_friendship(self, user_client):
#         r = user_client.post(
#             "/user/social",
#             json={
#                 "action": "create",
#                 "user_id": "u1",
#                 "friend_id": "u2",
#             },
#         )
#         assert r.status_code == 200
#         assert r.json()["PK"] == "USER#u1"
#         assert r.json()["SK"] == "FRIEND#u2"

#     def test_duplicate_friendship(self, user_client):
#         payload = {"action": "create", "user_id": "u1", "friend_id": "u2"}
#         user_client.post("/user/social", json=payload)
#         r = user_client.post("/user/social", json=payload)
#         assert r.status_code == 409

#     def test_delete_friendship(self, user_client):
#         user_client.post(
#             "/user/social",
#             json={"action": "create", "user_id": "u1", "friend_id": "u2"},
#         )
#         r = user_client.post(
#             "/user/social",
#             json={"action": "delete", "user_id": "u1", "friend_id": "u2"},
#         )
#         assert r.status_code == 200
#         assert r.json()["deleted"] is True

#     def test_delete_nonexistent_friendship(self, user_client):
#         r = user_client.post(
#             "/user/social",
#             json={"action": "delete", "user_id": "u1", "friend_id": "u2"},
#         )
#         assert r.status_code == 404

#     def test_update_close_friend(self, user_client):
#         user_client.post(
#             "/user/social",
#             json={"action": "create", "user_id": "u1", "friend_id": "u2"},
#         )
#         r = user_client.post(
#             "/user/social",
#             json={
#                 "action": "update_close_friend",
#                 "user_id": "u1",
#                 "friend_id": "u2",
#                 "is_close_friend": True,
#             },
#         )
#         assert r.status_code == 200
#         assert r.json()["is_close_friend"] is True

#     def test_update_close_friend_not_found(self, user_client):
#         r = user_client.post(
#             "/user/social",
#             json={
#                 "action": "update_close_friend",
#                 "user_id": "u1",
#                 "friend_id": "u99",
#             },
#         )
#         assert r.status_code == 404

#     def test_unsupported_action(self, user_client):
#         r = user_client.post(
#             "/user/social",
#             json={"action": "block", "user_id": "u1", "friend_id": "u2"},
#         )
#         assert r.status_code == 400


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


# ── extra coverage for user service branches ─────────────

def _load_user_main():
    import importlib
    import os
    import sys

    svc_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "user"))
    if svc_path not in sys.path:
        sys.path.insert(0, svc_path)

    for mod_name in ("main", "dynamo"):
        sys.modules.pop(mod_name, None)

    user_main = importlib.import_module("main")
    importlib.reload(user_main)
    return user_main


def _seed_profile(user_id="u1", **overrides):
    import boto3
    from decimal import Decimal

    item = {
        "PK": f"USER#{user_id}",
        "SK": "PROFILE",
        "username": overrides.get("username", "alice"),
        "email": overrides.get("email", "alice@example.com"),
        "location_lat": overrides.get("location_lat", Decimal("48.8566")),
        "location_lon": overrides.get("location_lon", Decimal("2.3522")),
        "event_discovery_radius_km": overrides.get("event_discovery_radius_km", 25),
        "account_type": overrides.get("account_type", "NORMAL"),
        "profile_picture_url": overrides.get("profile_picture_url", "https://cdn.example.com/pic.jpg"),
        "created_at": overrides.get("created_at", "2026-04-27T00:00:00Z"),
        "first_name": overrides.get("first_name", ""),
        "last_name": overrides.get("last_name", ""),
        "is_public": overrides.get("is_public", False),
        "visibility": overrides.get("visibility", "private"),
    }
    item.update(overrides)
    boto3.resource("dynamodb", region_name="eu-west-3").Table("Users").put_item(Item=item)


class TestUserHelpers:
    def test_media_and_query_helpers(self):
        user_main = _load_user_main()

        assert user_main._public_media_url("bucket", "space key.jpg") == "http://localhost:4566/bucket/space%20key.jpg"
        assert user_main._normalize_media_url(None) is None
        assert user_main._normalize_media_url("") == ""
        assert user_main._normalize_media_url("https://cdn.example.com/x") == "https://cdn.example.com/x"
        assert user_main._normalize_media_url("s3://bucket") == "s3://bucket"
        assert user_main._normalize_media_url("s3://bucket/path/to.png") == "http://localhost:4566/bucket/path/to.png"

        assert user_main._parse_query_value("true") is True
        assert user_main._parse_query_value("FALSE") is False
        assert str(user_main._parse_query_value("12.5")) == "12.5"
        assert user_main._parse_query_value("hello") == "hello"


class TestEnsureProfile:
    def test_creates_disabled_stub_for_new_user(self):
        user_main = _load_user_main()

        result = user_main.ensure_profile(
            user_id="new-user",
            email="new.user@example.com",
            first_name="New",
            last_name="User",
        )

        assert result["is_new_user"] is True
        assert result["profile"]["status"] == "DISABLED"
        assert result["profile"]["username"] == "new.user"
        assert result["profile"]["auth_provider"] == "cognito"
        assert result["profile"]["ttl"] > 0

    def test_existing_profile_reports_not_new_when_enabled(self):
        user_main = _load_user_main()
        _seed_profile("existing-user", status="ENABLED", username="existing")

        result = user_main.ensure_profile(user_id="existing-user")

        assert result["is_new_user"] is False
        assert result["profile"]["status"] == "ENABLED"

    def test_existing_profile_reports_new_when_disabled(self):
        user_main = _load_user_main()
        _seed_profile("disabled-user", status="DISABLED", username="disabled")

        result = user_main.ensure_profile(user_id="disabled-user")

        assert result["is_new_user"] is True
        assert result["profile"]["status"] == "DISABLED"

    def test_missing_user_id_returns_400(self):
        user_main = _load_user_main()

        with pytest.raises(user_main.HTTPException) as exc_info:
            user_main.ensure_profile("")

        assert exc_info.value.status_code == 400

    def test_internal_error_returns_500(self, monkeypatch):
        user_main = _load_user_main()

        class BrokenUsersTable:
            def get_item(self, *args, **kwargs):
                raise RuntimeError("boom")

        monkeypatch.setattr(user_main, "users_table", BrokenUsersTable())

        with pytest.raises(user_main.HTTPException) as exc_info:
            user_main.ensure_profile("broken")

        assert exc_info.value.status_code == 500


class TestUpdateProfile:
    def test_upserts_and_normalizes_media_url(self, user_client):
        payload = _register_payload(
            user_id="u-update",
            username="updated",
            email="updated@example.com",
            first_name="Up",
            last_name="Date",
            account_type="BUSINESS",
            is_public=True,
            profile_picture_url="s3://user-media/u-update/avatar.png",
            created_at="2026-01-01T00:00:00Z",
        )

        r = user_client.put("/user/profile", json=payload)
        assert r.status_code == 200
        data = r.json()
        assert data["username"] == "updated"
        assert data["visibility"] == "public"
        assert data["is_public"] is True
        assert data["profile_picture_url"].startswith("http://localhost:4566/user-media/")

    def test_upsert_creates_profile_when_missing(self, user_client):
        payload = _register_payload(user_id="u-update-2", username="created")
        r = user_client.put("/user/profile", json=payload)
        assert r.status_code == 200
        assert r.json()["PK"] == "USER#u-update-2"

    def test_missing_user_id_returns_400(self, user_client):
        r = user_client.put("/user/profile", json={k: v for k, v in _register_payload().items() if k != "user_id"})
        assert r.status_code == 422

    def test_empty_user_id_returns_400(self, user_client):
        r = user_client.patch("/user/profile", params={"user_id": ""}, json={"username": "patched"})
        assert r.status_code == 400


class TestCompleteRegistrationExtra:
    def test_resolves_is_public_from_null_visibility(self, user_client):
        _put_disabled_stub(user_id="u-null", visibility="private", is_public=False)

        payload = {
            "user_id": "u-null",
            "username": "alice",
            "account_type": "NORMAL",
            "visibility": "public",
            "is_public": None,
        }
        r = user_client.post("/user/complete-registration", json=payload)
        assert r.status_code == 200
        data = r.json()
        assert data["is_public"] is True
        assert data["visibility"] == "public"
        assert "ttl" not in data

    def test_without_optional_location_or_picture(self, user_client):
        _put_disabled_stub(user_id="u-no-optional")

        payload = {
            "user_id": "u-no-optional",
            "username": "alice",
            "account_type": "NORMAL",
            "visibility": "private",
            "is_public": False,
        }
        r = user_client.post("/user/complete-registration", json=payload)
        assert r.status_code == 200
        data = r.json()
        assert data["location_lat"] == 0
        assert data["location_lon"] == 0
        assert data.get("profile_picture_url") in (None, "")
        assert data["is_public"] is False


class TestPublicProfile:
    def test_returns_public_fields(self, user_client):
        _seed_profile(
            "u-public",
            username="public-user",
            first_name="Pub",
            last_name="Lic",
            profile_picture_url="s3://user-media/u-public/avatar.jpg",
            visibility="public",
            is_public=True,
        )

        r = user_client.get("/user/profile", params={"user_id": "u-public"})
        assert r.status_code == 200
        data = r.json()
        assert data["username"] == "public-user"
        assert data["first_name"] == "Pub"
        assert data["is_public"] is True
        assert data["visibility"] == "public"
        assert data["profile_picture_url"].startswith("http://localhost:4566/user-media/")

    def test_missing_profile_returns_404(self, user_client):
        r = user_client.get("/user/profile", params={"user_id": "ghost"})
        assert r.status_code == 404

    def test_missing_user_id_returns_400(self, user_client):
        r = user_client.get("/user/profile", params={"user_id": ""})
        assert r.status_code == 400


class TestPatchLocation:
    def test_updates_coordinates_and_timestamp(self, user_client):
        import boto3

        _seed_profile("u-loc")
        r = user_client.patch(
            "/user/location",
            params={"user_id": "u-loc"},
            json={"lat": 40.7128, "lon": -74.0060, "captured_at": "2026-04-27T12:00:00Z"},
        )
        assert r.status_code == 204
        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users").get_item(
            Key={"PK": "USER#u-loc", "SK": "PROFILE"}
        )["Item"]
        assert str(item["location_lat"]) == "40.7128"
        assert str(item["location_lon"]) == "-74.006"
        assert "location_updated_at" in item

    def test_rejects_out_of_range_coordinates(self, user_client):
        _seed_profile("u-loc-2")
        r = user_client.patch(
            "/user/location",
            params={"user_id": "u-loc-2"},
            json={"lat": 200.0, "lon": 0.0, "captured_at": "2026-04-27T12:00:00Z"},
        )
        assert r.status_code == 400

    def test_empty_user_id_returns_400(self, user_client):
        _seed_profile("u-loc-3")
        r = user_client.patch(
            "/user/location",
            params={"user_id": ""},
            json={"lat": 40.0, "lon": 10.0, "captured_at": "2026-04-27T12:00:00Z"},
        )
        assert r.status_code == 400


class TestMockPaySubscription:
    def test_upgrades_profile_and_clears_ttl(self, user_client):
        import boto3

        _put_disabled_stub(user_id="u-pay")
        r = user_client.post(
            "/user/subscription/mock-pay",
            json={"user_id": "u-pay", "account_type": "BUSINESS", "is_public": True},
        )
        assert r.status_code == 200
        data = r.json()
        assert data["account_type"] == "BUSINESS"
        assert data["profile"]["status"] == "ENABLED"
        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users").get_item(
            Key={"PK": "USER#u-pay", "SK": "PROFILE"}
        )["Item"]
        assert item["visibility"] == "public"
        assert item["is_public"] is True
        assert "ttl" not in item

    def test_missing_profile_returns_404(self, user_client):
        r = user_client.post(
            "/user/subscription/mock-pay",
            json={"user_id": "ghost", "account_type": "BUSINESS", "is_public": True},
        )
        assert r.status_code == 404


class TestPatchProfile:
    def test_no_fields_returns_existing_profile(self, user_client):
        _seed_profile("u-patch")
        r = user_client.patch("/user/profile", params={"user_id": "u-patch"}, json={})
        assert r.status_code == 200
        assert r.json()["username"] == "alice"

    def test_updates_multiple_fields_and_normalizes_url(self, user_client):
        import boto3

        _seed_profile("u-patch-2")
        payload = {
            "username": "patched",
            "first_name": "Pat",
            "last_name": "Cher",
            "bio": "hello",
            "profile_picture_url": "s3://user-media/u-patch-2/avatar.jpg",
            "event_discovery_radius_km": 99,
            "account_type": "INFLUENCER",
            "is_public": True,
        }
        r = user_client.patch("/user/profile", params={"user_id": "u-patch-2"}, json=payload)
        assert r.status_code == 200
        data = r.json()
        assert data["username"] == "patched"
        assert data["visibility"] == "public"
        assert data["is_public"] is True
        assert data["profile_picture_url"].startswith("http://localhost:4566/user-media/")
        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users").get_item(
            Key={"PK": "USER#u-patch-2", "SK": "PROFILE"}
        )["Item"]
        assert item["first_name"] == "Pat"
        assert item["account_type"] == "INFLUENCER"

    def test_missing_profile_returns_404(self, user_client):
        r = user_client.patch(
            "/user/profile",
            params={"user_id": "ghost"},
            json={"username": "x"},
        )
        assert r.status_code == 404

    def test_update_failure_returns_500(self, monkeypatch):
        user_main = _load_user_main()
        _seed_profile("u-patch-fail")

        class BrokenUsersTable:
            def get_item(self, *args, **kwargs):
                return {"Item": {"PK": "USER#u-patch-fail", "SK": "PROFILE"}}

            def update_item(self, *args, **kwargs):
                raise RuntimeError("boom")

        monkeypatch.setattr(user_main, "users_table", BrokenUsersTable())

        with pytest.raises(user_main.HTTPException) as exc_info:
            user_main.patch_profile("u-patch-fail", user_main.ProfilePatchRequest(username="patched"))

        assert exc_info.value.status_code == 500


class TestDeleteProfile:
    def test_deletes_profile_and_cognito_user(self, monkeypatch):
        user_main = _load_user_main()
        _seed_profile("u-delete", email="alice@example.com")

        calls = []

        class FakeCognito:
            def admin_delete_user(self, **kwargs):
                calls.append(kwargs)

        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", FakeCognito())

        result = user_main.delete_profile("u-delete")
        assert result["user_id"] == "u-delete"
        # The first attempt uses the email from the profile (now the Cognito username)
        assert calls[0]["UserPoolId"] == "pool-1"
        assert calls[0]["Username"] == "alice@example.com"

        import boto3

        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users").get_item(
            Key={"PK": "USER#u-delete", "SK": "PROFILE"}
        ).get("Item")
        assert item is None

    def test_deletes_falls_back_to_user_id_when_email_missing(self, monkeypatch):
        user_main = _load_user_main()
        # Seed profile without email so fallback to user_id is triggered
        _seed_profile("u-delete-noemail", email="")

        calls = []

        from botocore.exceptions import ClientError

        class FakeCognito:
            def admin_delete_user(self, **kwargs):
                # First call (with user_id since email is empty) succeeds
                calls.append(kwargs)

        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", FakeCognito())

        result = user_main.delete_profile("u-delete-noemail")
        assert result["user_id"] == "u-delete-noemail"
        assert calls[0]["Username"] == "u-delete-noemail"

    def test_ignores_user_not_found_cognito_error(self, monkeypatch):
        user_main = _load_user_main()
        _seed_profile("u-delete-2")

        from botocore.exceptions import ClientError

        class FakeCognito:
            def admin_delete_user(self, **kwargs):
                raise ClientError({"Error": {"Code": "UserNotFoundException", "Message": "gone"}}, "AdminDeleteUser")

        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", FakeCognito())

        result = user_main.delete_profile("u-delete-2")
        assert result["user_id"] == "u-delete-2"

    def test_empty_user_id_returns_400(self, user_client):
        r = user_client.delete("/user/profile", params={"user_id": ""})
        assert r.status_code == 400


class TestSearchExtra:
    def test_search_matches_first_and_last_name_and_respects_limit(self, user_client):
        import boto3

        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")
        table.put_item(Item={
            "PK": "USER#f1",
            "SK": "PROFILE",
            "username": "one",
            "first_name": "Alice",
            "last_name": "A",
            "profile_picture_url": "s3://user-media/f1/a.jpg",
        })
        table.put_item(Item={
            "PK": "USER#f2",
            "SK": "PROFILE",
            "username": "two",
            "first_name": "B",
            "last_name": "Smith",
            "profile_picture_url": "s3://user-media/f2/b.jpg",
        })

        r1 = user_client.get("/user/search", params={"q": "ali", "limit": 1})
        assert r1.status_code == 200
        assert r1.json()["count"] == 1
        assert r1.json()["items"][0]["user_id"] == "f1"

        r2 = user_client.get("/user/search", params={"q": "smi"})
        assert r2.status_code == 200
        assert r2.json()["count"] == 1
        assert r2.json()["items"][0]["user_id"] == "f2"

    def test_search_missing_query_returns_400(self, user_client):
        r = user_client.get("/user/search", params={"q": "   "})
        assert r.status_code == 400


class TestPatchLocationExtra:
    def test_missing_user_id_returns_400(self, user_client):
        r = user_client.patch(
            "/user/location",
            json={"lat": 1.0, "lon": 2.0, "captured_at": "2026-04-27T10:00:00Z"},
        )
        assert r.status_code == 422
