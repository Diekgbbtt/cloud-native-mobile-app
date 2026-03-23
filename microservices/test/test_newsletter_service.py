"""Tests for the Newsletter microservice."""

import boto3


class TestHealth:
    def test_root(self, newsletter_client):
        r = newsletter_client.get("/")
        assert r.status_code == 200
        assert r.json()["service"] == "newsletter"

    def test_health(self, newsletter_client):
        assert newsletter_client.get("/health").json() == {"ok": True}


class TestDaily:
    def test_daily_no_profile(self, newsletter_client):
        r = newsletter_client.get("/newsletter/daily", params={"user_id": "u1"})
        assert r.status_code == 200
        data = r.json()
        assert data["profile"] is None
        assert data["friends"] == []

    def test_daily_with_profile_and_friends(self, newsletter_client):
        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        users = dynamodb.Table("Users")
        social = dynamodb.Table("SocialGraph")

        users.put_item(
            Item={
                "PK": "USER#u1",
                "SK": "PROFILE",
                "username": "alice",
            }
        )
        social.put_item(
            Item={
                "PK": "USER#u1",
                "SK": "FRIEND#u2",
                "status": "ACCEPTED",
            }
        )

        r = newsletter_client.get("/newsletter/daily", params={"user_id": "u1"})
        data = r.json()
        assert data["profile"]["username"] == "alice"
        assert len(data["friends"]) == 1


class TestSelectFriends:
    def test_select(self, newsletter_client):
        r = newsletter_client.post(
            "/newsletter/select-friends",
            json={"user_id": "u1", "friend_ids": ["u2", "u3"]},
        )
        assert r.status_code == 200
        data = r.json()
        assert data["PK"] == "USER#u1"
        assert data["SK"] == "NEWSLETTER_SELECTION"
        assert data["friends"] == ["u2", "u3"]

    def test_select_empty_list(self, newsletter_client):
        r = newsletter_client.post(
            "/newsletter/select-friends",
            json={"user_id": "u1", "friend_ids": []},
        )
        assert r.status_code == 200
        assert r.json()["friends"] == []

    def test_select_overwrites(self, newsletter_client):
        newsletter_client.post(
            "/newsletter/select-friends",
            json={"user_id": "u1", "friend_ids": ["u2"]},
        )
        newsletter_client.post(
            "/newsletter/select-friends",
            json={"user_id": "u1", "friend_ids": ["u3", "u4"]},
        )
        r = newsletter_client.get(
            "/newsletter/settings", params={"user_id": "u1"}
        )
        assert r.json()["friends"] == ["u3", "u4"]


class TestSettings:
    def test_settings_not_set(self, newsletter_client):
        r = newsletter_client.get(
            "/newsletter/settings", params={"user_id": "u1"}
        )
        assert r.status_code == 200
        assert r.json() is None

    def test_settings_after_selection(self, newsletter_client):
        newsletter_client.post(
            "/newsletter/select-friends",
            json={"user_id": "u1", "friend_ids": ["u5"]},
        )
        r = newsletter_client.get(
            "/newsletter/settings", params={"user_id": "u1"}
        )
        assert r.json()["friends"] == ["u5"]
