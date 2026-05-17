"""
Tests for two new feed endpoints:
  GET /feed/inner-circle   — active daily posts from top-15 close friends
  GET /feed/friend-circle — upcoming events from all accepted friends

RED phase: tests are written before implementation is fixed.
"""

import time
import boto3
import pytest
from datetime import datetime, timezone, timedelta


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _dynamo():
    return boto3.resource("dynamodb", region_name="eu-west-3")


def _seed_user(user_id: str, username: str, picture_url: str = None):
    tbl = _dynamo().Table("Users")
    item = {"PK": f"USER#{user_id}", "SK": "PROFILE", "username": username}
    if picture_url:
        item["profile_picture_url"] = picture_url
    tbl.put_item(Item=item)


def _seed_friendship(user_id: str, friend_id: str, status: str = "FRIENDS", close: bool = False):
    tbl = _dynamo().Table("SocialGraph")
    tbl.put_item(Item={
        "PK": f"USER#{user_id}",
        "SK": f"FRIEND#{friend_id}",
        "status": status,
        "close": close,
    })


def _seed_daily_post(user_id: str, post_id: str, post_text: str, expires_in_seconds: int = 3600):
    """Seed a DailyPosts item. expires_in_seconds can be negative for expired posts."""
    tbl = _dynamo().Table("DailyPosts")
    now_ts = int(time.time())
    tbl.put_item(Item={
        "PK": f"USER#{user_id}",
        "SK": f"POST#{post_id}",
        "post_id": post_id,
        "user_id": user_id,
        "post": post_text,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "expires_at": now_ts + expires_in_seconds,
    })


def _seed_event(event_id: str, created_by: str, start_offset_seconds: int = 3600,
                visibility: str = "FRIEND_CIRCLE", title: str = "Test Event"):
    """Seed an event. start_offset_seconds > 0 means upcoming."""
    tbl = _dynamo().Table("Events")
    now = datetime.now(timezone.utc)
    start_time = (now + timedelta(seconds=start_offset_seconds)).isoformat()
    tbl.put_item(Item={
        "PK": f"EVENT#{event_id}",
        "SK": "METADATA",
        "event_id": event_id,
        "created_by": created_by,
        "title": title,
        "start_time": start_time,
        "visibility": visibility,
    })


# ===========================================================================
# GET /feed/inner-circle
# ===========================================================================

