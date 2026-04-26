"""Device token Lambda handler.

Stores an Expo push token for a user/platform pair in DynamoDB.

Route: POST /user/device-token (Cognito-authorised REST via API Gateway)

Environment variables:
    USERS_TABLE         DynamoDB table name (default: "Users")
    DYNAMODB_ENDPOINT   Optional endpoint override (LocalStack / testing)
    AWS_REGION          AWS region (default: "eu-west-3")
    AWS_ACCESS_KEY_ID   AWS credentials
    AWS_SECRET_ACCESS_KEY
"""

import json
import os
import time

import boto3

_dynamodb = boto3.resource(
    "dynamodb",
    endpoint_url=os.environ.get("DYNAMODB_ENDPOINT") or None,
    region_name=os.environ.get("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.environ.get(
        "AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"
    ),
)
_users = _dynamodb.Table(os.environ.get("USERS_TABLE", "Users"))


def _resolve_app_user_id(claims: dict) -> str:
    return claims.get("sub", "")


def lambda_handler(event, context):
    """Handle POST /user/device-token.

    Extracts user_id from Cognito claims, validates the request body,
    and writes a DEVICE_TOKEN record to the Users table.

    Returns:
        dict: API Gateway proxy response with statusCode and body.
    """
    claims = (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("claims", {})
    )
    user_id = _resolve_app_user_id(claims)

    # Parse body
    try:
        body = json.loads(event.get("body") or "{}")
    except (json.JSONDecodeError, TypeError):
        return {"statusCode": 400, "body": json.dumps({"error": "Invalid JSON"})}

    expo_token = body.get("expo_token")
    platform = body.get("platform")

    # Validate required fields
    if not expo_token or not platform:
        return {
            "statusCode": 400,
            "body": json.dumps({"error": "expo_token and platform required"}),
        }

    # Validate platform value
    if platform not in ("ios", "android"):
        return {
            "statusCode": 400,
            "body": json.dumps({"error": "platform must be ios or android"}),
        }

    # Write to DynamoDB (upsert — put_item overwrites any existing record)
    _users.put_item(
        Item={
            "PK": f"USER#{user_id}",
            "SK": f"DEVICE_TOKEN#{platform}",
            "expo_token": expo_token,
            "registered_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
    )

    return {"statusCode": 200, "body": json.dumps({"ok": True})}
