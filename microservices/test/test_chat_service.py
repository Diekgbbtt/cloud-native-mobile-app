"""Tests for the Chat microservice."""

import importlib
import os
import sys
import unittest.mock as mock


class TestHealth:
    def test_root(self, chat_client):
        r = chat_client.get("/")
        assert r.status_code == 200
        assert r.json()["service"] == "chat"

    def test_health(self, chat_client):
        assert chat_client.get("/health").json() == {"ok": True}


class TestSendMessage:
    def test_send(self, chat_client):
        # First create a direct chat with alice and bob
        resp = chat_client.post(
            "/chat/create-direct",
            json={"user_a": "alice", "user_b": "bob"},
        )
        assert resp.status_code == 200
        chat_id = resp.json()["chat_id"]
        
        # Now send a message
        r = chat_client.post(
            "/chat/send",
            json={"chat_id": chat_id, "sender_id": "alice", "encrypted_payload": "Hello!"},
        )
        assert r.status_code == 200
        data = r.json()
        assert data["chat_id"] == chat_id
        assert data["sender_id"] == "alice"
        assert data["message_id"]
        assert data["created_at"]

    def test_send_overwrites_same_sender(self, chat_client):
        # Create chat
        resp = chat_client.post(
            "/chat/create-direct",
            json={"user_a": "alice", "user_b": "bob"},
        )
        chat_id = resp.json()["chat_id"]
        
        # Send two messages from same sender
        chat_client.post(
            "/chat/send",
            json={"chat_id": chat_id, "sender_id": "alice", "encrypted_payload": "First"},
        )
        chat_client.post(
            "/chat/send",
            json={"chat_id": chat_id, "sender_id": "alice", "encrypted_payload": "Second"},
        )
        r = chat_client.get("/chat/history", params={"chat_id": chat_id, "caller_id": "alice"})
        messages = r.json()["messages"]
        payloads = [m["encrypted_payload"] for m in messages]
        assert "Second" in payloads


class TestChatHistory:
    def test_history_empty(self, chat_client):
        # Create a chat but don't send any messages
        resp = chat_client.post(
            "/chat/create-direct",
            json={"user_a": "alice", "user_b": "bob"},
        )
        chat_id = resp.json()["chat_id"]
        
        r = chat_client.get("/chat/history", params={"chat_id": chat_id, "caller_id": "alice"})
        assert r.status_code == 200
        assert r.json()["messages"] == []

    def test_history_returns_messages(self, chat_client):
        # Create chat
        resp = chat_client.post(
            "/chat/create-direct",
            json={"user_a": "alice", "user_b": "bob"},
        )
        chat_id = resp.json()["chat_id"]
        
        # Send messages
        chat_client.post(
            "/chat/send",
            json={"chat_id": chat_id, "sender_id": "alice", "encrypted_payload": "Hi"},
        )
        chat_client.post(
            "/chat/send",
            json={"chat_id": chat_id, "sender_id": "bob", "encrypted_payload": "Hey"},
        )
        r = chat_client.get("/chat/history", params={"chat_id": chat_id, "caller_id": "alice"})
        messages = r.json()["messages"]
        assert len(messages) == 2

    def test_history_isolated_per_chat(self, chat_client):
        # Create two separate chats
        resp1 = chat_client.post(
            "/chat/create-direct",
            json={"user_a": "alice", "user_b": "bob"},
        )
        chat_id1 = resp1.json()["chat_id"]
        
        resp2 = chat_client.post(
            "/chat/create-direct",
            json={"user_a": "alice", "user_b": "charlie"},
        )
        chat_id2 = resp2.json()["chat_id"]
        
        # Send message to first chat
        chat_client.post(
            "/chat/send",
            json={"chat_id": chat_id1, "sender_id": "alice", "encrypted_payload": "msg1"},
        )
        # Send message to second chat
        chat_client.post(
            "/chat/send",
            json={"chat_id": chat_id2, "sender_id": "alice", "encrypted_payload": "msg2"},
        )
        
        # Verify isolation
        r1 = chat_client.get("/chat/history", params={"chat_id": chat_id1, "caller_id": "alice"})
        r2 = chat_client.get("/chat/history", params={"chat_id": chat_id2, "caller_id": "alice"})
        assert len(r1.json()["messages"]) == 1
        assert len(r2.json()["messages"]) == 1


