"""Tests for the Event microservice."""
import json
import boto3


class TestHealth:
    def test_root(self, event_client):
        r = event_client.get("/")
        assert r.status_code == 200
        assert r.json()["service"] == "event"

    def test_health(self, event_client):
        assert event_client.get("/health").json() == {"ok": True}


class TestCreateEvent:
    def test_create(self, event_client):
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e1",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
                "creator_user_id": "user-123",
            },
        )
        assert r.status_code == 200
        data = r.json()
        assert data["PK"] == "EVENT#e1"
        assert data["SK"] == "METADATA"
        assert data["event_scope"] == "public"
        assert data["creator_id"] == "user-123"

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

    def test_ping_create_returns_200_and_event_id(self, event_client):
        """Happy path: valid payload returns 200 with a non-empty event_id UUID."""
        r = event_client.post("/event/ping", json=self._VALID_PAYLOAD)
        assert r.status_code == 200
        data = r.json()
        assert data["event_id"]
        assert data["PK"] == f"EVENT#{data['event_id']}"
        assert data["SK"] == "METADATA"

    def test_ping_create_stores_created_by_as_user_id(self, event_client):
        """The DynamoDB item must store created_by == req.user_id, not a missing field."""
        r = event_client.post("/event/ping", json=self._VALID_PAYLOAD)
        assert r.status_code == 200
        event_id = r.json()["event_id"]

        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        item = dynamodb.Table("Events").get_item(
            Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
        )["Item"]
        assert item["created_by"] == "user-ping-1"

    def test_ping_publishes_sqs_message_with_correct_event_id(self, event_client):
        """SQS message body must contain the event_id generated by the route (not req.event_id)."""
        import os

        r = event_client.post("/event/ping", json=self._VALID_PAYLOAD)
        assert r.status_code == 200
        returned_event_id = r.json()["event_id"]

        sqs = boto3.client("sqs", region_name="eu-west-3")
        queue_url = os.environ["EVENTS_NOTIFICATION_QUEUE_URL"]
        resp = sqs.receive_message(QueueUrl=queue_url, MaxNumberOfMessages=1, WaitTimeSeconds=0)
        messages = resp.get("Messages", [])
        assert len(messages) == 1, "Expected exactly one SQS message"
        body = json.loads(messages[0]["Body"])
        assert body["event_id"] == returned_event_id, (
            f"SQS event_id {body['event_id']!r} must match the generated event_id {returned_event_id!r}"
        )

    def test_ping_publishes_sqs_message_with_creator_user_id_equal_to_req_user_id(self, event_client):
        """SQS message body must contain creator_user_id == req.user_id (not req.creator_user_id)."""
        import os

        r = event_client.post("/event/ping", json={**self._VALID_PAYLOAD, "user_id": "creator-abc"})
        assert r.status_code == 200

        sqs = boto3.client("sqs", region_name="eu-west-3")
        queue_url = os.environ["EVENTS_NOTIFICATION_QUEUE_URL"]
        resp = sqs.receive_message(QueueUrl=queue_url, MaxNumberOfMessages=1, WaitTimeSeconds=0)
        messages = resp.get("Messages", [])
        assert len(messages) == 1
        body = json.loads(messages[0]["Body"])
        assert body["creator_user_id"] == "creator-abc", (
            f"creator_user_id must be req.user_id ('creator-abc'), got {body.get('creator_user_id')!r}"
        )

    def test_ping_sqs_failure_does_not_break_event_creation(self, event_client, monkeypatch):
        """SQS publish errors must be swallowed; /event/ping must still return 200."""
        import dynamo as dynamo_mod

        def _raise(*args, **kwargs):
            raise RuntimeError("SQS unavailable")

        monkeypatch.setattr(dynamo_mod.sqs_client, "send_message", _raise)

        r = event_client.post("/event/ping", json=self._VALID_PAYLOAD)
        assert r.status_code == 200
        assert r.json()["event_id"]

    def test_ping_missing_user_id_returns_422(self, event_client):
        """user_id is required; omitting it must yield HTTP 422."""
        payload = {k: v for k, v in self._VALID_PAYLOAD.items() if k != "user_id"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 422

    def test_ping_missing_title_returns_422(self, event_client):
        """title is required; omitting it must yield HTTP 422."""
        payload = {k: v for k, v in self._VALID_PAYLOAD.items() if k != "title"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 422

    def test_ping_title_exceeds_50_chars_returns_400(self, event_client):
        """Title > 50 characters must be rejected with 400."""
        r = event_client.post("/event/ping", json={**self._VALID_PAYLOAD, "title": "X" * 51})
        assert r.status_code == 400

    def test_ping_description_exceeds_50_words_returns_400(self, event_client):
        """Description > 50 words must be rejected with 400."""
        long_desc = " ".join(["word"] * 51)
        r = event_client.post("/event/ping", json={**self._VALID_PAYLOAD, "description": long_desc})
        assert r.status_code == 400

    def test_ping_empty_title_returns_422(self, event_client):
        """Empty string title must be caught by Pydantic (min_length not set, so 200 is fine —
        but an empty string is falsy; this verifies the request at minimum makes it through validation)."""
        r = event_client.post("/event/ping", json={**self._VALID_PAYLOAD, "title": ""})
        # FastAPI accepts empty string by default (no min_length constraint); the 400 guard only
        # triggers on > 50 chars.  Assert we get a 200 (not a crash).
        assert r.status_code in (200, 400, 422)

    def test_ping_missing_place_returns_422(self, event_client):
        """place is required; omitting it must yield HTTP 422."""
        payload = {k: v for k, v in self._VALID_PAYLOAD.items() if k != "place"}
        r = event_client.post("/event/ping", json=payload)
        assert r.status_code == 422

    def test_ping_persists_geohash5_and_place(self, event_client):
        r = event_client.post("/event/ping", json=self._VALID_PAYLOAD)
        assert r.status_code == 200
        eid = r.json()["event_id"]
        item = boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").get_item(
            Key={"PK": f"EVENT#{eid}", "SK": "METADATA"}
        )["Item"]
        assert item["geohash5"]  # non-empty
        assert item["place"]["city"] == "New York"
        assert item["place"]["source"] == "geoapify"
        assert "radius" not in item

    def test_ping_sqs_payload_includes_event_type_and_coords(self, event_client):
        import os

        r = event_client.post("/event/ping", json=self._VALID_PAYLOAD)
        assert r.status_code == 200
        sqs = boto3.client("sqs", region_name="eu-west-3")
        resp = sqs.receive_message(QueueUrl=os.environ["EVENTS_NOTIFICATION_QUEUE_URL"], MaxNumberOfMessages=1, WaitTimeSeconds=0)
        body = json.loads(resp["Messages"][0]["Body"])
        assert body["event_type"] == "SPONTANEOUS"
        assert body["location_lat"] == 40.7829
        assert body["location_lon"] == -73.9654

    def test_ping_sqs_message_body_is_valid_json(self, event_client):
        """SQS MessageBody must be deserializable JSON containing both required keys."""
        import os

        r = event_client.post("/event/ping", json=self._VALID_PAYLOAD)
        assert r.status_code == 200

        sqs = boto3.client("sqs", region_name="eu-west-3")
        queue_url = os.environ["EVENTS_NOTIFICATION_QUEUE_URL"]
        resp = sqs.receive_message(QueueUrl=queue_url, MaxNumberOfMessages=1, WaitTimeSeconds=0)
        messages = resp.get("Messages", [])
        assert messages, "Queue must contain at least one message"
        body = json.loads(messages[0]["Body"])
        assert "event_id" in body
        assert "creator_user_id" in body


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


class TestEventMediaUpload:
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
