"""Tests for the Event microservice."""
import json
import boto3
import pytest


class TestHealth:
    def test_root(self, event_client):
        r = event_client.get("/")
        assert r.status_code == 200
        assert r.json()["service"] == "event"

    def test_health(self, event_client):
        assert event_client.get("/health").json() == {"ok": True}


# ============================================================================
# Shared Fixture for Valid Ping Payload
# ============================================================================

<<<<<<< HEAD
@pytest.fixture
def valid_ping_payload():
    """Base valid payload for POST /event/ping matching PingCreateRequest schema."""
    return {
=======
    def test_create_persists_creator_id_in_dynamodb(self, event_client):
        """creator_id must be stored in the DynamoDB item, not just returned."""
        event_client.post(
            "/event/create",
            json={
                "event_id": "e-db-check",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
                "creator_user_id": "user-db-456",
            },
        )
        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        table = dynamodb.Table("Events")
        item = table.get_item(Key={"PK": "EVENT#e-db-check", "SK": "METADATA"})["Item"]
        assert item["creator_id"] == "user-db-456"

    def test_create_missing_creator_user_id_returns_422(self, event_client):
        """creator_user_id is a required field; omitting it must yield HTTP 422."""
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e-no-creator",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
            },
        )
        assert r.status_code == 422

    def test_create_publishes_to_sqs(self, event_client):
        """After a successful create, the SQS queue must contain a message with event_id and creator_user_id."""
        import os
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e-sqs-1",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
                "creator_user_id": "user-sqs-789",
            },
        )
        assert r.status_code == 200

        sqs = boto3.client("sqs", region_name="eu-west-3")
        queue_url = os.environ["EVENTS_NOTIFICATION_QUEUE_URL"]
        resp = sqs.receive_message(QueueUrl=queue_url, MaxNumberOfMessages=1, WaitTimeSeconds=0)
        messages = resp.get("Messages", [])
        assert len(messages) == 1
        body = json.loads(messages[0]["Body"])
        assert body["event_id"] == "e-sqs-1"
        assert body["creator_user_id"] == "user-sqs-789"

    def test_create_sqs_failure_does_not_break_event_creation(self, event_client, monkeypatch):
        """SQS publish errors must be swallowed; create_event must still return 200."""
        import dynamo as dynamo_mod

        def _raise(*args, **kwargs):
            raise RuntimeError("SQS unavailable")

        monkeypatch.setattr(dynamo_mod.sqs_client, "send_message", _raise)

        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e-sqs-fail",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
                "creator_user_id": "user-fail-111",
            },
        )
        assert r.status_code == 200
        assert r.json()["creator_id"] == "user-fail-111"

    def test_create_with_cover_image(self, event_client):
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e2",
                "scope": "private",
                "start_time": "2025-07-01T10:00:00Z",
                "creator_user_id": "user-a",
                "cover_image_url": "https://cdn.example.com/cover.jpg",
            },
        )
        assert r.status_code == 200
        assert r.json()["cover_image_url"] == "https://cdn.example.com/cover.jpg"

    def test_create_normalizes_s3_cover(self, event_client):
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e3",
                "scope": "public",
                "start_time": "2025-08-01T10:00:00Z",
                "creator_user_id": "user-b",
                "cover_image_url": "s3://event-media/e3/cover.jpg",
            },
        )
        assert r.status_code == 200
        url = r.json()["cover_image_url"]
        assert "localhost:4566" in url
        assert "s3://" not in url

    def test_create_no_cover_image(self, event_client):
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e4",
                "scope": "public",
                "start_time": "2025-09-01T10:00:00Z",
                "creator_user_id": "user-c",
            },
        )
        assert r.status_code == 200
        assert r.json()["cover_image_url"] is None

    def test_create_global_sets_global_bubble_visibility(self, event_client):
        import boto3

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        dynamodb.Table("Users").put_item(Item={
            "PK": "USER#business-1",
            "SK": "PROFILE",
            "account_type": "BUSINESS",
            "username": "business-one",
        })

        r = event_client.post(
            "/event/global",
            json={
                "user_id": "business-1",
                "title": "Global Launch",
                "description": "Visible in the global bubble",
                "place": {
                    "name": "Central Plaza",
                    "formatted_address": "Central Plaza, Zurich",
                    "city": "Zurich",
                    "country": "Switzerland",
                    "source": "geoapify",
                },
                "location_lat": 47.3769,
                "location_lon": 8.5417,
                "start_time": "2099-01-01T12:00:00Z",
                "event_type": "LONG_PLAN",
                "participant_limit": 10,
                "visibility": "GLOBAL_BUBBLE",
            },
        )

        assert r.status_code == 200
        data = r.json()
        assert data["visibility"] == "GLOBAL_BUBBLE"


    def test_create_with_title_stores_title(self, event_client):
        """POST with title field must return it in response and persist it in DynamoDB."""
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e-title-1",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
                "creator_user_id": "user-t1",
                "title": "Summer Party",
            },
        )
        assert r.status_code == 200
        data = r.json()
        assert data["title"] == "Summer Party"

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "EVENT#e-title-1", "SK": "METADATA"}
        )["Item"]
        assert item["title"] == "Summer Party"

    def test_create_with_description_stores_description(self, event_client):
        """POST with description field must return it in response and persist it in DynamoDB."""
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e-desc-1",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
                "creator_user_id": "user-d1",
                "description": "A great event",
            },
        )
        assert r.status_code == 200
        data = r.json()
        assert data["description"] == "A great event"

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "EVENT#e-desc-1", "SK": "METADATA"}
        )["Item"]
        assert item["description"] == "A great event"

    def test_create_with_event_type_stores_event_type(self, event_client):
        """POST with event_type field must return it in response and persist it in DynamoDB."""
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e-type-1",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
                "creator_user_id": "user-et1",
                "event_type": "concert",
            },
        )
        assert r.status_code == 200
        data = r.json()
        assert data["event_type"] == "concert"

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "EVENT#e-type-1", "SK": "METADATA"}
        )["Item"]
        assert item["event_type"] == "concert"

    def test_create_all_metadata_fields(self, event_client):
        """POST with all three optional metadata fields must persist and return all three."""
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e-all-meta",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
                "creator_user_id": "user-all",
                "title": "Grand Gala",
                "description": "An unforgettable evening",
                "event_type": "gala",
            },
        )
        assert r.status_code == 200
        data = r.json()
        assert data["title"] == "Grand Gala"
        assert data["description"] == "An unforgettable evening"
        assert data["event_type"] == "gala"

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "EVENT#e-all-meta", "SK": "METADATA"}
        )["Item"]
        assert item["title"] == "Grand Gala"
        assert item["description"] == "An unforgettable evening"
        assert item["event_type"] == "gala"

    def test_create_without_metadata_fields_no_null_keys(self, event_client):
        """POST without optional metadata fields must NOT include title/description/event_type as keys."""
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e-no-meta",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
                "creator_user_id": "user-nm",
            },
        )
        assert r.status_code == 200
        data = r.json()
        assert "title" not in data
        assert "description" not in data
        assert "event_type" not in data

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "EVENT#e-no-meta", "SK": "METADATA"}
        )["Item"]
        assert "title" not in item
        assert "description" not in item
        assert "event_type" not in item


