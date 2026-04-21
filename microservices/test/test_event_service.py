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
