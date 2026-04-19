"""WebSocket connection handler Lambda.

Manages the two-phase Connections DynamoDB table lifecycle:
  $connect   — validates a PENDING session token and promotes it to ACTIVE.
  $disconnect — deletes the CONNECTION record.
  $default   — heartbeat: extends the TTL on the active CONNECTION record.
"""

import json
import os
import time

import boto3
from boto3.dynamodb.conditions import Key

# ---------------------------------------------------------------------------
# Module-level AWS setup (read once at cold start)
# ---------------------------------------------------------------------------

_dynamodb = boto3.resource(
    "dynamodb",
    endpoint_url=os.environ.get("DYNAMODB_ENDPOINT") or None,
    region_name=os.environ.get("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.environ.get("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)
_connections = _dynamodb.Table(os.environ.get("CONNECTIONS_TABLE", "Connections"))


# ---------------------------------------------------------------------------
# Route handlers
# ---------------------------------------------------------------------------


def _handle_connect(event: dict) -> dict:
    """Validate a PENDING session token and promote it to an ACTIVE connection."""
    query_params = event.get("queryStringParameters") or {}
    token = query_params.get("token")
    connection_id = event["requestContext"]["connectionId"]

    if not token:
        return {"statusCode": 401, "body": "Missing token"}

    # Look up the session record
    resp = _connections.query(
        KeyConditionExpression=Key("PK").eq(f"SESSION#{token}")
    )
    items = resp.get("Items", [])

    if not items:
        return {"statusCode": 401, "body": "Invalid or expired token"}

    record = items[0]

    if record.get("status") != "PENDING":
        return {"statusCode": 401, "body": "Token already used"}

    if int(record.get("ttl", 0)) < int(time.time()):
        return {"statusCode": 401, "body": "Token expired"}

    user_sk = record["SK"]

    # Promote: write CONNECTION record
    _connections.put_item(
        Item={
            "PK": f"CONNECTION#{connection_id}",
            "SK": user_sk,
            "status": "ACTIVE",
            "ttl": int(time.time()) + 1800,
        }
    )

    # Consume: delete SESSION record
    _connections.delete_item(Key={"PK": f"SESSION#{token}", "SK": user_sk})

    return {"statusCode": 200}


def _handle_disconnect(event: dict) -> dict:
    """Delete all records for the disconnecting connection."""
    connection_id = event["requestContext"]["connectionId"]

    resp = _connections.query(
        KeyConditionExpression=Key("PK").eq(f"CONNECTION#{connection_id}")
    )
    for item in resp.get("Items", []):
        _connections.delete_item(Key={"PK": item["PK"], "SK": item["SK"]})

    return {"statusCode": 200}


def _handle_heartbeat(event: dict) -> dict:
    """Extend the TTL on the active connection record."""
    connection_id = event["requestContext"]["connectionId"]
    new_ttl = int(time.time()) + 1800

    resp = _connections.query(
        KeyConditionExpression=Key("PK").eq(f"CONNECTION#{connection_id}")
    )
    for item in resp.get("Items", []):
        _connections.update_item(
            Key={"PK": item["PK"], "SK": item["SK"]},
            UpdateExpression="SET #t = :ttl",
            ExpressionAttributeNames={"#t": "ttl"},
            ExpressionAttributeValues={":ttl": new_ttl},
        )

    return {"statusCode": 200}


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------


def lambda_handler(event: dict, context) -> dict:
    """Dispatch on API Gateway WebSocket routeKey."""
    route = event["requestContext"]["routeKey"]

    if route == "$connect":
        return _handle_connect(event)
    if route == "$disconnect":
        return _handle_disconnect(event)
    # $default and any other routes treated as heartbeat
    return _handle_heartbeat(event)