class TestEventDetails:
    def test_details(self, event_client):
        event_client.post(
            "/event/create",
            json={
                "event_id": "e1",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
                "creator_user_id": "user-d",
            },
        )
        r = event_client.get("/event/details", params={"event_id": "e1"})
        assert r.status_code == 200
        assert r.json()["event_scope"] == "public"

    def test_details_not_found(self, event_client):
        r = event_client.get("/event/details", params={"event_id": "nope"})
        assert r.status_code == 200
        assert r.json() is None

    def test_details_normalizes_s3_url(self, event_client):
        event_client.post(
            "/event/create",
            json={
                "event_id": "e5",
                "scope": "public",
                "start_time": "2025-10-01T10:00:00Z",
                "creator_user_id": "user-e",
                "cover_image_url": "s3://event-media/e5/img.jpg",
            },
        )
        r = event_client.get("/event/details", params={"event_id": "e5"})
        assert "s3://" not in r.json()["cover_image_url"]


class TestPingCreate:
    """Tests for POST /event/ping — the active event creation endpoint."""

    _VALID_PAYLOAD = {
>>>>>>> origin/dev
        "user_id": "user-ping-1",
        "title": "Spontaneous BBQ",
        "description": "Come join us",
        "place": {
            "name": "Central Park",
            "formatted_address": "Central Park, NYC",
            "city": "New York",
            "country": "USA",
            "source": "geoapify",
        },
        "location_lat": 40.7829,
        "location_lon": -73.9654,
        "start_time": "2026-04-26T18:00:00Z",
        "event_type": "SPONTANEOUS",
    }


# ============================================================================
# Tests for POST /event/ping
# ============================================================================

