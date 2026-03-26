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
        "phone": "+33612345678",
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

    def test_register_with_is_verified_true(self, user_client):
        """is_verified=True must persist and be returned from profile."""
        payload = _register_payload(user_id="u12", is_verified=True)
        r = user_client.post("/user/register", json=payload)
        assert r.status_code == 200
        assert r.json()["is_verified"] is True

        profile = user_client.get("/user/profile", params={"user_id": "u12"}).json()
        assert profile["is_verified"] is True

    def test_register_default_is_verified_false(self, user_client):
        """Omitting is_verified must default to False in stored profile."""
        payload = _register_payload(user_id="u13")
        payload.pop("is_verified", None)
        r = user_client.post("/user/register", json=payload)
        assert r.status_code == 200

        profile = user_client.get("/user/profile", params={"user_id": "u13"}).json()
        assert profile.get("is_verified", None) is False

    def test_register_with_all_new_fields(self, user_client):
        """All three new fields supplied together must all persist correctly."""
        payload = _register_payload(
            user_id="u14",
            first_name="Jane",
            last_name="Smith",
            is_verified=True,
        )
        r = user_client.post("/user/register", json=payload)
        assert r.status_code == 200
        data = r.json()
        assert data["first_name"] == "Jane"
        assert data["last_name"] == "Smith"
        assert data["is_verified"] is True

        profile = user_client.get("/user/profile", params={"user_id": "u14"}).json()
        assert profile["first_name"] == "Jane"
        assert profile["last_name"] == "Smith"
        assert profile["is_verified"] is True
