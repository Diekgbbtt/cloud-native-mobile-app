"""Tests for the Chat microservice."""


class TestHealth:
    def test_root(self, chat_client):
        r = chat_client.get("/")
        assert r.status_code == 200
        assert r.json()["service"] == "chat"

    def test_health(self, chat_client):
        assert chat_client.get("/health").json() == {"ok": True}


class TestSendMessage:
    def test_send(self, chat_client):
        r = chat_client.post(
            "/chat/send",
            json={"chat_id": "c1", "sender": "alice", "text": "Hello!"},
        )
        assert r.status_code == 200
        data = r.json()
        assert data["PK"] == "CHAT#c1"
        assert data["SK"] == "MSG#alice"
        assert data["text"] == "Hello!"

    def test_send_overwrites_same_sender(self, chat_client):
        chat_client.post(
            "/chat/send",
            json={"chat_id": "c1", "sender": "alice", "text": "First"},
        )
        chat_client.post(
            "/chat/send",
            json={"chat_id": "c1", "sender": "alice", "text": "Second"},
        )
        r = chat_client.get("/chat/history", params={"chat_id": "c1"})
        texts = [m["text"] for m in r.json()]
        assert "Second" in texts


class TestChatHistory:
    def test_history_empty(self, chat_client):
        r = chat_client.get("/chat/history", params={"chat_id": "empty"})
        assert r.status_code == 200
        assert r.json() == []

    def test_history_returns_messages(self, chat_client):
        chat_client.post(
            "/chat/send",
            json={"chat_id": "c1", "sender": "alice", "text": "Hi"},
        )
        chat_client.post(
            "/chat/send",
            json={"chat_id": "c1", "sender": "bob", "text": "Hey"},
        )
        r = chat_client.get("/chat/history", params={"chat_id": "c1"})
        assert len(r.json()) == 2

    def test_history_isolated_per_chat(self, chat_client):
        chat_client.post(
            "/chat/send",
            json={"chat_id": "c1", "sender": "alice", "text": "msg1"},
        )
        chat_client.post(
            "/chat/send",
            json={"chat_id": "c2", "sender": "bob", "text": "msg2"},
        )
        r1 = chat_client.get("/chat/history", params={"chat_id": "c1"})
        r2 = chat_client.get("/chat/history", params={"chat_id": "c2"})
        assert len(r1.json()) == 1
        assert len(r2.json()) == 1