class TestPingCreate:
    """Tests for POST /event/ping — the active event creation endpoint."""

    def test_ping_create_returns_200_and_event_id(self, event_client, valid_ping_payload):
        """Happy path: valid payload returns 200 with a non-empty event_id UUID."""
        r = event_client.post("/event/ping", json=valid_ping_payload)
        assert r.status_code == 200
        data = r.json()
        assert data["event_id"]
        assert data["PK"] == f"EVENT#{data['event_id']}"
        assert data["SK"] == "METADATA"

    def test_ping_create_stores_created_by_as_user_id(self, event_client, valid_ping_payload):
        """The DynamoDB item must store created_by == req.user_id."""
        r = event_client.post("/event/ping", json=valid_ping_payload)
        assert r.status_code == 200
        event_id = r.json()["event_id"]

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
        )["Item"]
        assert item["created_by"] == "user-ping-1"

    def test_ping_publishes_sqs_message_with_correct_event_id(self, event_client, valid_ping_payload):
        """SQS message body must contain the event_id generated by the route."""
        import os

        r = event_client.post("/event/ping", json=valid_ping_payload)
        assert r.status_code == 200
        returned_event_id = r.json()["event_id"]

        sqs = boto3.client("sqs", region_name="eu-west-3")
        queue_url = os.environ["EVENTS_NOTIFICATION_QUEUE_URL"]
        resp = sqs.receive_message(QueueUrl=queue_url, MaxNumberOfMessages=1, WaitTimeSeconds=0)
        messages = resp.get("Messages", [])
        assert len(messages) == 1, "Expected exactly one SQS message"
        body = json.loads(messages[0]["Body"])
        assert body["event_id"] == returned_event_id

    def test_ping_publishes_sqs_message_with_creator_user_id(self, event_client, valid_ping_payload):
        """SQS message body must contain creator_user_id == req.user_id."""
        import os

        payload = {**valid_ping_payload, "user_id": "creator-abc"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 200

        sqs = boto3.client("sqs", region_name="eu-west-3")
        queue_url = os.environ["EVENTS_NOTIFICATION_QUEUE_URL"]
        resp = sqs.receive_message(QueueUrl=queue_url, MaxNumberOfMessages=1, WaitTimeSeconds=0)
        messages = resp.get("Messages", [])
        assert len(messages) == 1
        body = json.loads(messages[0]["Body"])
        assert body["creator_user_id"] == "creator-abc"

    def test_ping_sqs_failure_does_not_break_event_creation(self, event_client, valid_ping_payload, monkeypatch):
        """SQS publish errors must be swallowed; /event/ping must still return 200."""
        import dynamo as dynamo_mod

        def _raise(*args, **kwargs):
            raise RuntimeError("SQS unavailable")

        monkeypatch.setattr(dynamo_mod.sqs_client, "send_message", _raise)

        r = event_client.post("/event/ping", json=valid_ping_payload)
        assert r.status_code == 200
        assert r.json()["event_id"]

    def test_ping_missing_user_id_returns_422(self, event_client, valid_ping_payload):
        """user_id is required; omitting it must yield HTTP 422."""
        payload = {k: v for k, v in valid_ping_payload.items() if k != "user_id"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 422

    def test_ping_missing_title_returns_422(self, event_client, valid_ping_payload):
        """title is required; omitting it must yield HTTP 422."""
        payload = {k: v for k, v in valid_ping_payload.items() if k != "title"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 422

    def test_ping_missing_place_returns_422(self, event_client, valid_ping_payload):
        """place is required; omitting it must yield HTTP 422."""
        payload = {k: v for k, v in valid_ping_payload.items() if k != "place"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 422

    def test_ping_missing_location_lat_returns_422(self, event_client, valid_ping_payload):
        """location_lat is required; omitting it must yield HTTP 422."""
        payload = {k: v for k, v in valid_ping_payload.items() if k != "location_lat"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 422

    def test_ping_missing_location_lon_returns_422(self, event_client, valid_ping_payload):
        """location_lon is required; omitting it must yield HTTP 422."""
        payload = {k: v for k, v in valid_ping_payload.items() if k != "location_lon"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 422

    def test_ping_missing_start_time_returns_422(self, event_client, valid_ping_payload):
        """start_time is required; omitting it must yield HTTP 422."""
        payload = {k: v for k, v in valid_ping_payload.items() if k != "start_time"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 422

    def test_ping_missing_event_type_returns_422(self, event_client, valid_ping_payload):
        """event_type is required; omitting it must yield HTTP 422."""
        payload = {k: v for k, v in valid_ping_payload.items() if k != "event_type"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 422

    def test_ping_title_exceeds_50_chars_returns_400(self, event_client, valid_ping_payload):
        """Title > 50 characters must be rejected with 400."""
        r = event_client.post("/event/ping", json={**valid_ping_payload, "title": "X" * 51})
        assert r.status_code == 400

    def test_ping_description_exceeds_50_words_returns_400(self, event_client, valid_ping_payload):
        """Description > 50 words must be rejected with 400."""
        long_desc = " ".join(["word"] * 51)
        r = event_client.post("/event/ping", json={**valid_ping_payload, "description": long_desc})
        assert r.status_code == 400

    def test_ping_description_optional(self, event_client, valid_ping_payload):
        """Description is optional; omitting it should succeed."""
        payload = {k: v for k, v in valid_ping_payload.items() if k != "description"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 200

    def test_ping_persists_title_and_description(self, event_client, valid_ping_payload):
        """Title and description must be persisted in DynamoDB."""
        r = event_client.post("/event/ping", json=valid_ping_payload)
        assert r.status_code == 200
        event_id = r.json()["event_id"]

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
        )["Item"]
        assert item["title"] == "Spontaneous BBQ"
        assert item["description"] == "Come join us"

    def test_ping_persists_geohash5_and_place(self, event_client, valid_ping_payload):
        """Geohash5 and place object must be persisted in DynamoDB."""
        r = event_client.post("/event/ping", json=valid_ping_payload)
        assert r.status_code == 200
        eid = r.json()["event_id"]
        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").get_item(
            Key={"PK": f"EVENT#{eid}", "SK": "METADATA"}
        )["Item"]
        assert item["geohash5"]  # non-empty
        assert item["place"]["city"] == "New York"
        assert item["place"]["source"] == "geoapify"

    def test_ping_persists_event_type_and_coordinates(self, event_client, valid_ping_payload):
        """Event type and coordinates must be persisted in DynamoDB."""
        r = event_client.post("/event/ping", json=valid_ping_payload)
        assert r.status_code == 200
        event_id = r.json()["event_id"]

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
        )["Item"]
        assert item["event_type"] == "SPONTANEOUS"
        assert float(item["location_lat"]) == 40.7829
        assert float(item["location_lon"]) == -73.9654

    def test_ping_sqs_payload_includes_event_type_and_coords(self, event_client, valid_ping_payload):
        """SQS message must include event_type and coordinates."""
        import os

        r = event_client.post("/event/ping", json=valid_ping_payload)
        assert r.status_code == 200
        sqs = boto3.client("sqs", region_name="eu-west-3")
        resp = sqs.receive_message(QueueUrl=os.environ["EVENTS_NOTIFICATION_QUEUE_URL"], MaxNumberOfMessages=1, WaitTimeSeconds=0)
        body = json.loads(resp["Messages"][0]["Body"])
        assert body["event_type"] == "SPONTANEOUS"
        assert float(body["location_lat"]) == 40.7829
        assert float(body["location_lon"]) == -73.9654

    def test_ping_sqs_message_body_is_valid_json(self, event_client, valid_ping_payload):
        """SQS MessageBody must be deserializable JSON containing required keys."""
        import os

        r = event_client.post("/event/ping", json=valid_ping_payload)
        assert r.status_code == 200

        sqs = boto3.client("sqs", region_name="eu-west-3")
        queue_url = os.environ["EVENTS_NOTIFICATION_QUEUE_URL"]
        resp = sqs.receive_message(QueueUrl=queue_url, MaxNumberOfMessages=1, WaitTimeSeconds=0)
        messages = resp.get("Messages", [])
        assert messages, "Queue must contain at least one message"
        body = json.loads(messages[0]["Body"])
        assert "event_id" in body
        assert "creator_user_id" in body

    def test_ping_with_participant_limit(self, event_client, valid_ping_payload):
        """participant_limit is optional and should be stored."""
        payload = {**valid_ping_payload, "participant_limit": 50}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 200
        event_id = r.json()["event_id"]

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
        )["Item"]
        assert item.get("participant_limit") == 50

    def test_ping_with_invited_friends(self, event_client, valid_ping_payload):
        """invited_friend_ids is optional and should be stored."""
        payload = {**valid_ping_payload, "invited_friend_ids": ["friend1", "friend2"]}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 200
        event_id = r.json()["event_id"]

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
        )["Item"]
        assert item.get("invited_friend_ids") == ["friend1", "friend2"]

    def test_ping_visibility_defaults_to_friend_circle(self, event_client, valid_ping_payload):
        """visibility should default to FRIEND_CIRCLE when not provided."""
        r = event_client.post("/event/ping", json=valid_ping_payload)
        assert r.status_code == 200
        event_id = r.json()["event_id"]

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
        )["Item"]
        assert item.get("visibility") == "FRIEND_CIRCLE"


# Additional tests migrated from test_event_main_extra.py
def test_normalize_media_url_variants():
    #from microservices.event import main as event_main
    import importlib, sys, os
    _event_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'event'))
    if _event_path not in sys.path:
        sys.path.insert(0, _event_path)
    for _mod in list(sys.modules):
        if _mod in ('main', 'dynamo'):
            del sys.modules[_mod]
    event_main = importlib.import_module('main')

    assert event_main._normalize_media_url(None) is None
    assert event_main._normalize_media_url("") == ""
    assert event_main._normalize_media_url("http://x") == "http://x"
    s3 = "s3://bucket/key/path.png"
    out = event_main._normalize_media_url(s3)
    assert "/bucket/" in out


def test_is_event_visible_spontaneous_and_long_plan():
    #from microservices.event import main as event_main
    import importlib, sys, os
    _event_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'event'))
    if _event_path not in sys.path:
        sys.path.insert(0, _event_path)
    for _mod in list(sys.modules):
        if _mod in ('main', 'dynamo'):
            del sys.modules[_mod]
    event_main = importlib.import_module('main')
    from datetime import datetime, timezone, timedelta

    now = datetime.now(timezone.utc)
    window = event_main._get_window_start()

    # SPONTANEOUS created now should be visible
    item = {"event_type": "SPONTANEOUS", "created_at": now.isoformat()}
    assert event_main._is_event_visible(item, now, window)

    # LONG_PLAN with future start_time visible
    future = (now + timedelta(days=1)).isoformat()
    item2 = {"event_type": "LONG_PLAN", "start_time": future}
    assert event_main._is_event_visible(item2, now, window)

    # LONG_PLAN with past start_time not visible
    past = (now - timedelta(days=1)).isoformat()
    item3 = {"event_type": "LONG_PLAN", "start_time": past}
    assert not event_main._is_event_visible(item3, now, window)


def test_provision_event_group_chat_success_and_failure(monkeypatch):
    #from microservices.event import main as event_main
    import importlib, sys, os
    _event_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'event'))
    if _event_path not in sys.path:
        sys.path.insert(0, _event_path)
    for _mod in list(sys.modules):
        if _mod in ('main', 'dynamo'):
            del sys.modules[_mod]
    event_main = importlib.import_module('main')
    class FakeResp:
        def raise_for_status(self):
            return None
        def json(self):
            return {"chat_id": "cid-123"}

    class FakeClient:
        def __enter__(self):
            return self
        def __exit__(self, exc_type, exc, tb):
            return False
        def post(self, url, json=None, timeout=None):
            return FakeResp()

    monkeypatch.setattr(event_main, "httpx", type("m", (), {"Client": lambda *a, **k: FakeClient()}))
    res = event_main._provision_event_group_chat("e1", "u1", "Title")
    assert res and res.get("chat_id") == "cid-123"

    # Failure path: make post raise
    class BadClient(FakeClient):
        def post(self, url, json=None, timeout=None):
            raise RuntimeError("boom")

    monkeypatch.setattr(event_main, "httpx", type("m2", (), {"Client": lambda *a, **k: BadClient()}))
    res2 = event_main._provision_event_group_chat("e2", "u2", "T")
    assert res2 is None


