"""newsletter_dispatcher Lambda — drains the newsletter SQS queue and dispatches
each message to the target user via WebSocket or Expo push notification fallback.

Triggered by EventBridge at 8:30am UTC daily.
"""

import json
import os
import time
import urllib.request

import boto3
from boto3.dynamodb.conditions import Key, Attr
from botocore.exceptions import ClientError

# ---------------------------------------------------------------------------
# AWS client initialisation (module-level so moto can intercept in tests)
# ---------------------------------------------------------------------------

_ddb_kw = dict(
    endpoint_url=os.environ.get("DYNAMODB_ENDPOINT") or None,
    region_name=os.environ.get("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.environ.get("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)
_sqs_kw = dict(
    endpoint_url=os.environ.get("SQS_ENDPOINT") or None,
    region_name=os.environ.get("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.environ.get("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)

_dynamodb = boto3.resource("dynamodb", **_ddb_kw)
_sqs = boto3.client("sqs", **_sqs_kw)

_connections = _dynamodb.Table(os.environ.get("CONNECTIONS_TABLE", "Connections"))
_users = _dynamodb.Table(os.environ.get("USERS_TABLE", "Users"))
_notifications = _dynamodb.Table(os.environ.get("NOTIFICATIONS_TABLE", "Notifications"))

_NEWSLETTER_QUEUE_URL = os.environ.get("NEWSLETTER_QUEUE_URL", "")
_WS_EXECUTE_API_ENDPOINT = os.environ.get("WS_EXECUTE_API_ENDPOINT") or None


# ---------------------------------------------------------------------------
# Delivery helpers
# ---------------------------------------------------------------------------

def _get_active_connections(user_id: str) -> list[str]:
    """Return a list of connection IDs that have status=ACTIVE for the given user."""
    resp = _connections.query(
        IndexName="UserConnectionsIndex",
        KeyConditionExpression=Key("SK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("ACTIVE"),
    )
    return [item["PK"].removeprefix("CONNECTION#") for item in resp.get("Items", [])]


def _get_device_token(user_id: str) -> str | None:
    """Return the Expo push token for the user's iOS device, or None if absent."""
    resp = _users.get_item(Key={"PK": f"USER#{user_id}", "SK": "DEVICE_TOKEN#ios"})
    return resp.get("Item", {}).get("expo_token")


def _post_to_connection(connection_id: str, data: dict) -> bool:
    """Send data to an active WebSocket connection. Returns False on GoneException."""
    client = boto3.client(
        "apigatewaymanagementapi",
        endpoint_url=_WS_EXECUTE_API_ENDPOINT,
        **_ddb_kw,
    )
    try:
        client.post_to_connection(
            ConnectionId=connection_id,
            Data=json.dumps(data).encode(),
        )
        return True
    except ClientError as e:
        if e.response["Error"]["Code"] in ("GoneException", "410"):
            return False
        raise


def _send_push(expo_token: str, data: dict) -> str | None:
    """Send an Expo push notification. Returns the ticket ID or None."""
    payload = json.dumps(
        {"to": expo_token, "data": data, "sound": "default"}
    ).encode()
    req = urllib.request.Request(
        "https://exp.host/--/api/v2/push/send",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read()).get("data", {}).get("id")


# ---------------------------------------------------------------------------
# Core dispatch logic
# ---------------------------------------------------------------------------

def _dispatch_newsletter(user_id: str, newsletter_items: list) -> None:
    """Dispatch a newsletter payload to one user via WebSocket or Expo push,
    then write a Notification record regardless of delivery outcome."""
    ts = int(time.time() * 1000)
    reference_id = f"NEWSLETTER#{ts}"
    data = {
        "type": "NEWSLETTER",
        "reference_id": reference_id,
        "items": newsletter_items,
    }

    receipt_id = None

    # Prefer WebSocket delivery
    connections = _get_active_connections(user_id)
    if connections:
        _post_to_connection(connections[0], data)
    else:
        # Fallback: Expo push
        expo_token = _get_device_token(user_id)
        if expo_token:
            try:
                receipt_id = _send_push(expo_token, data)
            except Exception:
                pass  # Push failure must not prevent notification write

    # Always write the notification record
    notif: dict = {
        "PK": f"USER#{user_id}",
        "SK": f"NOTIF#{ts}",
        "type": "NEWSLETTER",
        "reference_id": reference_id,
    }
    if receipt_id:
        notif["receipt_id"] = receipt_id
        notif["delivery_verified"] = False

    _notifications.put_item(Item=notif)


# ---------------------------------------------------------------------------
# Lambda entry point
# ---------------------------------------------------------------------------

def lambda_handler(event: dict, context: object) -> dict:
    """Drain the newsletter queue.

    Loops over receive_message batches until the queue is empty. Each message
    is processed independently — a per-message error must not abort remaining
    messages. Messages are always deleted after processing (success or failure).

    Returns {"statusCode": 200}.
    """
    while True:
        resp = _sqs.receive_message(
            QueueUrl=_NEWSLETTER_QUEUE_URL,
            MaxNumberOfMessages=10,
            WaitTimeSeconds=1,
        )
        messages = resp.get("Messages", [])
        if not messages:
            break

        for msg in messages:
            try:
                body = json.loads(msg["Body"])
                _dispatch_newsletter(body["user_id"], body.get("newsletter_items", []))
            except Exception:
                pass  # Per-message errors must not abort remaining messages
            finally:
                _sqs.delete_message(
                    QueueUrl=_NEWSLETTER_QUEUE_URL,
                    ReceiptHandle=msg["ReceiptHandle"],
                )

    return {"statusCode": 200}
