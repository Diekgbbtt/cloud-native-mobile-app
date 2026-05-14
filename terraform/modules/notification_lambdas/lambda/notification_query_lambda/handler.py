"""notification_query_lambda/handler.py

Routes:
  GET  /bff/load               — session token + initial notification list
  GET  /notification/list      — alias for /bff/load (no session write)
  GET  /notification/unread-count — count of unread FRIEND_REQUEST / EVENT_PING
  POST /notification/mark-read    — bulk-set is_read=True for the caller
"""

import json
import os
import time
import uuid

import boto3
from boto3.dynamodb.conditions import Attr, Key

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

_CONNECTIONS_TABLE = os.environ.get("CONNECTIONS_TABLE", "Connections")
_NOTIFICATIONS_TABLE = os.environ.get("NOTIFICATIONS_TABLE", "Notifications")
_USERS_TABLE = os.environ.get("USERS_TABLE", "Users")
_DYNAMODB_ENDPOINT = os.environ.get("DYNAMODB_ENDPOINT") or None
_AWS_REGION = os.environ.get("AWS_REGION", "eu-west-3")
_WS_URL = os.environ.get("WS_URL", "")

_dynamodb = boto3.resource(
    "dynamodb",
    region_name=_AWS_REGION,
    endpoint_url=_DYNAMODB_ENDPOINT,
)
_connections = _dynamodb.Table(_CONNECTIONS_TABLE)
_notifications = _dynamodb.Table(_NOTIFICATIONS_TABLE)
_users = _dynamodb.Table(_USERS_TABLE)

ALLOWED_TYPES = ["FRIEND_REQUEST", "EVENT_PING"]

_OK_HEADERS = {"Content-Type": "application/json"}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _resolve_app_user_id(claims: dict) -> str:
    """Resolve canonical app user_id from Cognito claims."""
    cognito_sub = claims.get("sub", "")
    email = (claims.get("email") or "").strip().lower()
    if not email:
        return cognito_sub

    scan_kwargs: dict = {
        "FilterExpression": Attr("SK").eq("PROFILE") & Attr("email").eq(email),
    }
    while True:
        resp = _users.scan(**scan_kwargs)
        items = resp.get("Items", [])
        if items:
            profile = items[0]
            profile_user_id = profile.get("user_id")
            if profile_user_id:
                return profile_user_id
            pk = profile.get("PK", "")
            if pk.startswith("USER#"):
                return pk.replace("USER#", "", 1)
            return cognito_sub
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        scan_kwargs["ExclusiveStartKey"] = last_key
    return cognito_sub


def _query_all_notifications(user_id: str, filter_expr=None) -> list:
    """Query all notification items for a user, handling DynamoDB pagination."""
    kwargs: dict = {"KeyConditionExpression": Key("PK").eq(f"USER#{user_id}")}
    if filter_expr is not None:
        kwargs["FilterExpression"] = filter_expr
    items = []
    while True:
        resp = _notifications.query(**kwargs)
        items.extend(resp.get("Items", []))
        if not resp.get("LastEvaluatedKey"):
            break
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
    return items


def _claims_from(event: dict) -> dict:
    return (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("claims", {})
    )


# ---------------------------------------------------------------------------
# Route handlers
# ---------------------------------------------------------------------------


def _handle_bff_load(event: dict) -> dict:
    """Write a PENDING session and return filtered notifications + WS URL."""
    claims = _claims_from(event)
    user_id = _resolve_app_user_id(claims)

    token = str(uuid.uuid4())
    ttl = int(time.time()) + 60

    _connections.put_item(
        Item={
            "PK": f"SESSION#{token}",
            "SK": f"USER#{user_id}",
            "status": "PENDING",
            "ttl": ttl,
        }
    )

    notifications = _query_all_notifications(
        user_id,
        filter_expr=Attr("type").is_in(ALLOWED_TYPES),
    )

    return {
        "statusCode": 200,
        "headers": _OK_HEADERS,
        "body": json.dumps(
            {
                "ws_url": _WS_URL,
                "session_token": token,
                "notifications": notifications,
            },
            default=str,
        ),
    }


def _handle_unread_count(event: dict) -> dict:
    """Return count of unread FRIEND_REQUEST / EVENT_PING notifications."""
    claims = _claims_from(event)
    user_id = _resolve_app_user_id(claims)

    unread_filter = (
        Attr("type").is_in(ALLOWED_TYPES)
        & (Attr("is_read").eq(False) | Attr("is_read").not_exists())
    )

    # Use paginated COUNT queries for efficiency
    count = 0
    kwargs: dict = {
        "KeyConditionExpression": Key("PK").eq(f"USER#{user_id}"),
        "FilterExpression": unread_filter,
        "Select": "COUNT",
    }
    while True:
        resp = _notifications.query(**kwargs)
        count += resp.get("Count", 0)
        if not resp.get("LastEvaluatedKey"):
            break
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]

    return {
        "statusCode": 200,
        "headers": _OK_HEADERS,
        "body": json.dumps({"unread_count": count}),
    }


def _handle_delete(event: dict) -> dict:
    """Delete a single notification by SK for the calling user."""
    claims = _claims_from(event)
    user_id = _resolve_app_user_id(claims)

    try:
        body = json.loads(event.get("body") or "{}")
    except (json.JSONDecodeError, TypeError):
        return {
            "statusCode": 400,
            "headers": _OK_HEADERS,
            "body": json.dumps({"error": "invalid JSON body"}),
        }

    sk = body.get("sk")
    if not sk:
        return {
            "statusCode": 400,
            "headers": _OK_HEADERS,
            "body": json.dumps({"error": "sk is required"}),
        }

    _notifications.delete_item(Key={"PK": f"USER#{user_id}", "SK": sk})

    return {
        "statusCode": 200,
        "headers": _OK_HEADERS,
        "body": json.dumps({"deleted": sk}),
    }


def _handle_mark_read(event: dict) -> dict:
    """Bulk-set is_read=True on all notifications for the caller."""
    claims = _claims_from(event)
    user_id = _resolve_app_user_id(claims)

    # Fetch only the SK column of unread items to minimise read cost
    kwargs: dict = {
        "KeyConditionExpression": Key("PK").eq(f"USER#{user_id}"),
        "FilterExpression": (Attr("is_read").eq(False) | Attr("is_read").not_exists()),
        "ProjectionExpression": "SK",
    }
    sks: list[str] = []
    while True:
        resp = _notifications.query(**kwargs)
        sks.extend(item["SK"] for item in resp.get("Items", []))
        if not resp.get("LastEvaluatedKey"):
            break
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]

    for sk in sks:
        _notifications.update_item(
            Key={"PK": f"USER#{user_id}", "SK": sk},
            UpdateExpression="SET is_read = :t",
            ExpressionAttributeValues={":t": True},
        )

    return {
        "statusCode": 200,
        "headers": _OK_HEADERS,
        "body": json.dumps({"updated": len(sks)}),
    }


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------


def lambda_handler(event, context):
    path: str = event.get("path") or event.get("rawPath") or ""
    method: str = (
        event.get("httpMethod")
        or event.get("requestContext", {}).get("http", {}).get("method", "")
    ).upper()

    if method == "GET" and path.endswith("/unread-count"):
        return _handle_unread_count(event)

    if method == "POST" and path.endswith("/mark-read"):
        return _handle_mark_read(event)

    if method == "POST" and path.endswith("/notification/delete"):
        return _handle_delete(event)

    # Default: BFF load (handles both /bff/load and /notification/list)
    return _handle_bff_load(event)
