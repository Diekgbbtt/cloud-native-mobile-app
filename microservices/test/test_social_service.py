import boto3
import pytest


def _seed_friendship(user_id, friend_id, close=False):
    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    for pk, sk in [(user_id, friend_id), (friend_id, user_id)]:
        table.put_item(Item={
            "PK": f"USER#{pk}",
            "SK": f"FRIEND#{sk}",
            "status": "FRIENDS",
            **({"close": close} if close else {}),
        })


class TestToggleCloseFriendship:
    def test_set_close_returns_close_true(self, social_client):
        _seed_friendship("u1", "u2")
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "u2", "close": True},
        )
        assert r.status_code == 200
        assert r.json()["close"] is True

    def test_both_sides_updated(self, social_client):
        _seed_friendship("u1", "u2")
        social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "u2", "close": True},
        )
        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
        item_reverse = table.get_item(
            Key={"PK": "USER#u2", "SK": "FRIEND#u1"}
        ).get("Item", {})
        assert item_reverse.get("close") is True

    def test_unset_close_returns_close_false(self, social_client):
        _seed_friendship("u1", "u2", close=True)
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "u2", "close": False},
        )
        assert r.status_code == 200
        assert r.json()["close"] is False

    def test_not_found_returns_404(self, social_client):
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "u99", "close": True},
        )
        assert r.status_code == 404

    def test_pending_friendship_returns_404(self, social_client):
        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
        table.put_item(Item={
            "PK": "USER#u1", "SK": "FRIEND#u2",
            "status": "PENDING", "initiated_by": "u1",
        })
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "u2", "close": True},
        )
        assert r.status_code == 404

    def test_max_25_limit_enforced(self, social_client):
        for i in range(25):
            _seed_friendship("u1", f"f{i}", close=True)
        _seed_friendship("u1", "f_extra")
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "f_extra", "close": True},
        )
        assert r.status_code == 422

    def test_already_close_idempotent_no_limit_error(self, social_client):
        for i in range(25):
            _seed_friendship("u1", f"f{i}", close=True)
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "f0", "close": True},
        )
        assert r.status_code == 200
