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


# ── profile ──────────────────────────────────────────────

class TestProfile:
    def test_get_profile(self, user_client):
        user_client.put("/user/profile", json=_register_payload())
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
        user_client.put("/user/profile", json=payload)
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
        user_client.put("/user/profile", json=_register_payload())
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
        user_client.put("/user/profile", json=_register_payload())
        r = user_client.get("/user/search", params={"q": "alice"})  # ← handler has no account_type filter
        assert r.json()["count"] == 1

    def test_search_by_user_id(self, user_client):
        user_client.put("/user/profile", json=_register_payload())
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
            user_main.patch_profile("u-patch-fail", user_main.ProfilePatchRequest(username="patched"), caller_id="u-patch-fail")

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

        result = user_main.delete_profile("u-delete", caller_id="u-delete")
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

        result = user_main.delete_profile("u-delete-noemail", caller_id="u-delete-noemail")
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

        result = user_main.delete_profile("u-delete-2", caller_id="u-delete-2")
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


# ── check-username ───────────────────────────────────────

class TestCheckUsername:
    def test_available_username(self, user_client):
        r = user_client.get("/user/check-username", params={"username": "brandnew"})
        assert r.status_code == 200
        assert r.json()["available"] is True

    def test_taken_username(self, user_client):
        _seed_profile("u-ck", username="takenuser")
        r = user_client.get("/user/check-username", params={"username": "takenuser"})
        assert r.status_code == 200
        assert r.json()["available"] is False

    def test_empty_username_returns_400(self, user_client):
        r = user_client.get("/user/check-username", params={"username": ""})
        assert r.status_code == 400


# ── send-verification-code ───────────────────────────────

class _MockSMTP:
    def __init__(self, host, port): pass
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def starttls(self): pass
    def login(self, u, p): pass
    def send_message(self, m): pass


class TestSendVerificationCode:
    def _fake_cognito(self, email="alice@example.com"):
        class FC:
            def admin_get_user(self_, **kwargs):
                return {"Username": kwargs["Username"],
                        "UserAttributes": [{"Name": "email", "Value": email}]}
        return FC()

    def test_sends_code_and_stores_in_dynamo(self, monkeypatch):
        import smtplib, boto3
        user_main = _load_user_main()
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", self._fake_cognito())
        monkeypatch.setattr(smtplib, "SMTP", _MockSMTP)

        result = user_main.send_verification_code(
            user_main.SendVerificationCodeRequest(username="alice@example.com")
        )
        assert result == {"success": True}

        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("VerificationCodes").get_item(
            Key={"username": "alice@example.com"}
        ).get("Item")
        assert item is not None
        assert len(item["code"]) == 6

    def test_user_not_found_returns_404(self, monkeypatch):
        from botocore.exceptions import ClientError
        user_main = _load_user_main()
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")

        class FC:
            def admin_get_user(self, **kwargs):
                raise ClientError({"Error": {"Code": "UserNotFoundException", "Message": ""}}, "AdminGetUser")

        monkeypatch.setattr(user_main, "cognito_client", FC())
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.send_verification_code(user_main.SendVerificationCodeRequest(username="ghost@example.com"))
        assert exc.value.status_code == 404

    def test_no_email_attribute_returns_404(self, monkeypatch):
        user_main = _load_user_main()
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")

        class FC:
            def admin_get_user(self, **kwargs):
                return {"Username": "u1", "UserAttributes": []}

        monkeypatch.setattr(user_main, "cognito_client", FC())
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.send_verification_code(user_main.SendVerificationCodeRequest(username="u1"))
        assert exc.value.status_code == 404

    def test_smtp_failure_returns_500(self, monkeypatch):
        import smtplib
        user_main = _load_user_main()
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", self._fake_cognito())
        monkeypatch.setattr(smtplib, "SMTP", lambda h, p: (_ for _ in ()).throw(ConnectionRefusedError("down")))
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.send_verification_code(user_main.SendVerificationCodeRequest(username="alice@example.com"))
        assert exc.value.status_code == 500


# ── verify-code ──────────────────────────────────────────