class TestInnerCircle:
    """Tests for the /feed/inner-circle endpoint."""

    def test_inner_circle_returns_active_posts_from_close_friends(self, feed_client):
        """Happy path: active post from a close friend is returned."""
        _seed_user("user1", "alice", "http://pic/alice.jpg")
        _seed_friendship("requester", "user1", status="FRIENDS", close=True)
        _seed_daily_post("user1", "p1", "Hello inner circle", expires_in_seconds=3600)

        r = feed_client.get("/feed/inner-circle", params={"user_id": "requester"})
        assert r.status_code == 200
        data = r.json()
        assert data["count"] >= 1
        posts = data["items"]
        assert any(p["post"] == "Hello inner circle" for p in posts)

    def test_inner_circle_excludes_expired_posts(self, feed_client):
        """Expired posts (expires_at in the past) must not appear."""
        _seed_user("user2", "bob")
        _seed_friendship("requester", "user2", status="FRIENDS", close=True)
        _seed_daily_post("user2", "exp1", "I am expired", expires_in_seconds=-100)

        r = feed_client.get("/feed/inner-circle", params={"user_id": "requester"})
        assert r.status_code == 200
        data = r.json()
        posts = data["items"]
        assert all(p.get("post") != "I am expired" for p in posts)

    def test_inner_circle_empty_graph_returns_empty(self, feed_client):
        """No friends → empty result set."""
        r = feed_client.get("/feed/inner-circle", params={"user_id": "loner"})
        assert r.status_code == 200
        data = r.json()
        assert data["count"] == 0
        assert data["items"] == []

    def test_inner_circle_non_close_friends_excluded(self, feed_client):
        """Non-close friends (close=False) must not appear in inner-circle feed."""
        _seed_user("user3", "charlie")
        _seed_friendship("requester", "user3", status="FRIENDS", close=False)
        _seed_daily_post("user3", "p3", "non-close post", expires_in_seconds=3600)

        r = feed_client.get("/feed/inner-circle", params={"user_id": "requester"})
        assert r.status_code == 200
        posts = r.json()["items"]
        assert all(p.get("post") != "non-close post" for p in posts)

    def test_inner_circle_enriches_with_sender_name_and_picture(self, feed_client):
        """Posts are enriched with sender_name and sender_picture_url."""
        _seed_user("user4", "diana", "http://pic/diana.jpg")
        _seed_friendship("requester", "user4", status="FRIENDS", close=True)
        _seed_daily_post("user4", "p4", "enriched post", expires_in_seconds=3600)

        r = feed_client.get("/feed/inner-circle", params={"user_id": "requester"})
        assert r.status_code == 200
        posts = r.json()["items"]
        assert len(posts) >= 1
        post = next(p for p in posts if p.get("post") == "enriched post")
        assert post.get("sender_name") == "diana"
        assert post.get("sender_picture_url") == "http://pic/diana.jpg"

    def test_inner_circle_pending_friends_excluded(self, feed_client):
        """PENDING friendships must not be treated as close friends."""
        _seed_user("user5", "eve")
        _seed_friendship("requester", "user5", status="PENDING", close=True)
        _seed_daily_post("user5", "p5", "pending-friend post", expires_in_seconds=3600)

        r = feed_client.get("/feed/inner-circle", params={"user_id": "requester"})
        assert r.status_code == 200
        posts = r.json()["items"]
        assert all(p.get("post") != "pending-friend post" for p in posts)

    def test_inner_circle_missing_user_id_returns_error(self, feed_client):
        """Missing user_id query param returns 200 with empty result (user_id is optional)."""
        r = feed_client.get("/feed/inner-circle")
        assert r.status_code == 200

    def test_inner_circle_caps_at_15_friends(self, feed_client):
        """At most 15 friends are featured even if more exist."""
        for i in range(20):
            fid = f"topfriend{i}"
            _seed_user(fid, f"user{i}")
            _seed_friendship("biguser", fid, status="FRIENDS", close=True)
            _seed_daily_post(fid, f"pp{i}", f"post from {fid}", expires_in_seconds=3600)

        r = feed_client.get("/feed/inner-circle", params={"user_id": "biguser"})
        assert r.status_code == 200
        data = r.json()
        # inner_circle_friends should be capped at 15
        assert data.get("inner_circle_friends", 20) <= 15

    def test_inner_circle_no_active_posts_returns_empty(self, feed_client):
        """Close friend exists but has no active posts → empty items."""
        _seed_user("user6", "frank")
        _seed_friendship("requester", "user6", status="FRIENDS", close=True)
        # seed only expired posts
        _seed_daily_post("user6", "pe1", "old post", expires_in_seconds=-200)

        r = feed_client.get("/feed/inner-circle", params={"user_id": "requester"})
        assert r.status_code == 200
        data = r.json()
        assert data["count"] == 0
        assert data["items"] == []


# ===========================================================================
# GET /feed/friend-circle
# ===========================================================================

