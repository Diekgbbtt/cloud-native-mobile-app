"""Tests for the Newsletter snapshot microservice."""

from decimal import Decimal

import boto3
import pytest


def _seed_snapshot(
    newsletters,
    *,
    user_id: str,
    date: str,
    newsletter_id: str | None = None,
    generated_at_utc: str = "2026-04-23T08:30:00+00:00",
    user_local_time: str = "08:30",
    items: list[dict] | None = None,
    metadata: dict | None = None,
):
    payload_items = items or []
    newsletters.put_item(
        Item={
            "PK": f"USER#{user_id}",
            "SK": f"DATE#{date}",
            "newsletter_id": newsletter_id or f"NEWSLETTER#{user_id}#{date}",
            "user_id": user_id,
            "date": date,
            "generated_at_utc": generated_at_utc,
            "user_local_time": user_local_time,
            "items": payload_items,
            "friends_data": payload_items,
            "metadata": metadata
            or {
                "total_friends_featured": 1,
                "total_posts": Decimal("1"),
                "total_events": Decimal("2"),
                "ttl_days": Decimal("2"),
            },
            "expires_at": 9999999999,
        }
    )


class TestHealth:
    def test_root(self, newsletter_client):
        response = newsletter_client.get("/")
        assert response.status_code == 200
        assert response.json()["service"] == "newsletter"

    def test_health(self, newsletter_client):
        assert newsletter_client.get("/health").json() == {"ok": True}


class TestSnapshotRoutes:
    def test_latest_returns_most_recent_snapshot(self, newsletter_client):
        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        newsletters = dynamodb.Table("Newsletters")

        _seed_snapshot(newsletters, user_id="u1", date="2026-04-22")
        _seed_snapshot(
            newsletters,
            user_id="u1",
            date="2026-04-23",
            items=[
                {
                    "friend_id": "u2",
                    "friend_name": "Ava",
                    "friend_avatar_url": None,
                    "daily_post": {
                        "content_id": "post-1",
                        "post_text": "hello",
                        "image_url": None,
                        "created_at": "2026-04-23T07:00:00+00:00",
                        "likes_count": Decimal("7"),
                    },
                    "events": [],
                    "activity_score": Decimal("4"),
                }
            ],
            metadata={
                "total_friends_featured": 1,
                "total_posts": Decimal("1"),
                "total_events": Decimal("0"),
                "ttl_days": Decimal("2"),
            },
        )
        _seed_snapshot(newsletters, user_id="u2", date="2026-04-24")

        response = newsletter_client.get("/newsletter/latest", params={"user_id": "u1"})

        assert response.status_code == 200
        body = response.json()
        assert body["newsletter_id"] == "NEWSLETTER#u1#2026-04-23"
        assert body["date"] == "2026-04-23"
        assert body["items"][0]["activity_score"] == 4
        assert body["friends_data"] == body["items"]
        assert body["items"][0]["daily_post"]["likes_count"] == 7
        assert body["metadata"]["total_posts"] == 1

    def test_latest_missing_snapshot_returns_200_empty_payload(self, newsletter_client):
        """When no snapshot exists for the user, /latest returns 200 with an empty payload."""
        response = newsletter_client.get("/newsletter/latest", params={"user_id": "missing"})
        assert response.status_code == 200
        body = response.json()
        assert body["newsletter_id"] == ""
        assert body["user_id"] == "missing"
        assert body["items"] == []
        assert body["friends_data"] == []

    def test_latest_missing_snapshot_empty_metadata_zeros(self, newsletter_client):
        """Empty payload metadata must contain all keys with zero values."""
        response = newsletter_client.get("/newsletter/latest", params={"user_id": "nobody"})
        assert response.status_code == 200
        meta = response.json()["metadata"]
        assert meta["total_friends_featured"] == 0
        assert meta["total_posts"] == 0
        assert meta["total_events"] == 0

    def test_latest_missing_snapshot_empty_date_and_time_populated(self, newsletter_client):
        """Empty payload must still include a non-empty date and generated_at_utc."""
        response = newsletter_client.get("/newsletter/latest", params={"user_id": "nobody"})
        assert response.status_code == 200
        body = response.json()
        assert body["date"] != ""
        assert body["generated_at_utc"] != ""

    def test_latest_missing_snapshot_user_id_echoed(self, newsletter_client):
        """user_id in the empty payload must match the query parameter."""
        response = newsletter_client.get("/newsletter/latest", params={"user_id": "echo-me"})
        assert response.status_code == 200
        assert response.json()["user_id"] == "echo-me"

    def test_fetch_missing_snapshot_still_returns_404(self, newsletter_client):
        """/fetch keeps its 404 behaviour when the requested snapshot does not exist."""
        response = newsletter_client.get(
            "/newsletter/fetch",
            params={"user_id": "u1", "newsletter_id": "NEWSLETTER#u1#2026-04-22"},
        )
        assert response.status_code == 404

    def test_fetch_returns_snapshot_for_owner(self, newsletter_client):
        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        newsletters = dynamodb.Table("Newsletters")

        _seed_snapshot(newsletters, user_id="u1", date="2026-04-22")

        response = newsletter_client.get(
            "/newsletter/fetch",
            params={"user_id": "u1", "newsletter_id": "NEWSLETTER#u1#2026-04-22"},
        )

        assert response.status_code == 200
        body = response.json()
        assert body["newsletter_id"] == "NEWSLETTER#u1#2026-04-22"
        assert body["user_id"] == "u1"
        assert body["items"] == []
        assert body["friends_data"] == []

    def test_fetch_rejects_mismatched_owner(self, newsletter_client):
        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        newsletters = dynamodb.Table("Newsletters")

        _seed_snapshot(newsletters, user_id="u1", date="2026-04-22")

        response = newsletter_client.get(
            "/newsletter/fetch",
            params={"user_id": "u2", "newsletter_id": "NEWSLETTER#u1#2026-04-22"},
        )

        assert response.status_code == 403
        assert "ownership" in response.json()["detail"].lower()

    def test_fetch_rejects_invalid_newsletter_id(self, newsletter_client):
        response = newsletter_client.get(
            "/newsletter/fetch",
            params={"user_id": "u1", "newsletter_id": "invalid-id"},
        )

        assert response.status_code == 404

    def test_removed_daily_route_is_not_available(self, newsletter_client):
        response = newsletter_client.get("/newsletter/daily", params={"user_id": "u1"})
        assert response.status_code == 404

    def test_latest_missing_user_id_returns_400(self, newsletter_client):
        r = newsletter_client.get("/newsletter/latest", params={"user_id": ""})
        assert r.status_code == 400

    def test_fetch_missing_user_id_returns_400(self, newsletter_client):
        r = newsletter_client.get("/newsletter/fetch", params={"user_id": "", "newsletter_id": "x"})
        assert r.status_code == 400

    def test_fetch_missing_newsletter_id_returns_400(self, newsletter_client):
        r = newsletter_client.get("/newsletter/fetch", params={"user_id": "u1", "newsletter_id": ""})
        assert r.status_code == 400

    def test_fetch_invalid_newsletter_id_format_returns_404(self, newsletter_client):
        r = newsletter_client.get(
            "/newsletter/fetch",
            params={"user_id": "u1", "newsletter_id": "NEWSLETTER#u1"},
        )
        assert r.status_code == 404

    def test_fetch_bad_date_returns_404(self, newsletter_client):
        r = newsletter_client.get(
            "/newsletter/fetch",
            params={"user_id": "u1", "newsletter_id": "NEWSLETTER#u1#not-a-date"},
        )
        assert r.status_code == 404