def test_create_ping_validation_and_storage(monkeypatch):
    #from microservices.event import main as event_main
    import importlib, sys, os
    _event_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'event'))
    if _event_path not in sys.path:
        sys.path.insert(0, _event_path)
    for _mod in list(sys.modules):
        if _mod in ('main', 'dynamo'):
            del sys.modules[_mod]
    event_main = importlib.import_module('main')
    import boto3
    from datetime import datetime, timezone, timedelta
    import pytest

    ddb = boto3.resource("dynamodb", region_name="eu-west-3")
    events = ddb.Table("Events")

    # Too long title
    payload = event_main.PingCreateRequest(
        user_id="u1",
        title="X" * 51,
        description="ok",
        place=event_main.EventPlace(name="n", formatted_address="a", source="manual"),
        location_lat=1.0,
        location_lon=2.0,
        start_time=(datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
        event_type="SPONTANEOUS",
    )
    with pytest.raises(event_main.HTTPException):
        event_main.create_ping(payload)

    # Valid creation
    payload2 = event_main.PingCreateRequest(
        user_id="u2",
        title="Ok",
        description="Come",
        place=event_main.EventPlace(name="p", formatted_address="a", source="manual"),
        location_lat=10.0,
        location_lon=20.0,
        start_time=(datetime.now(timezone.utc) + timedelta(hours=2)).isoformat(),
        event_type="SPONTANEOUS",
    )

    # monkeypatch provisioning to avoid HTTP
    monkeypatch.setattr(event_main, "_provision_event_group_chat", lambda *a, **k: {"chat_id": "c1"})
    out = event_main.create_ping(payload2)
    assert out["event_id"]
    stored = events.get_item(Key={"PK": f"EVENT#{out['event_id']}", "SK": "METADATA"}).get("Item")
    assert stored and stored.get("title") == "Ok"

    # Exceed daily limit
    ws = event_main._get_window_start()
    # Pre-seed DEFAULT_MAX_EVENTS_PER_DAY events for user
    for i in range(event_main.DEFAULT_MAX_EVENTS_PER_DAY):
        events.put_item(Item={"PK": f"EVENT#seed{i}", "SK": "METADATA", "created_by": "u3", "created_at": ws.isoformat()})

    payload3 = payload2.model_copy()
    payload3.user_id = "u3"
    with pytest.raises(event_main.HTTPException):
        event_main.create_ping(payload3)


# ============================================================================
# Tests for GET /event/details
# ============================================================================

class TestEventDetails:
    """Tests for retrieving event details by event_id."""

    def test_details_not_found(self, event_client):
        """Non-existent event should return 200 with None."""
        r = event_client.get("/event/details", params={"event_id": "nope"})
        assert r.status_code == 200
        assert r.json() is None
# ============================================================================
# Tests for GET /event/friends-events
# ============================================================================

class TestFriendsEventsCloseOnly:
    """friends-events visibility rules for accepted friends and creator-owned close circle."""

    _FUTURE = "2099-01-01T12:00:00+00:00"
    _PAST   = "2000-01-01T12:00:00+00:00"

    @staticmethod
    def _seed_friendship(user_id, friend_id, close: bool):
        boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph").put_item(Item={
            "PK": f"USER#{user_id}", "SK": f"FRIEND#{friend_id}",
            "status": "FRIENDS",
            **({"close": True} if close else {}),
        })

    @staticmethod
    def _seed_event(event_id, creator, start_time, visibility="FRIEND_CIRCLE"):
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": f"EVENT#{event_id}", "SK": "METADATA",
            "event_id": event_id,
            "title": "Test Event",
            "start_time": start_time,
            "event_type": "LONG_PLAN",
            "created_by": creator,
            "created_at": "2026-01-01T00:00:00+00:00",
            "visibility": visibility,
        })

    def test_friend_circle_event_returned_for_friend(self, event_client):
        self._seed_friendship("me", "f1", close=False)
        self._seed_event("ev1", "f1", self._FUTURE)
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert any(e["event_id"] == "ev1" for e in r.json()["items"])

    def test_close_circle_event_hidden_without_creator_close(self, event_client):
        self._seed_friendship("me", "f2", close=False)
        self._seed_friendship("f2", "me", close=False)
        self._seed_event("ev2", "f2", self._FUTURE, visibility="CLOSE_CIRCLE")
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert not any(e["event_id"] == "ev2" for e in r.json()["items"])

    def test_close_circle_event_visible_when_creator_marks_viewer_close(self, event_client):
        self._seed_friendship("me", "f6", close=False)
        self._seed_friendship("f6", "me", close=True)
        self._seed_event("ev6", "f6", self._FUTURE, visibility="CLOSE_CIRCLE")
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert any(e["event_id"] == "ev6" for e in r.json()["items"])

    def test_past_event_excluded(self, event_client):
        self._seed_friendship("me", "f3", close=True)
        self._seed_event("ev3", "f3", self._PAST)
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert not any(e["event_id"] == "ev3" for e in r.json()["items"])

    def test_empty_list_when_no_friends(self, event_client):
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert r.json() == {"count": 0, "items": []}

    def test_already_rsvped_event_excluded(self, event_client):
        self._seed_friendship("me", "f5", close=True)
        self._seed_event("ev5", "f5", self._FUTURE)
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": "USER#me#RSVP", "SK": "EVENT#ev5", "event_id": "ev5", "response": "ATTEND",
        })
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert not any(e["event_id"] == "ev5" for e in r.json()["items"])

    def test_friend_circle_event_visible_to_multiple_friends(self, event_client):
        loktung = "loktung"
        self._seed_event("ev-loktung", loktung, self._FUTURE, visibility="FRIEND_CIRCLE")

        for viewer_id in ("004", "005", "006", "007"):
            self._seed_friendship(viewer_id, loktung, close=False)

        for viewer_id in ("004", "005", "006", "007"):
            r = event_client.get("/event/friends-events", params={"user_id": viewer_id})
            assert r.status_code == 200
            assert any(e["event_id"] == "ev-loktung" for e in r.json()["items"]), viewer_id


# ============================================================================
# Tests for POST /event/media/upload-url
# ============================================================================

class TestEventMediaUpload:
    """Tests for generating presigned URLs for event media uploads."""

    def test_presigned_url(self, event_client):
        r = event_client.post(
            "/event/media/upload-url",
            json={"event_id": "e1", "file_name": "cover.jpg"},
        )
        assert r.status_code == 200
        data = r.json()
        assert data["bucket"] == "event-media"
        assert data["object_key"] == "e1/cover.jpg"
        assert "upload_url" in data
        assert data["expires_in_seconds"] == 900

    def test_presigned_url_custom_content_type(self, event_client):
        r = event_client.post(
            "/event/media/upload-url",
            json={
                "event_id": "e1",
                "file_name": "cover.png",
                "content_type": "image/png",
            },
        )
        assert r.status_code == 200
        data = r.json()
        assert data["object_key"] == "e1/cover.png"


