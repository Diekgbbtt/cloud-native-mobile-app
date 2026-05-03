"""notification_query_lambda/handler.py

Handles GET /bff/load and GET /notification/list (Cognito-authorised REST routes).

Responsibilities:
1. Extract user_id from Cognito claims (sub).
2. Generate a UUID session token.
3. Write a PENDING session record to Connections (TTL = now + 60 s).
4. Query the Notifications table for the user's existing notifications.
5. Return JSON with ws_url, session_token, and notifications list.
"""

import json
import os
import time
import uuid

import boto3
from boto3.dynamodb.conditions import Key
from boto3.dynamodb.conditions import Attr

# ---------------------------------------------------------------------------
# Module-level configuration (read once at cold-start)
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


def _resolve_app_user_id(claims: dict) -> str:
    """Resolve canonical app user_id.

    For Google-backed users, Cognito `sub` may differ from the profile id. If
    email is present in claims, resolve against Users PROFILE items by email.
    Fallback to Cognito sub when not found.
    """
    cognito_sub = claims.get("sub", "")
    email = (claims.get("email") or "").strip().lower()
    if not email:
        return cognito_sub

    scan_kwargs = {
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


# ---------------------------------------------------------------------------
# Handler
# ---------------------------------------------------------------------------


def lambda_handler(event, context):
    """Entry point for both GET /bff/load and GET /notification/list.

    Args:
        event: API Gateway proxy event dict.
        context: Lambda context object (unused).

    Returns:
        API Gateway-compatible response dict with statusCode, headers, and body.
    """
    claims = (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("claims", {})
    )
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

    resp = _notifications.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}")
    )
    notifications = resp.get("Items", [])

    body = json.dumps(
        {
            "ws_url": _WS_URL,
            "session_token": token,
            "notifications": notifications,
        },
        default=str,
    )

    return {
        "statusCode": 200,
        "headers": {"Content-Type": "application/json"},
        "body": body,
    }
