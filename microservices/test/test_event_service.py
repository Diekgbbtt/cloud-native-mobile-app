"""Tests for the Event microservice."""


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
            },
        )
        assert r.status_code == 200
        data = r.json()
        assert data["PK"] == "EVENT#e1"
        assert data["SK"] == "METADATA"
        assert data["event_scope"] == "public"

    def test_create_with_cover_image(self, event_client):
        r = event_client.post(
            "/event/create",
            json={
                "event_id": "e2",
                "scope": "private",
                "start_time": "2025-07-01T10:00:00Z",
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
            },
        )
        assert r.status_code == 200
        assert r.json()["cover_image_url"] is None


class TestEventDetails:
    def test_details(self, event_client):
        event_client.post(
            "/event/create",
            json={
                "event_id": "e1",
                "scope": "public",
                "start_time": "2025-06-15T18:00:00Z",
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