# ============================================================================
# Tests for POST /event/global (Global Bubble)
# ============================================================================

class TestGlobalEventCreate:
    """Tests for POST /event/global — global event creation with auth check."""

    @pytest.fixture
    def global_event_payload(self, valid_ping_payload):
        payload = {**valid_ping_payload}
        payload["user_id"] = "business-user"
        payload["event_type"] = "SPONTANEOUS"
        return payload

    @staticmethod
    def _seed_user_with_account_type(user_id: str, account_type: str):
        """Seed a user profile with a specific account_type."""
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Users").put_item(Item={
            "PK": f"USER#{user_id}",
            "SK": "PROFILE",
            "user_id": user_id,
            "account_type": account_type,
            "username": f"user_{user_id}",
        })

    def test_global_event_requires_business_or_influencer(self, event_client, global_event_payload):
        """NORMAL account must be rejected with 403."""
        self._seed_user_with_account_type("business-user", "NORMAL")
        r = event_client.post("/event/global", json=global_event_payload)
        assert r.status_code == 403
        assert "subscribed" in r.json()["detail"].lower()

    def test_global_event_business_account_succeeds(self, event_client, global_event_payload):
        """BUSINESS account should succeed and return 200 with event_id."""
        self._seed_user_with_account_type("business-user", "BUSINESS")
        r = event_client.post("/event/global", json=global_event_payload)
        assert r.status_code == 200
        assert r.json()["event_id"]
        assert r.json()["is_global"] is True

    def test_global_event_influencer_account_succeeds(self, event_client, global_event_payload):
        """INFLUENCER account should succeed and return 200."""
        self._seed_user_with_account_type("business-user", "INFLUENCER")
        r = event_client.post("/event/global", json=global_event_payload)
        assert r.status_code == 200
        assert r.json()["event_id"]

    def test_global_event_missing_profile_returns_404(self, event_client, global_event_payload):
        """Non-existent user profile should return 404."""
        r = event_client.post("/event/global", json=global_event_payload)
        assert r.status_code == 404
        assert "profile" in r.json()["detail"].lower()

    def test_global_event_title_exceeds_50_chars_returns_400(self, event_client, global_event_payload):
        """Title exceeding 50 chars must fail validation."""
        self._seed_user_with_account_type("business-user", "BUSINESS")
        global_event_payload["title"] = "x" * 51
        r = event_client.post("/event/global", json=global_event_payload)
        assert r.status_code == 400

    def test_global_event_description_exceeds_50_words_returns_400(self, event_client, global_event_payload):
        """Description exceeding 50 words must fail validation."""
        self._seed_user_with_account_type("business-user", "BUSINESS")
        global_event_payload["description"] = " ".join(["word"] * 51)
        r = event_client.post("/event/global", json=global_event_payload)
        assert r.status_code == 400

    def test_global_event_respects_daily_limit(self, event_client, global_event_payload):
        """After 10 events, should return 429."""
        self._seed_user_with_account_type("business-user", "BUSINESS")
        for i in range(10):
            r = event_client.post("/event/global", json=global_event_payload)
            assert r.status_code == 200
        
        r = event_client.post("/event/global", json=global_event_payload)
        assert r.status_code == 429
        assert "Daily event limit" in r.json()["detail"]

    def test_global_event_publishes_sqs_with_is_global_flag(self, event_client, global_event_payload):
        """SQS message must include is_global: True."""
        import os
        self._seed_user_with_account_type("business-user", "BUSINESS")
        r = event_client.post("/event/global", json=global_event_payload)
        assert r.status_code == 200

        sqs = boto3.client("sqs", region_name="eu-west-3")
        queue_url = os.environ["EVENTS_NOTIFICATION_QUEUE_URL"]
        resp = sqs.receive_message(QueueUrl=queue_url, MaxNumberOfMessages=1)
        messages = resp.get("Messages", [])
        assert len(messages) == 1
        body = json.loads(messages[0]["Body"])
        assert body["is_global"] is True


# ============================================================================
# Tests for POST /event/rsvp
# ============================================================================

