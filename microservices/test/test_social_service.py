import importlib
import os
import sys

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


def _load_social_main():
    svc_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "social"))
    if svc_path not in sys.path:
        sys.path.insert(0, svc_path)

    for mod_name in ("main", "dynamo"):
        sys.modules.pop(mod_name, None)

    social_main = importlib.import_module("main")
    importlib.reload(social_main)
    return social_main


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


# Additional tests migrated from test_social_main_extra.py
def test_convert_decimals():
    from decimal import Decimal

    social_main = _load_social_main()

    data = {"a": Decimal("2"), "b": Decimal("2.5"), "c": [Decimal("3")]} 
    out = social_main.convert_decimals(data)
    assert isinstance(out["a"], int)
    assert isinstance(out["b"], float)
    assert isinstance(out["c"][0], int)


def test_friend_request_accept_reject_flow():
    import boto3
    import pytest

    social_main = _load_social_main()

    ddb = boto3.resource("dynamodb", region_name="eu-west-3")
    table = ddb.Table("SocialGraph")

    # send to self -> HTTPException
    with pytest.raises(social_main.HTTPException):
        social_main.send_friend_request(social_main.FriendRequestBody(from_user_id="u1", to_user_id="u1"), caller_id="u1")

    # send a request u1->u2
    res = social_main.send_friend_request(social_main.FriendRequestBody(from_user_id="u1", to_user_id="u2"), caller_id="u1")
    assert res["status"] == "PENDING"

    # duplicate request should raise 409
    with pytest.raises(social_main.HTTPException):
        social_main.send_friend_request(social_main.FriendRequestBody(from_user_id="u1", to_user_id="u2"), caller_id="u1")

    # accept the request
    acc = social_main.accept_friend_request(social_main.FriendActionBody(user_id="u2", friend_id="u1"), caller_id="u2")
    assert acc["status"] == "FRIENDS"

    # now delete friendship
    delr = social_main.delete_friendship(social_main.FriendActionBody(user_id="u1", friend_id="u2"), caller_id="u1")
    assert delr["deleted"] is True


def test_pending_and_status_paths():
    import boto3
    import pytest

    social_main = _load_social_main()

    ddb = boto3.resource("dynamodb", region_name="eu-west-3")
    table = ddb.Table("SocialGraph")

    # seed a pending received for uA from uB
    table.put_item(Item={"PK": "USER#uA", "SK": "FRIEND#uB", "status": "PENDING", "initiated_by": "uB"})

    pending = social_main.get_pending("uA", caller_id="uA")
    assert any(p["friend_id"] == "uB" for p in pending["received"])

    # status none
    st = social_main.get_status("uA", "unknown", caller_id="uA")
    assert st["status"] == "NONE"

    # path status with self raises
    with pytest.raises(social_main.HTTPException):
        social_main.get_status_path("u1", "u1", caller_id="u1")


def test_toggle_close_friendship_limit():
    import boto3

    social_main = _load_social_main()

    ddb = boto3.resource("dynamodb", region_name="eu-west-3")
    table = ddb.Table("SocialGraph")

    # seed 25 close friends for uX
    for i in range(25):
        table.put_item(Item={"PK": "USER#uX", "SK": f"FRIEND#f{i}", "status": "FRIENDS", "close": True})

    # seed one friendship to toggle
    table.put_item(Item={"PK": "USER#uX", "SK": "FRIEND#new", "status": "FRIENDS", "close": False})

    # toggling to close should raise 422 due to limit
    with pytest.raises(social_main.HTTPException):
        social_main.toggle_close_friendship(social_main.ToggleCloseBody(user_id="uX", friend_id="new", close=True), caller_id="uX")


def test_social_request_accept_reject_status_and_delete_flow(social_client):
    import boto3
    import json

    # self-request is rejected
    r = social_client.post(
        "/social/request",
        json={"from_user_id": "u1", "to_user_id": "u1"},
    )
    assert r.status_code == 400

    # create a request and verify duplicate detection
    r = social_client.post(
        "/social/request",
        json={"from_user_id": "u1", "to_user_id": "u2"},
    )
    assert r.status_code == 200
    assert r.json()["status"] == "PENDING"

    dup = social_client.post(
        "/social/request",
        json={"from_user_id": "u1", "to_user_id": "u2"},
    )
    assert dup.status_code == 409

    pending_sent = social_client.get("/social/status", params={"user_id": "u1", "other_user_id": "u2"})
    pending_received = social_client.get("/social/status", params={"user_id": "u2", "other_user_id": "u1"})
    assert pending_sent.json()["status"] == "PENDING_SENT"
    assert pending_received.json()["status"] == "PENDING_RECEIVED"

    accepted = social_client.post(
        "/social/accept",
        json={"user_id": "u2", "friend_id": "u1"},
    )
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "FRIENDS"

    status_after_accept = social_client.get("/social/status", params={"user_id": "u1", "other_user_id": "u2"})
    assert status_after_accept.json()["status"] == "FRIENDS"

    import json
    deleted = social_client.request(
        "DELETE",
        "/social/friendship",
        json={"user_id": "u1", "friend_id": "u2"},
    )
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True

    status_after_delete = social_client.get("/social/status", params={"user_id": "u1", "other_user_id": "u2"})
    assert status_after_delete.json()["status"] == "NONE"