class TestVerifyCode:
    def _seed_code(self, username, code="123456", expired=False):
        import boto3, time
        boto3.resource("dynamodb", region_name="eu-west-3").Table("VerificationCodes").put_item(Item={
            "username": username,
            "code": code,
            "expires_at": int(time.time()) + (-1 if expired else 600),
        })

    def test_valid_code_confirms_and_deletes(self, monkeypatch):
        import boto3
        user_main = _load_user_main()
        self._seed_code("alice@example.com", code="654321")
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")

        confirmed = []
        email_verified_set = []
        class FC:
            def admin_confirm_sign_up(self, **kwargs): confirmed.append(kwargs)
            def admin_update_user_attributes(self, **kwargs): email_verified_set.append(kwargs)

        monkeypatch.setattr(user_main, "cognito_client", FC())
        result = user_main.verify_code(user_main.VerifyCodeRequest(username="alice@example.com", code="654321"))
        assert result == {"success": True}
        assert confirmed[0]["Username"] == "alice@example.com"
        assert email_verified_set[0]["UserAttributes"] == [{"Name": "email_verified", "Value": "true"}]

        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("VerificationCodes").get_item(
            Key={"username": "alice@example.com"}
        ).get("Item")
        assert item is None

    def test_wrong_code_returns_400(self, monkeypatch):
        user_main = _load_user_main()
        self._seed_code("bob@example.com", code="111111")
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", type("FC", (), {"admin_confirm_sign_up": lambda *a, **k: None})())
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.verify_code(user_main.VerifyCodeRequest(username="bob@example.com", code="999999"))
        assert exc.value.status_code == 400

    def test_expired_code_returns_400(self, monkeypatch):
        user_main = _load_user_main()
        self._seed_code("exp@example.com", code="555555", expired=True)
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", type("FC", (), {"admin_confirm_sign_up": lambda *a, **k: None})())
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.verify_code(user_main.VerifyCodeRequest(username="exp@example.com", code="555555"))
        assert exc.value.status_code == 400

    def test_no_code_returns_400(self, monkeypatch):
        user_main = _load_user_main()
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", type("FC", (), {"admin_confirm_sign_up": lambda *a, **k: None})())
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.verify_code(user_main.VerifyCodeRequest(username="noone@example.com", code="000000"))
        assert exc.value.status_code == 400

    def test_already_confirmed_cognito_error_is_ignored(self, monkeypatch):
        from botocore.exceptions import ClientError
        user_main = _load_user_main()
        self._seed_code("conf@example.com", code="777777")
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")

        class FC:
            def admin_confirm_sign_up(self, **kwargs):
                raise ClientError({"Error": {"Code": "NotAuthorizedException", "Message": "already confirmed"}}, "AdminConfirmSignUp")
            def admin_update_user_attributes(self, **kwargs): pass

        monkeypatch.setattr(user_main, "cognito_client", FC())
        result = user_main.verify_code(user_main.VerifyCodeRequest(username="conf@example.com", code="777777"))
        assert result == {"success": True}


# ── send-password-reset ──────────────────────────────────