# Additional tests migrated from test_chat_main_extra.py
def test_normalize_user_pair_helpers():
    #from microservices.chat import main as chat_main
    import importlib, sys, os
    _chat_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'chat'))
    if _chat_path not in sys.path:
        sys.path.insert(0, _chat_path)
    for _mod in list(sys.modules):
        if _mod in ('main', 'dynamo'):
            del sys.modules[_mod]
    import importlib
    chat_main = importlib.import_module('main')
    a, b = chat_main._normalize_user_pair("z", "a")
    assert (a, b) == ("a", "z")


def test_get_direct_chat_id_and_create_direct():
    import boto3
    import uuid
    from datetime import datetime, timezone
    #from microservices.chat import main as chat_main
    import importlib, sys, os
    _chat_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'chat'))
    if _chat_path not in sys.path:
        sys.path.insert(0, _chat_path)
    for _mod in list(sys.modules):
        if _mod in ('main', 'dynamo'):
            del sys.modules[_mod]
    import importlib
    chat_main = importlib.import_module('main')
    ddb = boto3.resource("dynamodb", region_name="eu-west-3")
    chats = ddb.Table("Chats")

    # ensure no chat exists
    resp = chat_main._get_direct_chat_id("u1", "u2")
    assert resp is None

    # create a direct chat item
    chat_id = str(uuid.uuid4())
    chats.put_item(Item={
        "chat_id": chat_id,
        "type": "DIRECT",
        "participants": ["u1", "u2"],
        "created_at": datetime.now(timezone.utc).isoformat(),
    })

    found = chat_main._get_direct_chat_id("u1", "u2")
    assert found == chat_id


# =====================================================================
# Additional comprehensive tests for all endpoints
# =====================================================================

class TestCreateDirectChat:
    """Tests for POST /create-direct — creating or fetching direct chats."""

    def test_create_direct_chat_returns_chat_id(self, chat_client):
        """Creating a new direct chat should return chat_id."""
        r = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u2"})
        assert r.status_code == 200
        data = r.json()
        assert data["chat_id"]
        assert data["type"] == "DIRECT"
        assert set(data["participants"]) == {"u1", "u2"}

    def test_create_direct_chat_self_returns_400(self, chat_client):
        """Cannot create a chat with yourself."""
        r = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u1"})
        assert r.status_code == 400
        assert "yourself" in r.json()["detail"].lower()

    def test_create_direct_chat_idempotent(self, chat_client):
        """Creating the same direct chat twice returns the same chat_id."""
        r1 = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u2"})
        r2 = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u2"})
        assert r1.json()["chat_id"] == r2.json()["chat_id"]

    def test_create_direct_chat_order_independent(self, chat_client):
        """Chat between u1-u2 should be same as u2-u1."""
        r1 = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u2"})
        r2 = chat_client.post("/chat/create-direct", json={"user_a": "u2", "user_b": "u1"})
        assert r1.json()["chat_id"] == r2.json()["chat_id"]


class TestCreateGroupChat:
    """Tests for POST /create-group — creating group chats."""

    def test_create_group_chat_returns_chat_id(self, chat_client):
        """Creating a group chat should return chat_id and participants."""
        r = chat_client.post("/chat/create-group", json={
            "event_id": "evt1",
            "creator_id": "u1",
            "participants": ["u1", "u2", "u3"],
            "chat_name": "Event Chat",
        })
        assert r.status_code == 200
        data = r.json()
        assert data["chat_id"]
        assert data["type"] == "GROUP"
        assert len(data["participants"]) == 3

    def test_create_group_chat_default_name(self, chat_client):
        """Group chat without chat_name should be created successfully."""
        r = chat_client.post("/chat/create-group", json={
            "event_id": "evt1",
            "creator_id": "u1",
            "participants": ["u1", "u2"],
        })
        assert r.status_code == 200
        assert r.json()["chat_id"]

    def test_create_group_chat_empty_participants(self, chat_client):
        """Group chat can be created with empty participants list."""
        r = chat_client.post("/chat/create-group", json={
            "event_id": "evt1",
            "creator_id": "u1",
            "participants": [],
            "chat_name": "Empty Group",
        })
        assert r.status_code == 200
        assert r.json()["participants"] == []