# ---------------------------------------------------------------------------
# Unit tests for newsletter helper functions
# ---------------------------------------------------------------------------

import importlib
import os
import sys

_newsletter_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "newsletter"))
if _newsletter_path not in sys.path:
    sys.path.insert(0, _newsletter_path)

_nl_main = importlib.import_module("main")


class TestDecimalEncoder:
    def test_encodes_integer_decimal(self):
        import json
        from decimal import Decimal

        result = json.dumps({"v": Decimal("5")}, cls=_nl_main.DecimalEncoder)
        assert result == '{"v": 5}'

    def test_encodes_float_decimal(self):
        import json
        from decimal import Decimal

        result = json.dumps({"v": Decimal("5.5")}, cls=_nl_main.DecimalEncoder)
        assert result == '{"v": 5.5}'

    def test_falls_back_to_super_for_unknown_type(self):
        import json

        with pytest.raises(TypeError):
            json.dumps({"v": object()}, cls=_nl_main.DecimalEncoder)


class TestNewsletterHelpers:
    def test_get_user_profile_missing_returns_empty(self):
        result = _nl_main._get_user_profile("no-such-user-xyz")
        assert result == {}

    def test_get_user_timezone_missing_user_returns_utc(self):
        result = _nl_main._get_user_timezone("no-such-user-xyz")
        assert result == "UTC"

    def test_get_user_timezone_invalid_timezone_returns_utc(self, monkeypatch):
        monkeypatch.setattr(_nl_main, "_get_user_profile", lambda uid: {"timezone": "Not/AReal_Zone"})
        result = _nl_main._get_user_timezone("u1")
        assert result == "UTC"

    def test_get_user_timezone_valid_timezone(self, monkeypatch):
        monkeypatch.setattr(_nl_main, "_get_user_profile", lambda uid: {"timezone": "Europe/London"})
        result = _nl_main._get_user_timezone("u1")
        assert result == "Europe/London"

    def test_friend_display_name_uses_username(self):
        assert _nl_main._friend_display_name({"username": "alice"}, "u1") == "alice"

    def test_friend_display_name_falls_back_to_first_last(self):
        assert _nl_main._friend_display_name({"first_name": "Alice", "last_name": "Smith"}, "u1") == "Alice Smith"

    def test_friend_display_name_falls_back_to_friend_id(self):
        assert _nl_main._friend_display_name({}, "u99") == "u99"

    def test_friend_avatar_url_returns_profile_picture_url(self):
        assert _nl_main._friend_avatar_url({"profile_picture_url": "http://img"}) == "http://img"

    def test_friend_avatar_url_returns_none_when_missing(self):
        assert _nl_main._friend_avatar_url({}) is None

    def test_parse_newsletter_id_valid(self):
        result = _nl_main._parse_newsletter_id("NEWSLETTER#u1#2026-04-23")
        assert result == ("u1", "2026-04-23")

    def test_parse_newsletter_id_invalid_prefix(self):
        assert _nl_main._parse_newsletter_id("WRONG#u1#2026-04-23") is None

    def test_parse_newsletter_id_bad_date(self):
        assert _nl_main._parse_newsletter_id("NEWSLETTER#u1#not-a-date") is None

    def test_parse_newsletter_id_wrong_parts(self):
        assert _nl_main._parse_newsletter_id("NEWSLETTER#u1") is None

    def test_parse_newsletter_id_empty(self):
        assert _nl_main._parse_newsletter_id("") is None