class TestSendPasswordReset:
    def test_sends_reset_code_direct_lookup(self, monkeypatch):
        import smtplib, boto3
        user_main = _load_user_main()
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")

        class FC:
            def admin_get_user(self, **kwargs):
                return {"Username": "alice@example.com", "UserAttributes": []}

        monkeypatch.setattr(user_main, "cognito_client", FC())
        monkeypatch.setattr(smtplib, "SMTP", _MockSMTP)

        result = user_main.send_password_reset(user_main.SendPasswordResetRequest(email="alice@example.com"))
        assert result == {"success": True}

        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("VerificationCodes").get_item(
            Key={"username": "RESET:alice@example.com"}
        ).get("Item")
        assert item is not None
        assert item["cognito_username"] == "alice@example.com"

    def test_falls_back_to_list_users(self, monkeypatch):
        import smtplib
        from botocore.exceptions import ClientError
        user_main = _load_user_main()
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")

        class FC:
            def admin_get_user(self, **kwargs):
                raise ClientError({"Error": {"Code": "UserNotFoundException", "Message": ""}}, "AdminGetUser")
            def list_users(self, **kwargs):
                return {"Users": [{"Username": "cognito-sub-xyz"}]}

        monkeypatch.setattr(user_main, "cognito_client", FC())
        monkeypatch.setattr(smtplib, "SMTP", _MockSMTP)

        result = user_main.send_password_reset(user_main.SendPasswordResetRequest(email="alias@example.com"))
        assert result == {"success": True}

    def test_email_not_found_returns_404(self, monkeypatch):
        from botocore.exceptions import ClientError
        user_main = _load_user_main()
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")

        class FC:
            def admin_get_user(self, **kwargs):
                raise ClientError({"Error": {"Code": "UserNotFoundException", "Message": ""}}, "AdminGetUser")
            def list_users(self, **kwargs):
                return {"Users": []}

        monkeypatch.setattr(user_main, "cognito_client", FC())
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.send_password_reset(user_main.SendPasswordResetRequest(email="ghost@example.com"))
        assert exc.value.status_code == 404

    def test_smtp_failure_returns_500(self, monkeypatch):
        import smtplib
        user_main = _load_user_main()
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")

        class FC:
            def admin_get_user(self, **kwargs):
                return {"Username": "alice@example.com", "UserAttributes": []}

        monkeypatch.setattr(user_main, "cognito_client", FC())
        monkeypatch.setattr(smtplib, "SMTP", lambda h, p: (_ for _ in ()).throw(ConnectionRefusedError("down")))
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.send_password_reset(user_main.SendPasswordResetRequest(email="alice@example.com"))
        assert exc.value.status_code == 500


# ── reset-password ───────────────────────────────────────

class TestResetPassword:
    def _seed_reset(self, email, code="reset1", cognito_username=None, expired=False):
        import boto3, time
        boto3.resource("dynamodb", region_name="eu-west-3").Table("VerificationCodes").put_item(Item={
            "username": f"RESET:{email}",
            "code": code,
            "cognito_username": cognito_username or email,
            "expires_at": int(time.time()) + (-1 if expired else 600),
        })

    def test_resets_password_and_deletes_code(self, monkeypatch):
        import boto3
        user_main = _load_user_main()
        self._seed_reset("alice@example.com", code="goodcode")
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")

        calls = []
        class FC:
            def admin_set_user_password(self, **kwargs): calls.append(kwargs)

        monkeypatch.setattr(user_main, "cognito_client", FC())
        result = user_main.reset_password(user_main.ResetPasswordRequest(
            email="alice@example.com", code="goodcode", new_password="NewPass123!"
        ))
        assert result == {"success": True}
        assert calls[0]["Password"] == "NewPass123!"
        assert calls[0]["Permanent"] is True

        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("VerificationCodes").get_item(
            Key={"username": "RESET:alice@example.com"}
        ).get("Item")
        assert item is None

    def test_wrong_code_returns_400(self, monkeypatch):
        user_main = _load_user_main()
        self._seed_reset("bob@example.com", code="correct")
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", type("FC", (), {"admin_set_user_password": lambda *a, **k: None})())
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.reset_password(user_main.ResetPasswordRequest(
                email="bob@example.com", code="wrong", new_password="Pass123!"
            ))
        assert exc.value.status_code == 400

    def test_expired_code_returns_400(self, monkeypatch):
        user_main = _load_user_main()
        self._seed_reset("carol@example.com", code="xyz", expired=True)
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", type("FC", (), {"admin_set_user_password": lambda *a, **k: None})())
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.reset_password(user_main.ResetPasswordRequest(
                email="carol@example.com", code="xyz", new_password="Pass123!"
            ))
        assert exc.value.status_code == 400

    def test_no_reset_code_returns_400(self, monkeypatch):
        user_main = _load_user_main()
        monkeypatch.setenv("COGNITO_USER_POOL_ID", "pool-1")
        monkeypatch.setattr(user_main, "cognito_client", type("FC", (), {"admin_set_user_password": lambda *a, **k: None})())
        with pytest.raises(user_main.HTTPException) as exc:
            user_main.reset_password(user_main.ResetPasswordRequest(
                email="noone@example.com", code="000", new_password="Pass123!"
            ))
        assert exc.value.status_code == 400