class TestRSVPFlow:
    """Tests for POST /event/rsvp — RSVP logic and participant tracking."""

    @staticmethod
    def _seed_event(event_id: str, creator_id: str, participant_limit: int | None = None):
        """Create a test event."""
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": f"EVENT#{event_id}",
            "SK": "METADATA",
            "event_id": event_id,
            "title": "Test Event",
            "start_time": "2099-01-01T12:00:00Z",
            "created_by": creator_id,
            "created_at": "2026-01-01T00:00:00Z",
            "event_type": "SPONTANEOUS",
            **({"participant_limit": participant_limit} if participant_limit else {}),
        })

    def test_rsvp_attend_stores_response(self, event_client):
        """ATTEND response must be stored in RSVP item."""
        self._seed_event("ev1", "creator")
        r = event_client.post("/event/rsvp", json={
            "user_id": "u1",
            "event_id": "ev1",
            "response": "ATTEND",
        })
        assert r.status_code == 200
        assert r.json()["response"] == "ATTEND"

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "USER#u1#RSVP", "SK": "EVENT#ev1"}
        )["Item"]
        assert item["response"] == "ATTEND"

    def test_rsvp_attend_creates_participant_record(self, event_client):
        """ATTEND response must create PARTICIPANT# record."""
        self._seed_event("ev2", "creator")
        r = event_client.post("/event/rsvp", json={
            "user_id": "u1",
            "event_id": "ev2",
            "response": "ATTEND",
        })
        assert r.status_code == 200

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "EVENT#ev2", "SK": "PARTICIPANT#u1"}
        )
        assert item.get("Item") is not None

    def test_rsvp_maybe_creates_participant_record(self, event_client):
        """MAYBE response must also create PARTICIPANT# record."""
        self._seed_event("ev3", "creator")
        r = event_client.post("/event/rsvp", json={
            "user_id": "u1",
            "event_id": "ev3",
            "response": "MAYBE",
        })
        assert r.status_code == 200

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "EVENT#ev3", "SK": "PARTICIPANT#u1"}
        )
        assert item.get("Item") is not None

    def test_rsvp_decline_deletes_participant_record(self, event_client):
        """DECLINE response must delete PARTICIPANT# record."""
        self._seed_event("ev4", "creator")
        # First attend to create participant record
        event_client.post("/event/rsvp", json={
            "user_id": "u1",
            "event_id": "ev4",
            "response": "ATTEND",
        })
        # Then decline
        r = event_client.post("/event/rsvp", json={
            "user_id": "u1",
            "event_id": "ev4",
            "response": "DECLINE",
        })
        assert r.status_code == 200

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "EVENT#ev4", "SK": "PARTICIPANT#u1"}
        )
        assert item.get("Item") is None

    def test_rsvp_creator_cannot_rsvp_own_event(self, event_client):
        """Creator RSVPing their own event must return 400."""
        self._seed_event("ev5", "creator")
        r = event_client.post("/event/rsvp", json={
            "user_id": "creator",
            "event_id": "ev5",
            "response": "ATTEND",
        })
        assert r.status_code == 400
        assert "Creator cannot" in r.json()["detail"]

    def test_rsvp_nonexistent_event_returns_404(self, event_client):
        """Non-existent event should return 404."""
        r = event_client.post("/event/rsvp", json={
            "user_id": "u1",
            "event_id": "nonexistent",
            "response": "ATTEND",
        })
        assert r.status_code == 404

    def test_rsvp_invalid_response_returns_400(self, event_client):
        """Invalid response type must return 400."""
        self._seed_event("ev6", "creator")
        r = event_client.post("/event/rsvp", json={
            "user_id": "u1",
            "event_id": "ev6",
            "response": "INVALID",
        })
        assert r.status_code == 400

    def test_rsvp_attend_respects_participant_limit(self, event_client):
        """ATTEND should fail with 409 if limit reached (excluding creator)."""
        self._seed_event("ev7", "creator", participant_limit=3)
        # Creator doesn't count toward limit; limit=3 means creator + 2 others
        # Seed 1 existing participant (u1)
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": "EVENT#ev7",
            "SK": "PARTICIPANT#u1",
            "user_id": "u1",
            "event_id": "ev7",
            "response": "ATTEND",
            "joined_at": "2026-01-01T00:00:00Z",
        })
        
        # Second attendee should succeed (limit=3 means 2 non-creator slots, only u1 taken)
        r = event_client.post("/event/rsvp", json={
            "user_id": "u2",
            "event_id": "ev7",
            "response": "ATTEND",
        })
        assert r.status_code == 200
        
        # Third attendee should fail (now at limit: u1 + u2 = 2 non-creator slots filled)
        r = event_client.post("/event/rsvp", json={
            "user_id": "u3",
            "event_id": "ev7",
            "response": "ATTEND",
        })
        assert r.status_code == 409
        assert "full" in r.json()["detail"].lower()

    def test_rsvp_maybe_respects_participant_limit(self, event_client):
        """MAYBE should also respect participant limit."""
        self._seed_event("ev8", "creator", participant_limit=2)
        
        r = event_client.post("/event/rsvp", json={
            "user_id": "u1",
            "event_id": "ev8",
            "response": "MAYBE",
        })
        assert r.status_code == 200
        
        r = event_client.post("/event/rsvp", json={
            "user_id": "u2",
            "event_id": "ev8",
            "response": "MAYBE",
        })
        assert r.status_code == 409

    def test_rsvp_decline_ignores_participant_limit(self, event_client):
        """DECLINE should always succeed regardless of limit."""
        self._seed_event("ev10", "creator", participant_limit=1)
        
        # First user
        event_client.post("/event/rsvp", json={
            "user_id": "u1",
            "event_id": "ev10",
            "response": "ATTEND",
        })
        
        # Decline should work
        r = event_client.post("/event/rsvp", json={
            "user_id": "u1",
            "event_id": "ev10",
            "response": "DECLINE",
        })
        assert r.status_code == 200


# ============================================================================
# Tests for DELETE /event/delete
# ============================================================================

class TestEventDelete:
    """Tests for DELETE /event/delete."""

    @staticmethod
    def _seed_event_with_participants(event_id: str, creator_id: str, num_participants: int = 0):
        """Create event with optional participants."""
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": f"EVENT#{event_id}",
            "SK": "METADATA",
            "event_id": event_id,
            "title": "Test Event",
            "created_by": creator_id,
        })
        for i in range(num_participants):
            boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
                "PK": f"EVENT#{event_id}",
                "SK": f"PARTICIPANT#u{i}",
                "user_id": f"u{i}",
                "event_id": event_id,
            })

    def test_delete_event_creator_can_delete(self, event_client):
        """Creator must be able to delete their event."""
        self._seed_event_with_participants("ev1", "creator")
        r = event_client.request("DELETE", "/event/delete", json={
            "user_id": "creator",
            "event_id": "ev1",
        })
        assert r.status_code == 200
        assert r.json()["status"] == "deleted"

    def test_delete_event_non_creator_forbidden(self, event_client):
        """Non-creator should get 403."""
        self._seed_event_with_participants("ev2", "creator")
        r = event_client.request("DELETE", "/event/delete", json={
            "user_id": "other-user",
            "event_id": "ev2",
        })
        assert r.status_code == 403
        assert "Only the creator" in r.json()["detail"]

    def test_delete_event_nonexistent_returns_404(self, event_client):
        """Non-existent event should return 404."""
        r = event_client.request("DELETE", "/event/delete", json={
            "user_id": "creator",
            "event_id": "nonexistent",
        })
        assert r.status_code == 404

    def test_delete_event_cascades_to_participants(self, event_client):
        """Deleting event must also delete all participant records."""
        self._seed_event_with_participants("ev3", "creator", num_participants=3)
        
        r = event_client.request("DELETE", "/event/delete", json={
            "user_id": "creator",
            "event_id": "ev3",
        })
        assert r.status_code == 200

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        # Check METADATA is gone
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "EVENT#ev3", "SK": "METADATA"}
        )
        assert item.get("Item") is None
        
        # Check PARTICIPANT records are gone
        resp = dynamodb.Table("Events").query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("EVENT#ev3")
        )
        assert len(resp.get("Items", [])) == 0


# ============================================================================
# Tests for PUT /event/update
# ============================================================================