def test_social_request_internal_error_returns_500(social_client, monkeypatch):
    import main as social_main

    class BrokenTable:
        def get_item(self, *args, **kwargs):
            return {}

        def put_item(self, *args, **kwargs):
            raise RuntimeError("boom")

    monkeypatch.setattr(social_main, "social_graph_table", BrokenTable())
    r = social_client.post("/social/request", json={"from_user_id": "u1", "to_user_id": "u2"})
    assert r.status_code == 500


def test_social_get_friends_internal_error_returns_500(social_client, monkeypatch):
    import main as social_main

    class BrokenTable:
        def query(self, *args, **kwargs):
            raise RuntimeError("boom")

    monkeypatch.setattr(social_main, "social_graph_table", BrokenTable())
    r = social_client.get("/social/friends", params={"user_id": "u1"}, headers={"Authorization": "Bearer dummy"})
    assert r.status_code == 500


def test_social_accept_and_reject_error_branches(social_client):
    import boto3
    import json

    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    table.put_item(Item={
        "PK": "USER#u1",
        "SK": "FRIEND#u2",
        "status": "PENDING",
        "initiated_by": "u2",
    })

    accept = social_client.post(
        "/social/accept",
        json={"user_id": "u2", "friend_id": "u1"},
    )
    assert accept.status_code == 400

    reject = social_client.post(
        "/social/reject",
        json={"user_id": "u2", "friend_id": "u1"},
    )
    assert reject.status_code == 400


def test_social_get_friends_and_enriched_friends(monkeypatch, social_client):
    import asyncio
    import boto3
    import httpx
    import main as social_main

    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    table.put_item(Item={"PK": "USER#u1", "SK": "FRIEND#u2", "status": "FRIENDS", "close": True})
    table.put_item(Item={"PK": "USER#u1", "SK": "FRIEND#u3", "status": "FRIENDS", "close": False})

    class FakeResponse:
        def __init__(self, status_code, payload=None, text=""):
            self.status_code = status_code
            self._payload = payload or {}
            self.text = text

        def json(self):
            return self._payload

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def get(self, url, headers=None, timeout=None):
            if "u2" in url:
                return FakeResponse(200, {
                    "user_id": "u2",
                    "username": "alice",
                    "first_name": "Alice",
                    "last_name": "Example",
                    "profile_picture_url": "https://cdn.example.com/u2.jpg",
                })
            return FakeResponse(500, text="missing")

    class FakeAsyncResponse:
        def __init__(self, status_code, payload=None, text=""):
            self.status_code = status_code
            self._payload = payload or {}
            self.text = text

        def json(self):
            return self._payload

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, url, **kwargs):
            if "user_id=u1" in url or "/u1" in url:
                return FakeAsyncResponse(200, {
                    "user_id": "u1",
                    "username": "u1",
                    "first_name": "U1",
                    "last_name": "User",
                    "profile_picture_url": None,
                    "created_at": "2026-01-01T00:00:00Z",
                })
            if "u2" in url:
                return FakeAsyncResponse(200, {
                    "user_id": "u2",
                    "username": "alice",
                    "first_name": "Alice",
                    "last_name": "Example",
                    "profile_picture_url": "https://cdn.example.com/u2.jpg",
                    "created_at": "2026-01-01T00:00:00Z",
                })
            return FakeAsyncResponse(503, text="unavailable")

    monkeypatch.setattr(httpx, "Client", FakeClient)
    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)

    friends = social_client.get("/social/friends", params={"user_id": "u1"}, headers={"Authorization": "Bearer dummy"})
    assert friends.status_code == 200
    assert friends.json()["user_id"] == "u1"
    assert any(friend["user_id"] == "u2" for friend in friends.json()["friends"])

    enriched = asyncio.run(social_main.get_friends_enriched("u1", caller_id="u1", authorization="Bearer dummy"))
    assert enriched["user_id"] == "u1"
    assert any(friend["user_id"] == "u2" for friend in enriched["friends"])
    assert any(friend.get("close") is True for friend in enriched["friends"])


