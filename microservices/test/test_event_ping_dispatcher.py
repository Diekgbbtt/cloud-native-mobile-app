import os, sys, json, time, boto3, pytest
from unittest.mock import patch, MagicMock
from botocore.exceptions import ClientError

HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../terraform/modules/notification_lambdas/lambda/event_ping_dispatcher"))

def _load_handler(handler_dir):
    import importlib.util
    for mod in list(sys.modules):
        if mod == "handler":
            del sys.modules[mod]
    spec = importlib.util.spec_from_file_location("handler", os.path.join(handler_dir, "handler.py"))
    module = importlib.util.module_from_spec(spec)
    sys.modules["handler"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture()
def epd_handler():
    yield _load_handler(HANDLER_DIR)
    if "handler" in sys.modules:
        del sys.modules["handler"]

@pytest.fixture()
def social_graph():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")

@pytest.fixture()
def connections():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Connections")

@pytest.fixture()
def users():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")

@pytest.fixture()
def notifications():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Notifications")

def _sqs_event(records):
    return {"Records": [{"body": json.dumps(r)} for r in records]}

def _seed_friend(social_graph, creator_id, friend_id):
    social_graph.put_item(Item={"PK": f"USER#{creator_id}", "SK": f"FRIEND#{friend_id}", "status": "FRIENDS", "close": True})

def _seed_active_connection(connections, friend_id, conn_id):
    connections.put_item(Item={"PK": f"CONNECTION#{conn_id}", "SK": f"USER#{friend_id}", "status": "ACTIVE", "ttl": int(time.time()) + 1800})

def _seed_device_token(users, user_id, token):
    users.put_item(Item={"PK": f"USER#{user_id}", "SK": "DEVICE_TOKEN#ios", "expo_token": token})

class TestEventPingDispatcher:
    def test_no_records_returns_200(self, epd_handler):
        assert epd_handler.lambda_handler({"Records": []}, {})["statusCode"] == 200

    def test_notification_written_for_connected_friend(self, epd_handler, social_graph, connections, notifications):
        _seed_friend(social_graph, "creator1", "friend1")
        _seed_active_connection(connections, "friend1", "conn-abc")
        with patch("handler._post_to_connection", return_value=True):
            epd_handler.lambda_handler(_sqs_event([{"event_id": "e1", "creator_user_id": "creator1"}]), {})
        items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#friend1")).get("Items", [])
        assert len(items) == 1
        assert items[0]["reference_id"] == "e1"
        assert items[0]["type"] == "EVENT_PING"

    def test_push_sent_when_no_active_connection(self, epd_handler, social_graph, users, notifications):
        _seed_friend(social_graph, "creator2", "friend2")
        _seed_device_token(users, "friend2", "ExpoToken[tok]")
        mock_send = MagicMock(return_value="ticket-123")
        with patch("handler._send_push", mock_send):
            epd_handler.lambda_handler(_sqs_event([{"event_id": "e2", "creator_user_id": "creator2"}]), {})
        assert mock_send.called
        items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#friend2")).get("Items", [])
        assert items[0]["receipt_id"] == "ticket-123"
        assert items[0]["delivery_verified"] == False

    def test_notification_written_without_receipt_when_no_token(self, epd_handler, social_graph, notifications):
        _seed_friend(social_graph, "creator3", "friend3")
        epd_handler.lambda_handler(_sqs_event([{"event_id": "e3", "creator_user_id": "creator3"}]), {})
        items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#friend3")).get("Items", [])
        assert len(items) == 1
        assert "receipt_id" not in items[0]

    def test_pending_friend_excluded_from_dispatch(self, epd_handler, social_graph, notifications):
        social_graph.put_item(Item={"PK": "USER#creator4", "SK": "FRIEND#friend4", "status": "PENDING"})
        epd_handler.lambda_handler(_sqs_event([{"event_id": "e4", "creator_user_id": "creator4"}]), {})
        items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#friend4")).get("Items", [])
        assert items == []

    def test_target_friend_id_bypasses_social_graph(self, epd_handler, notifications):
        ev = _sqs_event([{"event_id": "e5", "target_friend_id": "directfriend"}])
        epd_handler.lambda_handler(ev, {})
        items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#directfriend")).get("Items", [])
        assert len(items) == 1

    def test_missing_event_id_record_skipped(self, epd_handler):
        result = epd_handler.lambda_handler(_sqs_event([{"creator_user_id": "c"}]), {})
        assert result["statusCode"] == 200

    def test_bad_record_body_does_not_crash(self, epd_handler):
        result = epd_handler.lambda_handler({"Records": [{"body": "not json"}]}, {})
        assert result["statusCode"] == 200

    def test_creds_kw_excludes_endpoint_url(self, epd_handler):
        # _creds_kw is passed as **kwargs alongside endpoint_url= in post_to_connection;
        # if endpoint_url were present it would raise TypeError at runtime.
        assert "endpoint_url" not in epd_handler._creds_kw

    def test_push_failure_does_not_abort_remaining_friends(self, epd_handler, social_graph, users, notifications):
        _seed_friend(social_graph, "creator5", "fa")
        _seed_friend(social_graph, "creator5", "fb")
        _seed_device_token(users, "fa", "ExpoToken[fa]")
        _seed_device_token(users, "fb", "ExpoToken[fb]")
        call_count = {"n": 0}
        def failing_first(token, data, title, body):
            call_count["n"] += 1
            if call_count["n"] == 1:
                raise Exception("Expo down")
            return "ticket-fb"
        with patch("handler._send_push", side_effect=failing_first):
            epd_handler.lambda_handler(_sqs_event([{"event_id": "e6", "creator_user_id": "creator5"}]), {})
        # Both friends should have notifications despite first push failing
        fa_items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#fa")).get("Items", [])
        fb_items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#fb")).get("Items", [])
        assert len(fa_items) == 1
        assert len(fb_items) == 1


# ── Distance gate tests ──────────────────────────────────


def _seed_user_location(users, user_id, lat, lon, updated_at, radius_km=20):
    from decimal import Decimal
    users.put_item(Item={
        "PK": f"USER#{user_id}", "SK": "PROFILE",
        "location_lat": Decimal(str(lat)), "location_lon": Decimal(str(lon)),
        "location_updated_at": updated_at,
        "event_discovery_radius_km": radius_km,
    })


def _now_iso():
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


class TestDistanceGate:
    _ZURICH = (47.3769, 8.5417)
    _BERN = (46.9481, 7.4474)  # ~95 km from Zurich

    def test_skips_friend_outside_radius_for_spontaneous(self, epd_handler, social_graph, users, notifications):
        _seed_friend(social_graph, "creatorA", "friendA")
        _seed_user_location(users, "friendA", *self._BERN, updated_at=_now_iso(), radius_km=20)
        ev = _sqs_event([{
            "event_id": "eA", "creator_user_id": "creatorA",
            "event_type": "SPONTANEOUS",
            "location_lat": self._ZURICH[0], "location_lon": self._ZURICH[1],
        }])
        epd_handler.lambda_handler(ev, {})
        items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#friendA")).get("Items", [])
        assert items == []

    def test_skips_friend_with_stale_location(self, epd_handler, social_graph, users, notifications):
        _seed_friend(social_graph, "creatorB", "friendB")
        _seed_user_location(users, "friendB", *self._ZURICH, updated_at="2020-01-01T00:00:00Z")
        ev = _sqs_event([{
            "event_id": "eB", "creator_user_id": "creatorB",
            "event_type": "SPONTANEOUS",
            "location_lat": self._ZURICH[0], "location_lon": self._ZURICH[1],
        }])
        epd_handler.lambda_handler(ev, {})
        items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#friendB")).get("Items", [])
        assert items == []

    def test_dispatches_friend_within_radius(self, epd_handler, social_graph, users, notifications):
        _seed_friend(social_graph, "creatorC", "friendC")
        _seed_user_location(users, "friendC", 47.3770, 8.5418, updated_at=_now_iso(), radius_km=20)
        ev = _sqs_event([{
            "event_id": "eC", "creator_user_id": "creatorC",
            "event_type": "SPONTANEOUS",
            "location_lat": self._ZURICH[0], "location_lon": self._ZURICH[1],
        }])
        epd_handler.lambda_handler(ev, {})
        items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#friendC")).get("Items", [])
        assert len(items) == 1

    def test_long_plan_bypasses_distance_gate(self, epd_handler, social_graph, users, notifications):
        _seed_friend(social_graph, "creatorD", "friendD")
        _seed_user_location(users, "friendD", *self._BERN, updated_at=_now_iso(), radius_km=20)
        ev = _sqs_event([{
            "event_id": "eD", "creator_user_id": "creatorD",
            "event_type": "LONG_PLAN",
            "location_lat": self._ZURICH[0], "location_lon": self._ZURICH[1],
        }])
        epd_handler.lambda_handler(ev, {})
        items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#friendD")).get("Items", [])
        assert len(items) == 1

    def test_missing_event_coords_falls_through_to_dispatch(self, epd_handler, social_graph, users, notifications):
        # Backwards compat: if no event coords supplied, no gate applied.
        _seed_friend(social_graph, "creatorE", "friendE")
        ev = _sqs_event([{"event_id": "eE", "creator_user_id": "creatorE", "event_type": "SPONTANEOUS"}])
        epd_handler.lambda_handler(ev, {})
        items = notifications.query(KeyConditionExpression=boto3.dynamodb.conditions.Key("PK").eq("USER#friendE")).get("Items", [])
        assert len(items) == 1


class TestCloseOnlyDispatch:
    """Dispatcher sends pings only to close friends (close=True on friendship item)."""

    def test_close_friend_receives_ping(self, epd_handler, social_graph, connections, notifications):
        social_graph.put_item(Item={
            "PK": "USER#creator1", "SK": "FRIEND#closefriend",
            "status": "FRIENDS", "close": True,
        })
        _seed_active_connection(connections, "closefriend", "conn-close")
        with patch("handler._post_to_connection", return_value=True) as mock_post:
            epd_handler.lambda_handler(
                _sqs_event([{"event_id": "e1", "creator_user_id": "creator1"}]), {}
            )
        mock_post.assert_called_once()
        all_notifs = notifications.scan()["Items"]
        assert any(n["PK"] == "USER#closefriend" for n in all_notifs)

    def test_non_close_friend_not_pinged(self, epd_handler, social_graph, connections, notifications):
        social_graph.put_item(Item={
            "PK": "USER#creator1", "SK": "FRIEND#nonfriend",
            "status": "FRIENDS",
        })
        _seed_active_connection(connections, "nonfriend", "conn-noncl")
        with patch("handler._post_to_connection", return_value=True) as mock_post:
            epd_handler.lambda_handler(
                _sqs_event([{"event_id": "e2", "creator_user_id": "creator1"}]), {}
            )
        mock_post.assert_not_called()
        all_notifs = notifications.scan()["Items"]
        assert not any(n["PK"] == "USER#nonfriend" for n in all_notifs)

    def test_close_false_friend_not_pinged(self, epd_handler, social_graph, connections, notifications):
        social_graph.put_item(Item={
            "PK": "USER#creator1", "SK": "FRIEND#falseclose",
            "status": "FRIENDS", "close": False,
        })
        _seed_active_connection(connections, "falseclose", "conn-fc")
        with patch("handler._post_to_connection", return_value=True) as mock_post:
            epd_handler.lambda_handler(
                _sqs_event([{"event_id": "e3", "creator_user_id": "creator1"}]), {}
            )
        mock_post.assert_not_called()