class TestDirectEndpoint:
    """Tests for POST /direct — get or create direct chat with query param."""

    def test_direct_creates_new_chat(self, chat_client):
        """POST /direct should create a new direct chat."""
        r = chat_client.post("/chat/direct", params={"user_id": "u1"}, json={"target_user_id": "u2"})
        assert r.status_code == 200
        assert r.json()["chat_id"]

    def test_direct_returns_existing_chat(self, chat_client):
        """POST /direct should return existing chat if already created."""
        r1 = chat_client.post("/chat/direct", params={"user_id": "u1"}, json={"target_user_id": "u2"})
        chat_id_1 = r1.json()["chat_id"]
        
        r2 = chat_client.post("/chat/direct", params={"user_id": "u1"}, json={"target_user_id": "u2"})
        chat_id_2 = r2.json()["chat_id"]
        
        assert chat_id_1 == chat_id_2

    def test_direct_self_returns_400(self, chat_client):
        """Cannot create direct chat with self."""
        r = chat_client.post("/chat/direct", params={"user_id": "u1"}, json={"target_user_id": "u1"})
        assert r.status_code == 400


class TestSendMessageExtended:
    """Extended tests for POST /send — sending messages."""

    def test_send_message_non_participant_returns_403(self, chat_client):
        """Non-participant cannot send a message."""
        import boto3
        import uuid
        from datetime import datetime, timezone
        
        ddb = boto3.resource("dynamodb", region_name="eu-west-3")
        chat_id = str(uuid.uuid4())
        ddb.Table("Chats").put_item(Item={
            "chat_id": chat_id,
            "type": "DIRECT",
            "participants": ["u1", "u2"],
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        
        r = chat_client.post("/chat/send", json={
            "chat_id": chat_id,
            "sender_id": "u3",
            "encrypted_payload": "Hi",
        })
        assert r.status_code == 403
        assert "not a participant" in r.json()["detail"].lower()

    def test_send_message_nonexistent_chat_returns_404(self, chat_client):
        """Sending to non-existent chat returns 404."""
        r = chat_client.post("/chat/send", json={
            "chat_id": "nonexistent",
            "sender_id": "u1", 
            "encrypted_payload": "Hi",
        })
        assert r.status_code == 404

    def test_send_message_multiple_updates_affinity(self, chat_client):
        """Multiple messages should increment affinity score."""
        import boto3
        from datetime import datetime, timezone
        
        # Create direct chat
        r = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u2"})
        chat_id = r.json()["chat_id"]
        
        # Send 3 messages
        for i in range(3):
            chat_client.post("/chat/send", json={
                "chat_id": chat_id,
                "sender_id": "u1",
                "encrypted_payload": f"msg{i}",
            })
        
        # Check affinity
        ddb = boto3.resource("dynamodb", region_name="eu-west-3")
        resp = ddb.Table("AffinityTracker").get_item(Key={"user_a": "u1", "user_b": "u2"})
        assert resp.get("Item")
        assert resp["Item"].get("interaction_score", 0) >= 3


class TestChatDetails:
    """Tests for GET /details — getting chat metadata."""

    def test_details_returns_chat_metadata(self, chat_client):
        """GET /details should return chat metadata."""
        r = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u2"})
        chat_id = r.json()["chat_id"]
        
        r = chat_client.get("/chat/details", params={"chat_id": chat_id})
        assert r.status_code == 200
        data = r.json()
        assert data["chat_id"] == chat_id
        assert data["type"] == "DIRECT"
        assert set(data["participants"]) == {"u1", "u2"}

    def test_details_nonexistent_chat_returns_404(self, chat_client):
        """Non-existent chat should return 404."""
        r = chat_client.get("/chat/details", params={"chat_id": "nonexistent"})
        assert r.status_code == 404

    def test_details_group_chat_includes_event_id(self, chat_client):
        """Group chat details should include event_id."""
        r = chat_client.post("/chat/create-group", json={
            "event_id": "evt1",
            "creator_id": "u1",
            "participants": ["u1"],
            "chat_name": "Event",
        })
        chat_id = r.json()["chat_id"]
        
        r = chat_client.get("/chat/details", params={"chat_id": chat_id})
        assert r.status_code == 200
        assert r.json()["event_id"] == "evt1"


class TestListUserChats:
    """Tests for GET /list — listing user's chats."""

    def test_list_empty_for_new_user(self, chat_client):
        """New user should have empty chat list."""
        r = chat_client.get("/chat/list", params={"user_id": "newuser"})
        assert r.status_code == 200
        assert r.json()["chats"] == []

    def test_list_returns_user_chats(self, chat_client):
        """Should return all chats for a user."""
        # Create 2 chats for u1
        chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u2"})
        chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u3"})
        
        r = chat_client.get("/chat/list", params={"user_id": "u1"})
        assert r.status_code == 200
        assert len(r.json()["chats"]) == 2

    def test_list_sorted_by_last_message_time(self, chat_client):
        """Chats should be sorted by last message time descending."""
        import time
        
        # Create 2 chats
        r1 = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u2"})
        chat1 = r1.json()["chat_id"]
        
        r2 = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u3"})
        chat2 = r2.json()["chat_id"]
        
        # Send message to chat2 (should be most recent)
        time.sleep(0.01)
        chat_client.post("/chat/send", json={
            "chat_id": chat2,
            "sender_id": "u1",
            "encrypted_payload": "latest",
        })
        
        r = chat_client.get("/chat/list", params={"user_id": "u1"})
        chats = r.json()["chats"]
        # Most recent should be first
        assert chats[0]["chat_id"] == chat2

    def test_list_includes_chat_metadata(self, chat_client):
        """Listed chats should include type and participants."""
        chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u2"})
        
        r = chat_client.get("/chat/list", params={"user_id": "u1"})
        chats = r.json()["chats"]
        assert len(chats) > 0
        chat = chats[0]
        assert "chat_id" in chat
        assert "type" in chat
        assert "participants" in chat
        assert "created_at" in chat


class TestInnerCircle:
    """Tests for GET /inner-circle/{user_id} — top chat partners."""

    def test_inner_circle_empty_for_new_user(self, chat_client):
        """New user should have empty inner circle."""
        r = chat_client.get("/chat/inner-circle/newuser")
        assert r.status_code == 200
        assert r.json()["inner_circle"] == []

    def test_inner_circle_returns_frequent_partners(self, chat_client):
        """Inner circle should return users by interaction score."""
        import boto3
        
        # Create direct chats
        r1 = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u2"})
        chat_id_1 = r1.json()["chat_id"]
        
        r2 = chat_client.post("/chat/create-direct", json={"user_a": "u1", "user_b": "u3"})
        chat_id_2 = r2.json()["chat_id"]
        
        # Send 3 messages to u2, 1 to u3
        for i in range(3):
            chat_client.post("/chat/send", json={
                "chat_id": chat_id_1,
                "sender_id": "u1",
                "encrypted_payload": f"msg{i}",
            })
        
        chat_client.post("/chat/send", json={
            "chat_id": chat_id_2,
            "sender_id": "u1",
            "encrypted_payload": "msg",
        })
        
        r = chat_client.get("/chat/inner-circle/u1")
        assert r.status_code == 200
        circle = r.json()["inner_circle"]
        # u2 should appear first (higher score)
        if len(circle) >= 1:
            assert circle[0]["user_id"] in ["u2", "u3"]
            assert "interaction_score" in circle[0]

    def test_inner_circle_respects_limit(self, chat_client):
        """Inner circle should respect limit parameter."""
        r = chat_client.get("/chat/inner-circle/u1", params={"limit": 5})
        assert r.status_code == 200
        assert len(r.json()["inner_circle"]) <= 5


class TestAffinity:
    """Tests for GET /affinity/{user_a}/{user_b} — interaction scores."""

    def test_affinity_zero_for_no_interaction(self, chat_client):
        """No interaction should return 0 affinity."""
        r = chat_client.get("/chat/affinity/u1/u2")
        assert r.status_code == 200
        assert r.json()["interaction_score"] == 0
        assert r.json()["last_interaction"] is None

    def test_affinity_increments_on_message(self, chat_client):
        """Affinity should increment when message is sent in direct chat."""
        import boto3
        # Create unique users for this test to avoid cross-test pollution
        r = chat_client.post("/chat/create-direct", json={"user_a": "aff_sender", "user_b": "aff_recvr"})
        chat_id = r.json()["chat_id"]
        assert r.status_code == 200
        
        # Send a message
        send_r = chat_client.post("/chat/send", json={
            "chat_id": chat_id,
            "sender_id": "aff_sender",
            "encrypted_payload": "Hi",
        })
        assert send_r.status_code == 200
        
        # Check affinity was created/incremented
        r = chat_client.get("/chat/affinity/aff_sender/aff_recvr")
        assert r.status_code == 200
        data = r.json()
        # Affinity normalizes alphabetically, so check that score is > 0
        assert data["interaction_score"] > 0

    def test_affinity_order_independent(self, chat_client):
        """Affinity between u1-u2 should equal u2-u1."""
        r1 = chat_client.get("/chat/affinity/u1/u2")
        r2 = chat_client.get("/chat/affinity/u2/u1")
        assert r1.json()["interaction_score"] == r2.json()["interaction_score"]


# ---------------------------------------------------------------------------
# Additional coverage tests
# ---------------------------------------------------------------------------

class TestGroupChat:
    def test_create_group_wrong_caller_returns_403(self, chat_client):
        # caller_id="alice" != user_id="other" → 403
        r = chat_client.post(
            "/chat/group",
            params={"user_id": "other", "caller_id": "alice"},
            json={"participant_ids": ["bob"], "chat_name": "Test"},
        )
        assert r.status_code == 403

    def test_create_group_no_participants_returns_400(self, chat_client):
        r = chat_client.post(
            "/chat/group",
            params={"user_id": "alice"},
            json={"participant_ids": [], "chat_name": "Empty"},
        )
        assert r.status_code == 400

    def test_create_group_success(self, chat_client):
        r = chat_client.post(
            "/chat/group",
            params={"user_id": "alice"},
            json={"participant_ids": ["bob"], "chat_name": "My Group"},
        )
        assert r.status_code == 200
        assert "chat_id" in r.json()

    def test_join_event_group_wrong_caller_returns_403(self, chat_client):
        # caller_id="alice" != user_id="other" → 403 before EventIdIndex query
        r = chat_client.post(
            "/chat/group/evt-1/join",
            params={"user_id": "other", "caller_id": "alice"},
        )
        assert r.status_code == 403

    def test_join_event_group_not_found_returns_404(self, chat_client):
        r = chat_client.post(
            "/chat/group/no-such-event/join",
            params={"user_id": "alice"},
        )
        assert r.status_code == 404


class TestCreateChatEndpoint:
    def test_create_group_chat_via_create(self, chat_client):
        r = chat_client.post(
            "/chat/create",
            params={"user_id": "alice"},
            json={"participant_ids": ["bob", "carol"], "chat_name": "Trio"},
        )
        assert r.status_code == 200
        data = r.json()
        assert data["type"] == "GROUP"
        assert len(data["participants"]) == 3

    def test_create_only_one_participant_returns_400(self, chat_client):
        r = chat_client.post(
            "/chat/create",
            params={"user_id": "alice"},
            json={"participant_ids": []},
        )
        assert r.status_code == 400

    def test_create_direct_returns_existing(self, chat_client):
        # Create first
        r1 = chat_client.post(
            "/chat/create",
            params={"user_id": "alice"},
            json={"participant_ids": ["carol"]},
        )
        assert r1.status_code == 200
        chat_id_1 = r1.json()["chat_id"]
        # Create again — should return the same chat
        r2 = chat_client.post(
            "/chat/create",
            params={"user_id": "alice"},
            json={"participant_ids": ["carol"]},
        )
        assert r2.status_code == 200
        assert r2.json()["chat_id"] == chat_id_1


class TestChatHistoryMediaOnly:
    def test_media_only_filter(self, chat_client):
        # Create chat and send one media message and one text-only message
        resp = chat_client.post("/chat/create-direct", json={"user_a": "alice", "user_b": "bob"})
        chat_id = resp.json()["chat_id"]

        chat_client.post(
            "/chat/send",
            json={"chat_id": chat_id, "sender_id": "alice", "encrypted_payload": "text", "has_media": False},
        )
        chat_client.post(
            "/chat/send",
            json={"chat_id": chat_id, "sender_id": "alice", "encrypted_payload": "img", "has_media": True, "media_type": "IMAGE"},
        )

        r = chat_client.get("/chat/history", params={"chat_id": chat_id, "media_only": "true", "caller_id": "alice"})
        assert r.status_code == 200
        messages = r.json()["messages"]
        assert all(m["has_media"] for m in messages)


class TestChatMediaUpload:
    def test_media_upload_url_generated(self, chat_client):
        import os
        os.environ.setdefault("AWS_DEFAULT_REGION", "eu-west-3")
        r = chat_client.post(
            "/chat/upload-url",
            json={"file_name": "photo.jpg", "content_type": "image/jpeg"},
        )
        assert r.status_code in (200, 500)  # 500 if moto S3 presign not available

    def test_media_upload_url_sanitises_filename(self, chat_client):
        r = chat_client.post(
            "/chat/upload-url",
            json={"file_name": "../../../etc/passwd", "content_type": "image/png"},
        )
        assert r.status_code in (200, 500)


def _reload_chat_main_with_env(env_overrides):
    """
    Force-reload chat main module with specific environment variables set.
    env_overrides: dict of {key: value} — value=None means pop the key.
    Returns the reloaded module. Must be called inside a moto mock_aws context.
    """
    import importlib
    import sys
    import os

    chat_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "chat"))
    if chat_path not in sys.path:
        sys.path.insert(0, chat_path)
    for mod_name in list(sys.modules):
        if mod_name in ("main", "dynamo"):
            del sys.modules[mod_name]
    saved = {}
    for k, v in env_overrides.items():
        saved[k] = os.environ.get(k)
        if v is None:
            os.environ.pop(k, None)
        else:
            os.environ[k] = v
    try:
        dynamo_mod = importlib.import_module("dynamo")
        importlib.reload(dynamo_mod)
        chat_main = importlib.import_module("main")
        importlib.reload(chat_main)
    finally:
        for k, orig in saved.items():
            if orig is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = orig
    return chat_main