def test_social_pending_and_pending_requests(monkeypatch, social_client):
    import asyncio
    import boto3
    import httpx
    import main as social_main

    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    table.put_item(Item={"PK": "USER#u1", "SK": "FRIEND#u2", "status": "PENDING", "initiated_by": "u1", "created_at": "2026-01-01T00:00:00Z"})
    table.put_item(Item={"PK": "USER#u1", "SK": "FRIEND#u3", "status": "PENDING", "initiated_by": "u3", "created_at": "2026-01-02T00:00:00Z"})

    class FakeAsyncResponse:
        def __init__(self, status_code, payload=None):
            self.status_code = status_code
            self._payload = payload or {}
            self.text = ""

        def json(self):
            return self._payload

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, url):
            if "u3" in url:
                return FakeAsyncResponse(200, {
                    "user_id": "u3",
                    "username": "pending-user",
                    "first_name": "Pending",
                    "last_name": "User",
                    "profile_picture_url": None,
                })
            return FakeAsyncResponse(404)

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)

    pending = social_client.get("/social/pending", params={"user_id": "u1"})
    assert pending.status_code == 200
    assert len(pending.json()["sent"]) == 1
    assert len(pending.json()["received"]) == 1

    enriched = asyncio.run(social_main.get_pending_requests("u1", caller_id="u1", authorization="Bearer dummy"))
    assert enriched["user_id"] == "u1"
    assert any(item["user_id"] == "u3" for item in enriched["pending_requests"])

    with pytest.raises(social_main.HTTPException):
        asyncio.run(social_main.get_pending_requests("", caller_id="", authorization="Bearer dummy"))


def test_social_enriched_friends_and_pending_requests_no_items(monkeypatch):
    import asyncio
    import httpx
    import main as social_main

    class FakeAsyncResponse:
        def __init__(self, status_code, payload=None):
            self.status_code = status_code
            self._payload = payload or {}
            self.text = ""

        def json(self):
            return self._payload

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, url, **kwargs):
            return FakeAsyncResponse(200, {
                "user_id": "lonely",
                "username": "lonely",
                "first_name": "Lonely",
                "last_name": "User",
                "profile_picture_url": None,
            })

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)

    # Test with no friends/pending
    enriched = asyncio.run(social_main.get_friends_enriched("lonely", caller_id="lonely", authorization="Bearer dummy"))
    assert enriched == {"user_id": "lonely", "friends": []}

    pending = asyncio.run(social_main.get_pending_requests("lonely", caller_id="lonely", authorization="Bearer dummy"))
    assert pending == {"user_id": "lonely", "pending_requests": []}


def test_social_get_status_and_path_variants(social_client):
    import boto3

    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    table.put_item(Item={"PK": "USER#u1", "SK": "FRIEND#u2", "status": "PENDING", "initiated_by": "u1"})
    table.put_item(Item={"PK": "USER#u1", "SK": "FRIEND#u3", "status": "PENDING", "initiated_by": "u9"})
    table.put_item(Item={"PK": "USER#u1", "SK": "FRIEND#u4", "status": "FRIENDS"})

    assert social_client.get("/social/status", params={"user_id": "u1", "other_user_id": "u2"}).json()["status"] == "PENDING_SENT"
    assert social_client.get("/social/status", params={"user_id": "u1", "other_user_id": "u3"}).json()["status"] == "PENDING_RECEIVED"
    assert social_client.get("/social/status", params={"user_id": "u1", "other_user_id": "u4"}).json()["status"] == "FRIENDS"
    assert social_client.get("/social/status", params={"user_id": "u1", "other_user_id": "u99"}).json()["status"] == "NONE"

    assert social_client.get("/social/status/u2", params={"user_id": "u1"}).json()["status"] == "PENDING_SENT"
    assert social_client.get("/social/status/u99", params={"user_id": "u1"}).json()["status"] == "NONE"
    assert social_client.get("/social/status/u1", params={"user_id": "u1"}).status_code == 400


def test_social_toggle_close_friendship_success_and_not_found(social_client):
    import boto3
    import json

    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    table.put_item(Item={"PK": "USER#u1", "SK": "FRIEND#u2", "status": "FRIENDS", "close": False})
    table.put_item(Item={"PK": "USER#u2", "SK": "FRIEND#u1", "status": "FRIENDS", "close": False})

    r = social_client.patch(
        "/social/close-friendship",
        json={"user_id": "u1", "friend_id": "u2", "close": True},
    )
    assert r.status_code == 200
    assert r.json()["close"] is True

    item = table.get_item(Key={"PK": "USER#u2", "SK": "FRIEND#u1"}).get("Item")
    assert item and item.get("close") is True

    missing = social_client.patch(
        "/social/close-friendship",
        json={"user_id": "u9", "friend_id": "u10", "close": True},
    )
    assert missing.status_code == 404