class TestEventUpdate:
    """Tests for PUT /event/update."""

    @staticmethod
    def _seed_event(event_id: str, creator_id: str, event_type: str = "SPONTANEOUS"):
        """Create a test event."""
        from decimal import Decimal
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": f"EVENT#{event_id}",
            "SK": "METADATA",
            "event_id": event_id,
            "title": "Old Title",
            "description": "Old description",
            "start_time": "2099-01-01T12:00:00Z",
            "created_by": creator_id,
            "created_at": "2026-01-01T00:00:00Z",
            "event_type": event_type,
            "place": {"name": "Old Place"},
            "location_lat": Decimal("40.0"),
            "location_lon": Decimal("-73.0"),
        })

    def test_update_event_creator_can_update(self, event_client):
        """Creator must be able to update their event."""
        self._seed_event("ev1", "creator")
        r = event_client.put("/event/update", json={
            "user_id": "creator",
            "event_id": "ev1",
            "title": "New Title",
            "description": "New description",
            "place": {"name": "New Place", "formatted_address": "addr", "source": "manual"},
            "location_lat": 41.7128,
            "location_lon": -74.0060,
            "start_time": "2099-02-01T12:00:00Z",
        })
        assert r.status_code == 200
        assert r.json()["status"] == "updated"

    def test_update_event_non_creator_forbidden(self, event_client):
        """Non-creator should get 403."""
        self._seed_event("ev2", "creator")
        r = event_client.put("/event/update", json={
            "user_id": "other-user",
            "event_id": "ev2",
            "title": "New Title",
            "place": {"name": "New Place", "formatted_address": "addr", "source": "manual"},
            "location_lat": 41.7128,
            "location_lon": -74.0060,
            "start_time": "2099-02-01T12:00:00Z",
        })
        assert r.status_code == 403

    def test_update_event_nonexistent_returns_404(self, event_client):
        """Non-existent event should return 404."""
        r = event_client.put("/event/update", json={
            "user_id": "creator",
            "event_id": "nonexistent",
            "title": "New Title",
            "place": {"name": "New Place", "formatted_address": "addr", "source": "manual"},
            "location_lat": 41.7128,
            "location_lon": -74.0060,
            "start_time": "2099-02-01T12:00:00Z",
        })
        assert r.status_code == 404

    def test_update_event_persists_changes(self, event_client):
        """Updated fields must be persisted to DynamoDB."""
        self._seed_event("ev3", "creator")
        r = event_client.put("/event/update", json={
            "user_id": "creator",
            "event_id": "ev3",
            "title": "Updated Title",
            "description": "Updated desc",
            "place": {"name": "Updated Place", "formatted_address": "addr", "source": "manual"},
            "location_lat": 42.3601,
            "location_lon": -71.0589,
            "start_time": "2099-03-01T12:00:00Z",
            "participant_limit": 10,
        })
        assert r.status_code == 200

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": "EVENT#ev3", "SK": "METADATA"}
        )["Item"]
        assert item["title"] == "Updated Title"
        assert item["description"] == "Updated desc"
        assert item["participant_limit"] == 10
        assert item["start_time"] == "2099-03-01T12:00:00Z"


# ============================================================================
# Tests for GET /event/my-events
# ============================================================================

class TestMyEvents:
    """Tests for GET /event/my-events."""

    @staticmethod
    def _seed_events(user_id: str, count: int):
        """Create multiple events for a user."""
        for i in range(count):
            boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
                "PK": f"EVENT#ev{i}",
                "SK": "METADATA",
                "event_id": f"ev{i}",
                "title": f"Event {i}",
                "created_by": user_id,
                "created_at": f"2026-01-{i+1:02d}T00:00:00Z",
            })

    def test_my_events_returns_user_events(self, event_client):
        """Should return all events created by the user."""
        self._seed_events("u1", 3)
        r = event_client.get("/event/my-events", params={"user_id": "u1"})
        assert r.status_code == 200
        assert r.json()["count"] == 3
        assert len(r.json()["items"]) == 3

    def test_my_events_empty_for_new_user(self, event_client):
        """Should return empty list for user with no events."""
        r = event_client.get("/event/my-events", params={"user_id": "new-user"})
        assert r.status_code == 200
        assert r.json()["count"] == 0
        assert r.json()["items"] == []

    def test_my_events_sorted_by_created_at_descending(self, event_client):
        """Events should be sorted by created_at descending (newest first)."""
        self._seed_events("u2", 3)
        r = event_client.get("/event/my-events", params={"user_id": "u2"})
        assert r.status_code == 200
        items = r.json()["items"]
        # Check that created_at is descending
        for i in range(len(items) - 1):
            assert items[i]["created_at"] >= items[i + 1]["created_at"]


# ============================================================================
# Tests for GET /event/participants
# ============================================================================

class TestEventParticipants:
    """Tests for GET /event/participants."""

    @staticmethod
    def _seed_event_with_users(event_id: str, creator_id: str, participant_ids: list[str]):
        """Create event with participants."""
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": f"EVENT#{event_id}",
            "SK": "METADATA",
            "event_id": event_id,
            "created_by": creator_id,
        })
        
        for pid in participant_ids:
            boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
                "PK": f"EVENT#{event_id}",
                "SK": f"PARTICIPANT#{pid}",
                "user_id": pid,
                "event_id": event_id,
                "response": "ATTEND",
                "joined_at": "2026-01-01T00:00:00Z",
            })
            # Seed user profiles
            boto3.resource("dynamodb", region_name="eu-west-3").Table("Users").put_item(Item={
                "PK": f"USER#{pid}",
                "SK": "PROFILE",
                "username": f"user_{pid}",
                "first_name": f"First_{pid}",
                "last_name": f"Last_{pid}",
                "profile_picture_url": f"https://pic.url/{pid}.jpg",
            })

    def test_participants_returns_list(self, event_client):
        """Should return list of participants with profile info."""
        self._seed_event_with_users("ev1", "creator", ["u1", "u2", "u3"])
        r = event_client.get("/event/participants", params={
            "event_id": "ev1",
            "viewer_id": "viewer",
        })
        assert r.status_code == 200
        assert r.json()["count"] == 3
        assert len(r.json()["items"]) == 3
        
        for item in r.json()["items"]:
            assert "user_id" in item
            assert "username" in item
            assert "first_name" in item
            assert "response" in item

    def test_participants_nonexistent_event_returns_404(self, event_client):
        """Non-existent event should return 404."""
        r = event_client.get("/event/participants", params={
            "event_id": "nonexistent",
            "viewer_id": "viewer",
        })
        assert r.status_code == 404

    def test_participants_empty_list_for_no_participants(self, event_client):
        """Event with no participants should return empty list."""
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": "EVENT#ev2",
            "SK": "METADATA",
            "event_id": "ev2",
            "created_by": "creator",
        })
        r = event_client.get("/event/participants", params={
            "event_id": "ev2",
            "viewer_id": "viewer",
        })
        assert r.status_code == 200
        assert r.json()["count"] == 0


# ============================================================================
# Tests for GET /event/participating-events
# ============================================================================

class TestParticipatingEvents:
    """Tests for GET /event/participating-events."""

    @staticmethod
    def _seed_user_rsvps_and_events(user_id: str, num_events: int):
        """Create events and RSVP entries for a user."""
        for i in range(num_events):
            event_id = f"ev{i}"
            # Create event
            boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
                "PK": f"EVENT#{event_id}",
                "SK": "METADATA",
                "event_id": event_id,
                "title": f"Event {i}",
                "created_by": f"creator{i}",
                "created_at": "2026-01-01T00:00:00Z",
            })
            # Create RSVP
            response = "ATTEND" if i % 2 == 0 else "DECLINE"
            boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
                "PK": f"USER#{user_id}#RSVP",
                "SK": f"EVENT#{event_id}",
                "event_id": event_id,
                "response": response,
            })
            # Seed creator profile if not ATTEND, don't add for now
            if response == "ATTEND":
                boto3.resource("dynamodb", region_name="eu-west-3").Table("Users").put_item(Item={
                    "PK": f"USER#creator{i}",
                    "SK": "PROFILE",
                    "username": f"creator_{i}",
                })

    def test_participating_events_returns_attend_only(self, event_client):
        """Should only return events where response is ATTEND."""
        self._seed_user_rsvps_and_events("u1", 4)
        r = event_client.get("/event/participating-events", params={"user_id": "u1"})
        assert r.status_code == 200
        # Should have 2 ATTEND events (0, 2)
        assert r.json()["count"] == 2

    def test_participating_events_empty_for_no_rsvps(self, event_client):
        """Should return empty list for user with no ATTENDs."""
        r = event_client.get("/event/participating-events", params={"user_id": "new-user"})
        assert r.status_code == 200
        assert r.json()["count"] == 0