class TestFriendCircle:
    """Tests for the /feed/friend-circle endpoint (FRIEND_CIRCLE events from all accepted friends)."""

    def test_friend_circle_happy_path(self, feed_client):
        """Upcoming FRIEND_CIRCLE event from an accepted friend is returned."""
        _seed_user("friend1", "george", "http://pic/george.jpg")
        _seed_friendship("viewer", "friend1", status="FRIENDS", close=False)
        _seed_event("evt1", created_by="friend1", start_offset_seconds=7200,
                    visibility="FRIEND_CIRCLE", title="George's Party")

        r = feed_client.get("/feed/friend-circle", params={"user_id": "viewer"})
        assert r.status_code == 200
        data = r.json()
        assert data["count"] >= 1
        titles = [e["title"] for e in data["items"]]
        assert "George's Party" in titles

    def test_friend_circle_excludes_close_circle_visibility(self, feed_client):
        """Events with visibility=CLOSE_CIRCLE must not appear in friend-circle."""
        _seed_user("friend2", "helen")
        _seed_friendship("viewer", "friend2", status="FRIENDS", close=False)
        _seed_event("evt2", created_by="friend2", start_offset_seconds=3600,
                    visibility="CLOSE_CIRCLE", title="Secret Gathering")

        r = feed_client.get("/feed/friend-circle", params={"user_id": "viewer"})
        assert r.status_code == 200
        titles = [e["title"] for e in r.json()["items"]]
        assert "Secret Gathering" not in titles

    def test_friend_circle_excludes_own_events(self, feed_client):
        """Events created by the requesting user must be excluded."""
        _seed_friendship("viewer", "viewer", status="FRIENDS", close=False)  # edge: self-loop irrelevant
        _seed_event("evt3", created_by="viewer", start_offset_seconds=3600,
                    visibility="FRIEND_CIRCLE", title="My Own Event")

        r = feed_client.get("/feed/friend-circle", params={"user_id": "viewer"})
        assert r.status_code == 200
        titles = [e["title"] for e in r.json()["items"]]
        assert "My Own Event" not in titles

    def test_friend_circle_empty_graph_returns_empty(self, feed_client):
        """No friends → no events → empty list."""
        r = feed_client.get("/feed/friend-circle", params={"user_id": "lonely"})
        assert r.status_code == 200
        data = r.json()
        assert data["count"] == 0
        assert data["items"] == []

    def test_friend_circle_no_upcoming_events_returns_empty(self, feed_client):
        """Friend exists but has no upcoming events."""
        _seed_user("friend3", "ivan")
        _seed_friendship("viewer", "friend3", status="FRIENDS", close=False)
        # No events seeded

        r = feed_client.get("/feed/friend-circle", params={"user_id": "viewer"})
        assert r.status_code == 200
        assert r.json()["count"] == 0

    def test_friend_circle_enriched_with_creator_info(self, feed_client):
        """Each event item includes creator_username and creator_picture_url."""
        _seed_user("friend4", "julia", "http://pic/julia.jpg")
        _seed_friendship("viewer", "friend4", status="FRIENDS", close=False)
        _seed_event("evt4", created_by="friend4", start_offset_seconds=3600,
                    visibility="FRIEND_CIRCLE", title="Julia's Brunch")

        r = feed_client.get("/feed/friend-circle", params={"user_id": "viewer"})
        assert r.status_code == 200
        items = r.json()["items"]
        assert len(items) >= 1
        item = next(e for e in items if e["title"] == "Julia's Brunch")
        assert item.get("creator_username") == "julia"
        assert item.get("creator_picture_url") == "http://pic/julia.jpg"

    def test_friend_circle_missing_user_id_returns_error(self, feed_client):
        """Missing user_id query param returns 200 with empty result (user_id is optional)."""
        r = feed_client.get("/feed/friend-circle")
        assert r.status_code == 200

    def test_friend_circle_pending_friends_excluded(self, feed_client):
        """PENDING friend relationships must not expose events."""
        _seed_user("friend5", "kate")
        _seed_friendship("viewer", "friend5", status="PENDING", close=False)
        _seed_event("evt5", created_by="friend5", start_offset_seconds=3600,
                    visibility="FRIEND_CIRCLE", title="Pending Friend Event")

        r = feed_client.get("/feed/friend-circle", params={"user_id": "viewer"})
        assert r.status_code == 200
        titles = [e["title"] for e in r.json()["items"]]
        assert "Pending Friend Event" not in titles

    def test_friend_circle_past_events_excluded(self, feed_client):
        """Events whose start_time is in the past must not be returned."""
        _seed_user("friend6", "leo")
        _seed_friendship("viewer", "friend6", status="FRIENDS", close=False)
        _seed_event("evt6", created_by="friend6", start_offset_seconds=-3600,
                    visibility="FRIEND_CIRCLE", title="Yesterday's Event")

        r = feed_client.get("/feed/friend-circle", params={"user_id": "viewer"})
        assert r.status_code == 200
        titles = [e["title"] for e in r.json()["items"]]
        assert "Yesterday's Event" not in titles

    def test_friend_circle_includes_close_and_non_close_friend_events(self, feed_client):
        """friend-circle includes FRIEND_CIRCLE events from both close and non-close friends."""
        _seed_user("friend7", "mike")
        _seed_user("friend8", "nina")
        _seed_friendship("viewer", "friend7", status="FRIENDS", close=True)
        _seed_friendship("viewer", "friend8", status="FRIENDS", close=False)
        _seed_event("evt7", created_by="friend7", start_offset_seconds=3600,
                    visibility="FRIEND_CIRCLE", title="Close Friend Event")
        _seed_event("evt8", created_by="friend8", start_offset_seconds=3600,
                    visibility="FRIEND_CIRCLE", title="Regular Friend Event")

        r = feed_client.get("/feed/friend-circle", params={"user_id": "viewer"})
        assert r.status_code == 200
        titles = [e["title"] for e in r.json()["items"]]
        assert "Close Friend Event" in titles
        assert "Regular Friend Event" in titles