# ---------------------------------------------------------------------------
# Additional coverage tests
# ---------------------------------------------------------------------------

def test_social_root_and_health_and_metrics(social_client):
    assert social_client.get("/").json()["service"] == "social"
    assert social_client.get("/health").json()["ok"] is True
    assert social_client.get("/metrics").status_code == 200


def test_send_friend_request_to_self_returns_400(social_client):
    r = social_client.post(
        "/social/request",
        json={"from_user_id": "u1", "to_user_id": "u1"},
    )
    assert r.status_code == 400


def test_accept_wrong_initiator_returns_400(social_client):
    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    # u2 initiates to u1 — but we record initiated_by=u1 (wrong), so accept should fail
    table.put_item(Item={
        "PK": "USER#u1", "SK": "FRIEND#u2",
        "status": "PENDING", "initiated_by": "u1",
    })
    table.put_item(Item={
        "PK": "USER#u2", "SK": "FRIEND#u1",
        "status": "PENDING", "initiated_by": "u1",
    })
    r = social_client.post(
        "/social/accept",
        json={"user_id": "u1", "friend_id": "u2"},
    )
    assert r.status_code == 400


def test_reject_wrong_initiator_returns_400(social_client):
    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    table.put_item(Item={
        "PK": "USER#ua", "SK": "FRIEND#ub",
        "status": "PENDING", "initiated_by": "ua",
    })
    table.put_item(Item={
        "PK": "USER#ub", "SK": "FRIEND#ua",
        "status": "PENDING", "initiated_by": "ua",
    })
    # ua tries to reject — but ua is the initiator so "no incoming request"
    r = social_client.post(
        "/social/reject",
        json={"user_id": "ua", "friend_id": "ub"},
    )
    assert r.status_code == 400


def test_delete_friendship_not_found_returns_404(social_client):
    r = social_client.request(
        "DELETE",
        "/social/friendship",
        json={"user_id": "ux", "friend_id": "uy"},
    )
    assert r.status_code == 404


def test_get_status_pending_received(social_client):
    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    table.put_item(Item={
        "PK": "USER#ur", "SK": "FRIEND#us",
        "status": "PENDING", "initiated_by": "us",
    })
    r = social_client.get("/social/status", params={"user_id": "ur", "other_user_id": "us"})
    assert r.status_code == 200
    assert r.json()["status"] == "PENDING_RECEIVED"


def test_get_status_path_same_user_returns_400(social_client):
    r = social_client.get("/social/status/u1", params={"user_id": "u1"})
    assert r.status_code == 400


def test_get_status_path_pending_received(social_client):
    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    table.put_item(Item={
        "PK": "USER#up", "SK": "FRIEND#uq",
        "status": "PENDING", "initiated_by": "uq",
    })
    r = social_client.get("/social/status/uq", params={"user_id": "up"})
    assert r.status_code == 200
    assert r.json()["status"] == "PENDING_RECEIVED"


def test_get_pending_requests_empty(social_client):
    r = social_client.get("/social/pending-requests", params={"user_id": "no-requests-user"}, headers={"Authorization": "Bearer dummy"})
    assert r.status_code == 200
    assert r.json()["pending_requests"] == []


def test_toggle_close_friendship_wrong_caller_returns_403(social_client):
    # Use caller_id query param override so caller="alice" != req.user_id="other" → 403
    r = social_client.patch(
        "/social/close-friendship",
        params={"caller_id": "alice"},
        json={"user_id": "other", "friend_id": "u2", "close": True},
    )
    assert r.status_code == 403


def test_get_pending_shows_sent_and_received(social_client):
    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    # u_pending sent a request to u_other
    table.put_item(Item={
        "PK": "USER#u_pending", "SK": "FRIEND#u_other",
        "status": "PENDING", "initiated_by": "u_pending",
        "created_at": "2026-01-01T00:00:00+00:00",
    })
    # u_third sent a request to u_pending (received)
    table.put_item(Item={
        "PK": "USER#u_pending", "SK": "FRIEND#u_third",
        "status": "PENDING", "initiated_by": "u_third",
        "created_at": "2026-01-01T00:00:00+00:00",
    })
    r = social_client.get("/social/pending", params={"user_id": "u_pending"})
    assert r.status_code == 200
    data = r.json()
    sent_ids = [e["friend_id"] for e in data["sent"]]
    received_ids = [e["friend_id"] for e in data["received"]]
    assert "u_other" in sent_ids
    assert "u_third" in received_ids