# ============================================================================
# Tests for GET /event/user-events
# ============================================================================

class TestUserEvents:
    """Tests for GET /event/user-events."""

    @staticmethod
    def _seed_events_and_rsvps(creator_id: str, viewer_id: str, num_events: int):
        """Create events from creator and RSVP entries from viewer."""
        for i in range(num_events):
            event_id = f"ev{i}"
            visibility = "FRIEND_CIRCLE" if i % 2 == 0 else "CLOSE_CIRCLE"
            
            boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
                "PK": f"EVENT#{event_id}",
                "SK": "METADATA",
                "event_id": event_id,
                "title": f"Event {i}",
                "created_by": creator_id,
                "created_at": "2026-01-01T00:00:00Z",
                "visibility": visibility,
            })
            
            # Add viewer RSVP for some events
            if i % 2 == 0:
                boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
                    "PK": f"USER#{viewer_id}#RSVP",
                    "SK": f"EVENT#{event_id}",
                    "event_id": event_id,
                    "response": "ATTEND",
                })

    def test_user_events_includes_viewer_rsvp_status(self, event_client):
        """Response must include viewer_rsvp field."""
        # Create 3 events: ev0 (RSVP), ev1 (no RSVP, CLOSE_CIRCLE hidden), ev2 (no RSVP visible)
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": "EVENT#ev0",
            "SK": "METADATA",
            "event_id": "ev0",
            "title": "Event 0",
            "created_by": "creator",
            "created_at": "2026-01-01T00:00:00Z",
            "visibility": "FRIEND_CIRCLE",
        })
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": "EVENT#ev2",
            "SK": "METADATA",
            "event_id": "ev2",
            "title": "Event 2",
            "created_by": "creator",
            "created_at": "2026-01-03T00:00:00Z",
            "visibility": "FRIEND_CIRCLE",
        })
        # Add RSVP for ev0 only
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": "USER#viewer#RSVP",
            "SK": "EVENT#ev0",
            "event_id": "ev0",
            "response": "ATTEND",
        })
        
        r = event_client.get("/event/user-events", params={
            "creator_id": "creator",
            "viewer_id": "viewer",
        })
        assert r.status_code == 200
        items = r.json()["items"]
        assert len(items) >= 2
        # Check both ATTEND and None exist
        rsvp_statuses = [item.get("viewer_rsvp") for item in items]
        assert "ATTEND" in rsvp_statuses
        assert None in rsvp_statuses

    def test_user_events_hides_close_circle_from_non_creator(self, event_client):
        """CLOSE_CIRCLE events should be hidden from non-creators."""
        self._seed_events_and_rsvps("creator", "other-viewer", 2)
        r = event_client.get("/event/user-events", params={
            "creator_id": "creator",
            "viewer_id": "other-viewer",
        })
        assert r.status_code == 200
        items = r.json()["items"]
        # CLOSE_CIRCLE event (index 1) should be hidden
        assert not any(item["event_id"] == "ev1" for item in items)

    def test_user_events_shows_close_circle_to_creator(self, event_client):
        """CLOSE_CIRCLE events should be visible to creator."""
        self._seed_events_and_rsvps("creator", "creator", 2)
        r = event_client.get("/event/user-events", params={
            "creator_id": "creator",
            "viewer_id": "creator",
        })
        assert r.status_code == 200
        items = r.json()["items"]
        # Both events should be visible
        assert len(items) >= 2


# ============================================================================
# Tests for GET /event/daily-count
# ============================================================================

class TestDailyEventCount:
    """Tests for GET /event/daily-count."""

    @staticmethod
    def _seed_events_today(user_id: str, count: int):
        """Create events for user in current window."""
        from datetime import datetime, timezone
        window_start = datetime.now(timezone.utc).replace(hour=8, minute=30, second=0, microsecond=0)
        
        for i in range(count):
            created_at = window_start.isoformat()
            boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
                "PK": f"EVENT#ev{i}",
                "SK": "METADATA",
                "event_id": f"ev{i}",
                "title": f"Event {i}",
                "created_by": user_id,
                "created_at": created_at,
            })

    def test_daily_count_returns_used_and_remaining(self, event_client):
        """Should return used count and remaining quota."""
        self._seed_events_today("u1", 2)
        r = event_client.get("/event/daily-count", params={"user_id": "u1"})
        assert r.status_code == 200
        data = r.json()
        assert data["used"] == 2
        assert data["remaining"] == 3  # 5 limit - 2 used
        assert data["limit"] == 5

    def test_daily_count_zero_for_new_user(self, event_client):
        """New user should have 0 used, 5 remaining."""
        r = event_client.get("/event/daily-count", params={"user_id": "new-user"})
        assert r.status_code == 200
        data = r.json()
        assert data["used"] == 0
        assert data["remaining"] == 5
        assert data["limit"] == 5


# ============================================================================
# Tests for GET /event/invitees
# ============================================================================

class TestEventInvitees:
    """Tests for GET /event/invitees."""

    def test_invitees_returns_invited_users(self, event_client):
        """Should return list of invited users with RSVP status."""
        event_id = "ev1"
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": f"EVENT#{event_id}",
            "SK": "METADATA",
            "event_id": event_id,
        })
        
        # Add invites
        for uid in ["u1", "u2"]:
            boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
                "PK": f"EVENT#{event_id}",
                "SK": f"INVITE#{uid}",
                "user_id": uid,
                "invited_at": "2026-01-01T00:00:00Z",
            })
            # Seed user profile
            boto3.resource("dynamodb", region_name="eu-west-3").Table("Users").put_item(Item={
                "PK": f"USER#{uid}",
                "SK": "PROFILE",
                "username": f"user_{uid}",
            })
        
        # Add RSVP for u1
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": f"USER#u1#RSVP",
            "SK": f"EVENT#{event_id}",
            "response": "ATTEND",
        })
        
        r = event_client.get("/event/invitees", params={"event_id": event_id})
        assert r.status_code == 200
        items = r.json()["items"]
        assert len(items) == 2
        
        # Check u1 has RSVP status
        u1_item = next((i for i in items if i["user_id"] == "u1"), None)
        assert u1_item["rsvp"] == "ATTEND"
        
        # Check u2 has no RSVP status
        u2_item = next((i for i in items if i["user_id"] == "u2"), None)
        assert u2_item["rsvp"] is None

    def test_invitees_empty_list_no_invites(self, event_client):
        """Event with no invites should return empty list."""
        event_id = "ev2"
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": f"EVENT#{event_id}",
            "SK": "METADATA",
            "event_id": event_id,
        })
        
        r = event_client.get("/event/invitees", params={"event_id": event_id})
        assert r.status_code == 200
        assert r.json()["count"] == 0
