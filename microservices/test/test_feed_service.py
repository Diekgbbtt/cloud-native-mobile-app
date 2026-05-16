"""Tests for the Feed microservice."""

import boto3


class TestHealth:
    def test_root(self, feed_client):
        r = feed_client.get("/")
        assert r.status_code == 200
        assert r.json()["service"] == "feed"

    def test_health(self, feed_client):
        assert feed_client.get("/health").json() == {"ok": True}


class TestMainFeed:
    def test_empty_feed(self, feed_client):
        r = feed_client.get("/feed/main", params={"user_id": "u1"})
        assert r.status_code == 200
        assert r.json() == []

    def test_feed_returns_user_content(self, feed_client):
        # Seed data directly into DynamoDB
        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        table = dynamodb.Table("Content")
        table.put_item(
            Item={"PK": "USER#u1", "SK": "POST#1", "body": "Hello world"}
        )
        r = feed_client.get("/feed/main", params={"user_id": "u1"})
        items = r.json()
        assert len(items) == 1
        assert items[0]["body"] == "Hello world"

    def test_feed_isolated_per_user(self, feed_client):
        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        table = dynamodb.Table("Content")
        table.put_item(Item={"PK": "USER#u1", "SK": "POST#1", "body": "A"})
        table.put_item(Item={"PK": "USER#u2", "SK": "POST#2", "body": "B"})

        r = feed_client.get("/feed/main", params={"user_id": "u1"})
        assert len(r.json()) == 1


class TestFeedSearch:
    def test_search_found(self, feed_client):
        dynamodb = boto3.resource("dynamodb", region_name="eu-west-3")
        table = dynamodb.Table("Users")
        table.put_item(
            Item={
                "PK": "USER#alice",
                "SK": "PROFILE",
                "username": "alice",
                "email": "alice@example.com",
            }
        )
        r = feed_client.get("/feed/search", params={"username": "alice"})
        assert r.status_code == 200
        assert r.json()["username"] == "alice"

    def test_search_not_found(self, feed_client):
        r = feed_client.get("/feed/search", params={"username": "ghost"})
        assert r.status_code == 200
        assert r.json() is None

class TestGlobalFeedAround:
    def test_feed_around_happy_path(self, feed_client):
        r = feed_client.get("/feed/around", params={"user_id": "u1", "lat": 40.7128, "lon": -74.0060})
        assert r.status_code == 200
        assert "items" in r.json()

    def test_feed_around_missing_lat(self, feed_client):
        r = feed_client.get("/feed/around", params={"user_id": "u1", "lon": -74.0060})
        assert r.status_code == 400

    def test_feed_around_missing_lon(self, feed_client):
        r = feed_client.get("/feed/around", params={"user_id": "u1", "lat": 40.7128})
        assert r.status_code == 400

    def test_feed_around_invalid_lat(self, feed_client):
        r = feed_client.get("/feed/around", params={"user_id": "u1", "lat": "abc", "lon": -74.0060})
        assert r.status_code == 400

    def test_feed_around_invalid_lon(self, feed_client):
        r = feed_client.get("/feed/around", params={"user_id": "u1", "lat": 40.7128, "lon": "abc"})
        assert r.status_code == 400

class TestGlobalFeedBeyond:
    def test_feed_beyond_happy_path(self, feed_client):
        r = feed_client.get("/feed/beyond", params={"user_id": "u1", "lat": 40.7128, "lon": -74.0060})
        assert r.status_code == 200
        assert "items" in r.json()

    def test_feed_beyond_missing_lat(self, feed_client):
        r = feed_client.get("/feed/beyond", params={"user_id": "u1", "lon": -74.0060})
        assert r.status_code == 400

    def test_feed_beyond_missing_lon(self, feed_client):
        r = feed_client.get("/feed/beyond", params={"user_id": "u1", "lat": 40.7128})
        assert r.status_code == 400

    def test_feed_beyond_invalid_lat(self, feed_client):
        r = feed_client.get("/feed/beyond", params={"user_id": "u1", "lat": "abc", "lon": -74.0060})
        assert r.status_code == 400

    def test_feed_beyond_invalid_lon(self, feed_client):
        r = feed_client.get("/feed/beyond", params={"user_id": "u1", "lat": 40.7128, "lon": "abc"})
        assert r.status_code == 400