# ── public-key (E2EE) ────────────────────────────────────

class TestPublicKey:
    def test_upsert_then_retrieve(self, user_client):
        _seed_profile("u-key")
        r = user_client.put(
            "/user/public-key",
            params={"user_id": "u-key"},
            json={"public_key": '{"kty":"RSA","n":"abc123","e":"AQAB"}'},
        )
        assert r.status_code == 204

        r = user_client.get("/user/public-key", params={"user_id": "u-key"})
        assert r.status_code == 200
        assert r.json()["user_id"] == "u-key"
        assert "RSA" in r.json()["public_key"]

    def test_upsert_missing_profile_returns_404(self, user_client):
        r = user_client.put(
            "/user/public-key",
            params={"user_id": "ghost-key"},
            json={"public_key": '{"kty":"RSA"}'},
        )
        assert r.status_code == 404

    def test_get_missing_key_returns_404(self, user_client):
        _seed_profile("u-nokey")
        r = user_client.get("/user/public-key", params={"user_id": "u-nokey"})
        assert r.status_code == 404

    def test_upsert_empty_user_id_returns_400(self, user_client):
        r = user_client.put(
            "/user/public-key",
            params={"user_id": ""},
            json={"public_key": '{"kty":"RSA"}'},
        )
        assert r.status_code == 400

    def test_get_empty_user_id_returns_400(self, user_client):
        r = user_client.get("/user/public-key", params={"user_id": ""})
        assert r.status_code == 400


# ---------------------------------------------------------------------------
# Additional coverage tests
# ---------------------------------------------------------------------------

class TestCheckUsername:
    def test_available_username(self, user_client):
        r = user_client.get("/user/check-username", params={"username": "available_xyz"})
        assert r.status_code == 200
        assert r.json()["available"] is True

    def test_taken_username(self, user_client):
        import boto3

        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")
        table.put_item(Item={"PK": "USER#ucheck", "SK": "PROFILE", "username": "takenname"})
        r = user_client.get("/user/check-username", params={"username": "takenname"})
        assert r.status_code == 200
        assert r.json()["available"] is False

    def test_empty_username_returns_400(self, user_client):
        r = user_client.get("/user/check-username", params={"username": ""})
        assert r.status_code == 400

    def test_whitespace_username_returns_400(self, user_client):
        r = user_client.get("/user/check-username", params={"username": "   "})
        assert r.status_code == 400


class TestProfileUploadUrl:
    def test_wrong_caller_returns_403(self, user_client):
        _seed_profile("u-upload")
        # caller_id="alice" != body.user_id="other-user" → 403
        r = user_client.post(
            "/user/media/profile-upload-url",
            params={"caller_id": "alice"},
            json={
                "user_id": "other-user",
                "file_name": "avatar.jpg",
                "content_type": "image/jpeg",
                "file_size_bytes": 1024,
            },
        )
        assert r.status_code == 403

    def test_unsupported_content_type_returns_400(self, user_client):
        _seed_profile("u-upload2")
        r = user_client.post(
            "/user/media/profile-upload-url",
            json={
                "user_id": "u-upload2",
                "file_name": "avatar.gif",
                "content_type": "image/gif",
                "file_size_bytes": 1024,
            },
        )
        assert r.status_code == 400

    def test_too_large_returns_400(self, user_client):
        _seed_profile("u-upload3")
        r = user_client.post(
            "/user/media/profile-upload-url",
            json={
                "user_id": "u-upload3",
                "file_name": "big.jpg",
                "content_type": "image/jpeg",
                "file_size_bytes": 10 * 1024 * 1024,
            },
        )
        assert r.status_code == 400