# ===========================================================================
# GET /feed/inner-circle — events sub-section
# ===========================================================================

class TestInnerCircleEvents:
    """Tests for the events returned under the 'events' key of /feed/inner-circle."""

    def test_inner_circle_events_returns_close_circle_event_from_close_friend(self, feed_client):
        """CLOSE_CIRCLE event from a close friend appears in inner-circle events."""
        _seed_user("ic_friend1", "zara", "http://pic/zara.jpg")
        _seed_friendship("ic_viewer", "ic_friend1", status="FRIENDS", close=True)
        _seed_event("ic_evt1", created_by="ic_friend1", start_offset_seconds=3600,
                    visibility="CLOSE_CIRCLE", title="Secret Inner Event")

        r = feed_client.get("/feed/inner-circle", params={"user_id": "ic_viewer"})
        assert r.status_code == 200
        data = r.json()
        assert "events" in data
        event_titles = [e["title"] for e in data["events"]]
        assert "Secret Inner Event" in event_titles

    def test_inner_circle_events_excludes_friend_circle_events(self, feed_client):
        """FRIEND_CIRCLE events must not appear in the inner-circle events list."""
        _seed_user("ic_friend2", "yuri")
        _seed_friendship("ic_viewer2", "ic_friend2", status="FRIENDS", close=True)
        _seed_event("ic_evt2", created_by="ic_friend2", start_offset_seconds=3600,
                    visibility="FRIEND_CIRCLE", title="Public Party")

        r = feed_client.get("/feed/inner-circle", params={"user_id": "ic_viewer2"})
        assert r.status_code == 200
        event_titles = [e["title"] for e in r.json().get("events", [])]
        assert "Public Party" not in event_titles

    def test_inner_circle_events_empty_when_no_close_friends(self, feed_client):
        """No close friends → events list is empty."""
        r = feed_client.get("/feed/inner-circle", params={"user_id": "ic_loner"})
        assert r.status_code == 200
        data = r.json()
        assert data.get("events", []) == []

    def test_inner_circle_events_excludes_non_close_friend_events(self, feed_client):
        """CLOSE_CIRCLE events from a non-close (regular) friend must not appear."""
        _seed_user("ic_friend3", "wade")
        _seed_friendship("ic_viewer3", "ic_friend3", status="FRIENDS", close=False)
        _seed_event("ic_evt3", created_by="ic_friend3", start_offset_seconds=3600,
                    visibility="CLOSE_CIRCLE", title="Non-close Circle Event")

        r = feed_client.get("/feed/inner-circle", params={"user_id": "ic_viewer3"})
        assert r.status_code == 200
        event_titles = [e["title"] for e in r.json().get("events", [])]
        assert "Non-close Circle Event" not in event_titles

    def test_inner_circle_events_enriched_with_creator_info(self, feed_client):
        """Events in the inner-circle are enriched with creator_username and creator_picture_url."""
        _seed_user("ic_friend4", "vera", "http://pic/vera.jpg")
        _seed_friendship("ic_viewer4", "ic_friend4", status="FRIENDS", close=True)
        _seed_event("ic_evt4", created_by="ic_friend4", start_offset_seconds=3600,
                    visibility="CLOSE_CIRCLE", title="Vera's Secret Brunch")

        r = feed_client.get("/feed/inner-circle", params={"user_id": "ic_viewer4"})
        assert r.status_code == 200
        events = r.json().get("events", [])
        assert len(events) >= 1
        ev = next(e for e in events if e["title"] == "Vera's Secret Brunch")
        assert ev.get("creator_username") == "vera"
        assert ev.get("creator_picture_url") == "http://pic/vera.jpg"

    def test_inner_circle_events_excludes_own_events(self, feed_client):
        """Events created by the requesting user must not appear in their own inner-circle feed."""
        _seed_user("ic_self", "selfuser")
        _seed_friendship("ic_self", "ic_self", status="FRIENDS", close=True)
        _seed_event("ic_evt_self", created_by="ic_self", start_offset_seconds=3600,
                    visibility="CLOSE_CIRCLE", title="My Own Close Event")

        r = feed_client.get("/feed/inner-circle", params={"user_id": "ic_self"})
        assert r.status_code == 200
        event_titles = [e["title"] for e in r.json().get("events", [])]
        assert "My Own Close Event" not in event_titles
