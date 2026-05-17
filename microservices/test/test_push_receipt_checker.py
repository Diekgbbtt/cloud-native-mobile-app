import os, sys, json, boto3, pytest
from unittest.mock import patch, MagicMock
from io import BytesIO

HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../terraform/modules/notification_lambdas/lambda/push_receipt_checker"))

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
def prc_handler():
    yield _load_handler(HANDLER_DIR)
    if "handler" in sys.modules:
        del sys.modules["handler"]

@pytest.fixture()
def notifications():
    return boto3.resource("dynamodb", region_name="eu-west-3").Table("Notifications")

@pytest.fixture()
def sqs():
    return boto3.client("sqs", region_name="eu-west-3")

def _seed_pending(notifications, user_id, sk, receipt_id, ref="e1"):
    notifications.put_item(Item={"PK": f"USER#{user_id}", "SK": sk, "receipt_id": receipt_id, "reference_id": ref, "delivery_verified": False, "type": "EVENT_PING"})

def _seed_verified(notifications, user_id, sk, receipt_id):
    notifications.put_item(Item={"PK": f"USER#{user_id}", "SK": sk, "receipt_id": receipt_id, "delivery_verified": True, "type": "EVENT_PING"})

def _mock_expo_response(receipts_dict):
    resp_bytes = json.dumps({"data": receipts_dict}).encode()
    mock_resp = MagicMock()
    mock_resp.read.return_value = resp_bytes
    mock_resp.__enter__ = MagicMock(return_value=mock_resp)
    mock_resp.__exit__ = MagicMock(return_value=False)
    return mock_resp

class TestPushReceiptChecker:
    def test_empty_notifications_returns_200(self, prc_handler):
        r = prc_handler.lambda_handler({}, {})
        assert r["statusCode"] == 200

    def test_already_verified_not_rechecked(self, prc_handler, notifications):
        _seed_verified(notifications, "u1", "NOTIF#1", "r1")
        with patch("urllib.request.urlopen") as mock_urlopen:
            prc_handler.lambda_handler({}, {})
        mock_urlopen.assert_not_called()

    def test_ok_receipt_marks_delivery_verified(self, prc_handler, notifications):
        _seed_pending(notifications, "u2", "NOTIF#2", "r2")
        mock_resp = _mock_expo_response({"r2": {"status": "ok"}})
        with patch("urllib.request.urlopen", return_value=mock_resp):
            prc_handler.lambda_handler({}, {})
        item = notifications.get_item(Key={"PK": "USER#u2", "SK": "NOTIF#2"}).get("Item")
        assert item["delivery_verified"] == True

    def test_error_receipt_reenqueues_to_sqs(self, prc_handler, notifications, sqs):
        _seed_pending(notifications, "u3", "NOTIF#3", "r3", ref="evt3")
        mock_resp = _mock_expo_response({"r3": {"status": "error", "message": "DeviceNotRegistered"}})
        with patch("urllib.request.urlopen", return_value=mock_resp):
            prc_handler.lambda_handler({}, {})
        msgs = sqs.receive_message(QueueUrl=os.environ["EVENTS_QUEUE_URL"], MaxNumberOfMessages=1).get("Messages", [])
        assert len(msgs) == 1
        body = json.loads(msgs[0]["Body"])
        assert body["target_friend_id"] == "u3"
        assert body["event_id"] == "evt3"

    def test_expo_http_error_returns_500(self, prc_handler, notifications):
        _seed_pending(notifications, "u4", "NOTIF#4", "r4")
        with patch("urllib.request.urlopen", side_effect=Exception("network error")):
            r = prc_handler.lambda_handler({}, {})
        assert r["statusCode"] == 500

    def test_unknown_receipt_id_in_response_skipped(self, prc_handler, notifications):
        _seed_pending(notifications, "u5", "NOTIF#5", "r5")
        mock_resp = _mock_expo_response({"unknown-id": {"status": "ok"}})
        with patch("urllib.request.urlopen", return_value=mock_resp):
            r = prc_handler.lambda_handler({}, {})
        assert r["statusCode"] == 200
        item = notifications.get_item(Key={"PK": "USER#u5", "SK": "NOTIF#5"}).get("Item")
        assert item["delivery_verified"] == False

    def test_mixed_ok_and_error_receipts(self, prc_handler, notifications, sqs):
        _seed_pending(notifications, "u6", "NOTIF#6", "r6", ref="eOk")
        _seed_pending(notifications, "u7", "NOTIF#7", "r7", ref="eErr")
        mock_resp = _mock_expo_response({"r6": {"status": "ok"}, "r7": {"status": "error", "message": "err"}})
        with patch("urllib.request.urlopen", return_value=mock_resp):
            prc_handler.lambda_handler({}, {})
        ok_item = notifications.get_item(Key={"PK": "USER#u6", "SK": "NOTIF#6"}).get("Item")
        assert ok_item["delivery_verified"] == True
        msgs = sqs.receive_message(QueueUrl=os.environ["EVENTS_QUEUE_URL"], MaxNumberOfMessages=1).get("Messages", [])
        assert len(msgs) == 1