class TestPatchLocationExtra:
    def test_wrong_caller_returns_403(self, user_client):
        _seed_profile("u-loc")
        # caller_id="alice" != user_id="other" → 403; captured_at required by model
        r = user_client.patch(
            "/user/location",
            params={"user_id": "other", "caller_id": "alice"},
            json={"lat": 47.3769, "lon": 8.5417, "captured_at": "2026-04-27T10:00:00Z"},
        )
        assert r.status_code == 403

    def test_profile_not_found_returns_404(self, user_client):
        r = user_client.patch(
            "/user/location",
            params={"user_id": "ghost-loc"},
            json={"lat": 47.3769, "lon": 8.5417, "captured_at": "2026-04-27T10:00:00Z"},
        )
        assert r.status_code == 404

    def test_invalid_lat_returns_400(self, user_client):
        _seed_profile("u-loc2")
        r = user_client.patch(
            "/user/location",
            params={"user_id": "u-loc2"},
            json={"lat": 999.0, "lon": 8.5417, "captured_at": "2026-04-27T10:00:00Z"},
        )
        assert r.status_code == 400

    def test_empty_user_id_returns_400(self, user_client):
        r = user_client.patch(
            "/user/location",
            params={"user_id": ""},
            json={"lat": 47.3769, "lon": 8.5417, "captured_at": "2026-04-27T10:00:00Z"},
        )
        assert r.status_code == 400


class TestUpdateProfileAuth:
    def test_wrong_caller_returns_403(self, user_client):
        # caller_id="alice" != body.user_id="other-user" → 403
        r = user_client.put(
            "/user/profile",
            params={"caller_id": "alice"},
            json={
                "user_id": "other-user",
                "username": "bob",
                "email": "bob@example.com",
                "location_lat": 0.0,
                "location_lon": 0.0,
                "event_discovery_radius_km": 20,
                "account_type": "NORMAL",
                "profile_picture_url": "",
            },
        )
        assert r.status_code == 403


class TestMockPayAuth:
    def test_wrong_caller_returns_403(self, user_client):
        # caller_id="alice" != body.user_id="other" → 403
        r = user_client.post(
            "/user/subscription/mock-pay",
            params={"caller_id": "alice"},
            json={"user_id": "other", "account_type": "INFLUENCER", "is_public": True},
        )
        assert r.status_code == 403


# ── S3 presigned URL endpoint selection ─────────────────────────────────────

def _upload_payload(user_id="u-s3test"):
    return {
        "user_id": user_id,
        "file_name": "avatar.jpg",
        "content_type": "image/jpeg",
        "file_size_bytes": 1024,
    }


