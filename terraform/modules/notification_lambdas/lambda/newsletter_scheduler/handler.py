"""newsletter_scheduler Lambda handler.

Triggered by EventBridge cron at 8:25am UTC daily.

Flow:
1. Query Users table via SKIndex GSI for all items with SK="NEWSLETTER_SELECTION".
2. For each subscribed user, iterate their `friends` list.
3. Query Events table via CreatorTimeIndex GSI for each friend's events in the
   past 24-hour window.
4. If any events were found, publish one SQS message to newsletter-queue:
   {"user_id": user_id, "newsletter_items": [event_items...]}.
"""

import datetime
import json
import os

import boto3
from boto3.dynamodb.conditions import Key

# ---------------------------------------------------------------------------
# Boto3 client setup — evaluated at module import time so moto can patch them
# ---------------------------------------------------------------------------

_kwargs = dict(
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

_dynamodb = boto3.resource("dynamodb", **_kwargs)
_sqs = boto3.client("sqs", **_sqs_kwargs)
_users = _dynamodb.Table(os.environ.get("USERS_TABLE", "Users"))
_events = _dynamodb.Table(os.environ.get("EVENTS_TABLE", "Events"))
_NEWSLETTER_QUEUE_URL = os.environ.get("NEWSLETTER_QUEUE_URL", "")


# ---------------------------------------------------------------------------
# Handler
# ---------------------------------------------------------------------------

def lambda_handler(event, context):
    """Entry point invoked by EventBridge cron."""
    now = datetime.datetime.utcnow()
    yesterday = now - datetime.timedelta(hours=24)
    window_start = yesterday.strftime("%Y-%m-%dT%H:%M:%SZ")
    window_end = now.strftime("%Y-%m-%dT%H:%M:%SZ")

    # 1. Fetch all newsletter subscribers
    resp = _users.query(
        IndexName="SKIndex",
        KeyConditionExpression=Key("SK").eq("NEWSLETTER_SELECTION"),
    )
    subscribed_users = resp.get("Items", [])

    for user_item in subscribed_users:
        user_id = user_item["PK"].removeprefix("USER#")
        friend_ids = user_item.get("friends", [])

        # 2. Collect recent events from each friend
        newsletter_items = []
        for friend_id in friend_ids:
            events_resp = _events.query(
                IndexName="CreatorTimeIndex",
                KeyConditionExpression=(
                    Key("creator_id").eq(friend_id)
                    & Key("start_time").between(window_start, window_end)
                ),
            )
            newsletter_items.extend(events_resp.get("Items", []))

        # 3. Skip users with nothing to report
        if not newsletter_items:
            continue

        # 4. Publish to SQS
        _sqs.send_message(
            QueueUrl=_NEWSLETTER_QUEUE_URL,
            MessageBody=json.dumps(
                {"user_id": user_id, "newsletter_items": newsletter_items},
                default=str,
            ),
        )

    return {"statusCode": 200}