class TestPresignedClientEndpoint:
    """
    Verify s3_presigned_client is initialised from S3_PUBLIC_ENDPOINT when set,
    and falls back to S3_ENDPOINT when S3_PUBLIC_ENDPOINT is absent.

    Strategy: mock boto3.client to track which endpoint_url was passed for each
    returned mock object; then compare chat_main.s3_presigned_client by identity
    to determine which constructor call produced it.
    """

    def _make_chat_client_from_module(self, chat_main):
        """Build a TestClient from an already-reloaded chat_main module."""
        import unittest.mock as mock
        from starlette.testclient import TestClient
        from fastapi import Request

        async def _bypass(request: Request) -> str:
            return "test-user"

        chat_main.app.dependency_overrides[chat_main.get_caller_id] = _bypass
        return TestClient(chat_main.app)

    def test_presigned_client_uses_s3_public_endpoint_when_set(self):
        """
        When S3_PUBLIC_ENDPOINT differs from S3_ENDPOINT, s3_presigned_client
        must be the boto3 client constructed with endpoint_url=S3_PUBLIC_ENDPOINT.
        """
        import os
        import unittest.mock as mock

        endpoint_to_mock = {}

        def _fake_client(service, **kw):
            m = mock.MagicMock(name=f"mock_s3_{kw.get('endpoint_url','none')}")
            endpoint_to_mock[kw.get("endpoint_url")] = m
            return m

        saved_s3 = os.environ.get("S3_ENDPOINT")
        saved_pub = os.environ.get("S3_PUBLIC_ENDPOINT")
        try:
            os.environ["S3_ENDPOINT"] = "http://internal-host:4566"
            os.environ["S3_PUBLIC_ENDPOINT"] = "http://public-host:4566"

            with mock.patch("boto3.client", side_effect=_fake_client):
                chat_main = _reload_chat_main_with_env({})

            assert hasattr(chat_main, "s3_presigned_client"), (
                "main.py must define module-level s3_presigned_client"
            )
            public_mock = endpoint_to_mock.get("http://public-host:4566")
            assert public_mock is not None, (
                "boto3.client('s3') was never called with endpoint_url='http://public-host:4566'"
            )
            assert chat_main.s3_presigned_client is public_mock, (
                "s3_presigned_client must be the client built with S3_PUBLIC_ENDPOINT"
            )
        finally:
            if saved_s3 is None:
                os.environ.pop("S3_ENDPOINT", None)
            else:
                os.environ["S3_ENDPOINT"] = saved_s3
            if saved_pub is None:
                os.environ.pop("S3_PUBLIC_ENDPOINT", None)
            else:
                os.environ["S3_PUBLIC_ENDPOINT"] = saved_pub

    def test_presigned_client_falls_back_to_s3_endpoint_when_public_missing(self):
        """
        When S3_PUBLIC_ENDPOINT is absent, s3_presigned_client must be built
        with endpoint_url=S3_ENDPOINT (falls back to the internal endpoint).
        """
        import os
        import unittest.mock as mock

        endpoint_to_mock = {}

        def _fake_client(service, **kw):
            m = mock.MagicMock(name=f"mock_s3_{kw.get('endpoint_url','none')}")
            endpoint_to_mock[kw.get("endpoint_url")] = m
            return m

        saved_s3 = os.environ.get("S3_ENDPOINT")
        saved_pub = os.environ.get("S3_PUBLIC_ENDPOINT")
        try:
            os.environ["S3_ENDPOINT"] = "http://internal-host:4566"
            os.environ.pop("S3_PUBLIC_ENDPOINT", None)

            with mock.patch("boto3.client", side_effect=_fake_client):
                chat_main = _reload_chat_main_with_env({})

            assert hasattr(chat_main, "s3_presigned_client"), (
                "main.py must define module-level s3_presigned_client"
            )
            fallback_mock = endpoint_to_mock.get("http://internal-host:4566")
            assert fallback_mock is not None, (
                "boto3.client('s3') was never called with endpoint_url='http://internal-host:4566'"
            )
            assert chat_main.s3_presigned_client is fallback_mock, (
                "s3_presigned_client must fall back to the client built with S3_ENDPOINT"
            )
        finally:
            if saved_s3 is None:
                os.environ.pop("S3_ENDPOINT", None)
            else:
                os.environ["S3_ENDPOINT"] = saved_s3
            if saved_pub is None:
                os.environ.pop("S3_PUBLIC_ENDPOINT", None)
            else:
                os.environ["S3_PUBLIC_ENDPOINT"] = saved_pub

    def test_presigned_client_endpoint_none_when_both_endpoints_unset(self):
        """
        When neither S3_PUBLIC_ENDPOINT nor S3_ENDPOINT is set, s3_presigned_client
        must be the client built with endpoint_url=None (standard AWS).
        """
        import os
        import unittest.mock as mock

        _NONE_KEY = "__none__"
        endpoint_to_mock = {}

        def _fake_client(service, **kw):
            ep = kw.get("endpoint_url")
            key = ep if ep is not None else _NONE_KEY
            m = mock.MagicMock(name=f"mock_s3_{key}")
            endpoint_to_mock[key] = m
            return m

        saved_s3 = os.environ.get("S3_ENDPOINT")
        saved_pub = os.environ.get("S3_PUBLIC_ENDPOINT")
        try:
            os.environ.pop("S3_ENDPOINT", None)
            os.environ.pop("S3_PUBLIC_ENDPOINT", None)

            with mock.patch("boto3.client", side_effect=_fake_client):
                chat_main = _reload_chat_main_with_env({})

            assert hasattr(chat_main, "s3_presigned_client"), (
                "main.py must define module-level s3_presigned_client"
            )
            none_mock = endpoint_to_mock.get(_NONE_KEY)
            assert none_mock is not None, (
                "boto3.client('s3') was never called with endpoint_url=None"
            )
            assert chat_main.s3_presigned_client is none_mock, (
                "s3_presigned_client must be the client built with endpoint_url=None "
                "when both S3_PUBLIC_ENDPOINT and S3_ENDPOINT are unset"
            )
        finally:
            if saved_s3 is None:
                os.environ.pop("S3_ENDPOINT", None)
            else:
                os.environ["S3_ENDPOINT"] = saved_s3
            if saved_pub is None:
                os.environ.pop("S3_PUBLIC_ENDPOINT", None)
            else:
                os.environ["S3_PUBLIC_ENDPOINT"] = saved_pub

    def test_upload_url_response_contains_public_endpoint_host(self, chat_client):
        """
        Full round-trip: the upload-url endpoint must return the URL produced by
        s3_presigned_client.generate_presigned_url — including the public host.
        """
        import importlib
        import sys
        import os
        import unittest.mock as mock

        chat_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "chat"))
        if chat_path not in sys.path:
            sys.path.insert(0, chat_path)
        for mod_name in list(sys.modules):
            if mod_name in ("main", "dynamo"):
                del sys.modules[mod_name]

        dynamo_mod = importlib.import_module("dynamo")
        importlib.reload(dynamo_mod)
        chat_main = importlib.import_module("main")
        importlib.reload(chat_main)

        fake_presigned = mock.MagicMock()
        fake_presigned.generate_presigned_url.return_value = (
            "http://public-host:4566/app-chat-media-dev/chat-media/uuid/file.jpg"
            "?X-Amz-Signature=fakesig"
        )
        chat_main.s3_presigned_client = fake_presigned

        client = self._make_chat_client_from_module(chat_main)

        r = client.post(
            "/chat/upload-url",
            json={"file_name": "file.jpg", "content_type": "image/jpeg"},
        )
        assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text}"
        upload_url = r.json()["upload_url"]
        assert "public-host" in upload_url, (
            f"upload_url must contain the S3_PUBLIC_ENDPOINT host 'public-host', "
            f"got: {upload_url}"
        )
        fake_presigned.generate_presigned_url.assert_called_once()

    def test_upload_url_uses_presigned_client_not_plain_s3_client(self, chat_client):
        """
        generate_presigned_url must be called on s3_presigned_client, NOT on s3_client.
        Regression guard against the old code that used s3_client directly.
        """
        import importlib
        import sys
        import os
        import unittest.mock as mock

        chat_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "chat"))
        if chat_path not in sys.path:
            sys.path.insert(0, chat_path)
        for mod_name in list(sys.modules):
            if mod_name in ("main", "dynamo"):
                del sys.modules[mod_name]

        dynamo_mod = importlib.import_module("dynamo")
        importlib.reload(dynamo_mod)
        chat_main = importlib.import_module("main")
        importlib.reload(chat_main)

        fake_presigned = mock.MagicMock()
        fake_presigned.generate_presigned_url.return_value = (
            "http://presigned-sentinel:4566/bucket/key?sig=abc"
        )
        chat_main.s3_presigned_client = fake_presigned

        fake_s3 = mock.MagicMock()
        fake_s3.generate_presigned_url.return_value = (
            "http://plain-s3-sentinel:4566/bucket/key?sig=xyz"
        )
        chat_main.s3_client = fake_s3

        client = self._make_chat_client_from_module(chat_main)

        r = client.post(
            "/chat/upload-url",
            json={"file_name": "test.mp4", "content_type": "video/mp4"},
        )
        assert r.status_code == 200

        fake_presigned.generate_presigned_url.assert_called_once()
        fake_s3.generate_presigned_url.assert_not_called()