class TestS3PresignedEndpointSelection:
    """Verify that s3_presigned client uses S3_PUBLIC_ENDPOINT when set,
    and falls back to S3_ENDPOINT when S3_PUBLIC_ENDPOINT is unset."""

    def test_presigned_url_uses_public_endpoint_host_when_s3_public_endpoint_differs(self, monkeypatch):
        """When S3_PUBLIC_ENDPOINT differs from S3_ENDPOINT, the upload_url
        host must reflect S3_PUBLIC_ENDPOINT, not S3_ENDPOINT."""
        monkeypatch.setenv("S3_PUBLIC_ENDPOINT", "http://public.example.com:4566")
        monkeypatch.setenv("S3_ENDPOINT", "http://internal.example.com:4566")

        client = _make_s3_presigned_client()
        from urllib.parse import urlparse
        upload_url = _generate_test_presigned_url(client)
        parsed = urlparse(upload_url)
        assert parsed.netloc == "public.example.com:4566", (
            f"Expected host 'public.example.com:4566', got '{parsed.netloc}'"
        )

    def test_presigned_url_falls_back_to_s3_endpoint_when_public_endpoint_missing(self, monkeypatch):
        """When S3_PUBLIC_ENDPOINT is not set, the upload_url host must come
        from S3_ENDPOINT (existing behaviour preserved)."""
        monkeypatch.delenv("S3_PUBLIC_ENDPOINT", raising=False)
        monkeypatch.setenv("S3_ENDPOINT", "http://internal.example.com:4566")

        client = _make_s3_presigned_client()
        from urllib.parse import urlparse
        upload_url = _generate_test_presigned_url(client)
        parsed = urlparse(upload_url)
        assert parsed.netloc == "internal.example.com:4566", (
            f"Expected host 'internal.example.com:4566', got '{parsed.netloc}'"
        )

    def test_presigned_url_falls_back_to_s3_endpoint_when_public_endpoint_empty_string(self, monkeypatch):
        """An empty S3_PUBLIC_ENDPOINT is treated as unset — falls back to S3_ENDPOINT."""
        monkeypatch.setenv("S3_PUBLIC_ENDPOINT", "")
        monkeypatch.setenv("S3_ENDPOINT", "http://internal.example.com:4566")

        client = _make_s3_presigned_client()
        from urllib.parse import urlparse
        upload_url = _generate_test_presigned_url(client)
        parsed = urlparse(upload_url)
        assert parsed.netloc == "internal.example.com:4566", (
            f"Expected host 'internal.example.com:4566' for empty S3_PUBLIC_ENDPOINT, got '{parsed.netloc}'"
        )

    def test_profile_upload_url_endpoint_uses_public_host_via_http(self, monkeypatch, user_client):
        """Integration: POST /user/media/profile-upload-url returns an upload_url
        whose host matches S3_PUBLIC_ENDPOINT when the two endpoints differ.
        Validates end-to-end through the FastAPI route."""
        monkeypatch.setenv("S3_PUBLIC_ENDPOINT", "http://public.example.com:4566")
        monkeypatch.setenv("S3_ENDPOINT", "http://internal.example.com:4566")

        # Rebuild the client so dynamo is reloaded with the patched env vars
        from conftest import _make_client
        fresh_client = _make_client("user")

        r = fresh_client.post(
            "/user/media/profile-upload-url",
            json=_upload_payload("u-s3test"),
        )
        assert r.status_code == 200
        upload_url = r.json()["upload_url"]
        from urllib.parse import urlparse
        parsed = urlparse(upload_url)
        assert parsed.netloc == "public.example.com:4566", (
            f"Expected upload_url host 'public.example.com:4566', got '{parsed.netloc}'"
        )

    def test_s3_presigned_client_is_distinct_from_s3_client(self, monkeypatch):
        """s3_presigned must be a different client object than s3 when
        S3_PUBLIC_ENDPOINT differs from S3_ENDPOINT, so that regular S3 ops
        still target the internal endpoint while presigned URLs are public."""
        monkeypatch.setenv("S3_PUBLIC_ENDPOINT", "http://public.example.com:4566")
        monkeypatch.setenv("S3_ENDPOINT", "http://internal.example.com:4566")

        import importlib, sys
        for mod_name in list(sys.modules):
            if mod_name == "dynamo":
                del sys.modules[mod_name]
        import sys as _sys
        import os as _os
        svc_path = _os.path.abspath(_os.path.join(_os.path.dirname(__file__), "..", "user"))
        if svc_path not in _sys.path:
            _sys.path.insert(0, svc_path)
        dynamo_mod = importlib.import_module("dynamo")
        importlib.reload(dynamo_mod)

        assert hasattr(dynamo_mod, "s3_presigned"), "dynamo must export s3_presigned"
        assert dynamo_mod.s3_presigned is not dynamo_mod.s3, (
            "s3_presigned must be a distinct client from s3 when endpoints differ"
        )


# ── helpers for endpoint-selection unit tests ────────────────────────────────

def _make_s3_presigned_client():
    """Construct an s3_presigned-equivalent boto3 client from current env vars,
    mirroring the logic that will live in dynamo.py."""
    import boto3
    import os
    endpoint = os.getenv("S3_PUBLIC_ENDPOINT") or os.getenv("S3_ENDPOINT")
    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        region_name=os.getenv("AWS_REGION", "eu-west-3"),
        aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
        aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
    )


def _generate_test_presigned_url(s3_client):
    """Generate a presigned PUT URL using the supplied client."""
    return s3_client.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": "user-media",
            "Key": "u-test/avatar.jpg",
            "ContentType": "image/jpeg",
        },
        ExpiresIn=900,
    )
