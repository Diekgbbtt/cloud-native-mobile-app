"""
newsletter_dispatcher Lambda.
Drains the newsletter queue and dispatches reference-only newsletter notifications.
"""

import json
import logging
import os
import time
import urllib.request

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)


_ddb_kwargs = dict(
    endpoint_url=os.environ.get("DYNAMODB_ENDPOINT") or None,
    region_name=os.environ.get("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.environ.get(
        "AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"
    ),
)
_sqs_kwargs = dict(
    endpoint_url=os.environ.get("SQS_ENDPOINT") or None,
    region_name=os.environ.get("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.environ.get(
        "AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"
    ),
)

_dynamodb = boto3.resource("dynamodb", **_ddb_kwargs)
_sqs = boto3.client("sqs", **_sqs_kwargs)

_connections = _dynamodb.Table(os.environ.get("CONNECTIONS_TABLE", "Connections"))
_users = _dynamodb.Table(os.environ.get("USERS_TABLE", "Users"))
_notifications = _dynamodb.Table(os.environ.get("NOTIFICATIONS_TABLE", "Notifications"))

_NEWSLETTER_QUEUE_URL = os.environ.get("NEWSLETTER_QUEUE_URL", "")
_WS_EXECUTE_API_ENDPOINT = os.environ.get("WS_EXECUTE_API_ENDPOINT") or None


def _get_active_connections(user_id: str) -> list[str]:
    response = _connections.query(
        IndexName="UserConnectionsIndex",
        KeyConditionExpression=Key("SK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("ACTIVE"),
    )
    return [item["PK"].removeprefix("CONNECTION#") for item in response.get("Items", [])]


def _get_device_token(user_id: str) -> str | None:
    for platform in ("ios", "android"):
        response = _users.get_item(Key={"PK": f"USER#{user_id}", "SK": f"DEVICE_TOKEN#{platform}"})
        token = response.get("Item", {}).get("expo_token")
        if token:
            return token
    return None


def _post_to_connection(connection_id: str, data: dict) -> bool:
    client = boto3.client(
        "apigatewaymanagementapi",
        endpoint_url=_WS_EXECUTE_API_ENDPOINT,
        region_name=os.environ.get("AWS_REGION", "eu-west-3"),
        aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
        aws_secret_access_key=os.environ.get(
            "AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"
        ),
    )
    try:
        client.post_to_connection(
            ConnectionId=connection_id,
            Data=json.dumps(data).encode(),
        )
        return True
    except ClientError as exc:
        if exc.response["Error"]["Code"] in ("GoneException", "410"):
            return False
        raise


def _send_push(expo_token: str, data: dict) -> str | None:
    payload = json.dumps({
        "to": expo_token,
        "title": "Your Daily Digest",
        "body": "Your bubble newsletter is ready",
        "data": data,
        "sound": "default",
    }).encode()
    request = urllib.request.Request(
        "https://exp.host/--/api/v2/push/send",
        data=payload,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=10) as response:  # nosec B310
        return json.loads(response.read()).get("data", {}).get("id")


def _dispatch_newsletter(user_id: str, newsletter_id: str) -> None:
    ts = int(time.time() * 1000)
    data = {"type": "NEWSLETTER", "reference_id": newsletter_id}

    receipt_id = None
    delivered_via_websocket = False

    connections = _get_active_connections(user_id)
    if connections:
        delivered_via_websocket = _post_to_connection(connections[0], data)

    if not delivered_via_websocket:
        expo_token = _get_device_token(user_id)
        if expo_token:
            try:
                receipt_id = _send_push(expo_token, data)
            except Exception:
                receipt_id = None

    notif: dict[str, object] = {
        "PK": f"USER#{user_id}",
        "SK": f"NOTIF#{ts}",
        "type": "NEWSLETTER",
        "reference_id": newsletter_id,
    }
    if receipt_id:
        notif["receipt_id"] = receipt_id
        notif["delivery_verified"] = False

    _notifications.put_item(Item=notif)


def lambda_handler(event: dict, context: object) -> dict:
    while True:
        response = _sqs.receive_message(
            QueueUrl=_NEWSLETTER_QUEUE_URL,
            MaxNumberOfMessages=10,
            WaitTimeSeconds=1,
        )
        messages = response.get("Messages", [])
        if not messages:
            break

        for message in messages:
            try:
                body = json.loads(message["Body"])
                user_id = body.get("user_id")
                newsletter_id = body.get("newsletter_id")
                if not user_id or not newsletter_id:
                    continue
                _dispatch_newsletter(user_id, newsletter_id)
            except Exception:
                logger.exception("Failed to dispatch newsletter message")
            finally:
                _sqs.delete_message(
                    QueueUrl=_NEWSLETTER_QUEUE_URL,
                    ReceiptHandle=message["ReceiptHandle"],
                )

    return {"statusCode": 200}
