                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        """newsletter_scheduler Lambda handler.

The handler builds daily newsletter snapshots from profile records, accepted
friend links, recent daily posts, and recent events. It persists each snapshot
in the Newsletters table and enqueues only {user_id, newsletter_id} for the
dispatcher.
"""

import json
import logging
import os
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

import boto3
from boto3.dynamodb.conditions import Attr, Key

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)


def _utc_iso_z(value: datetime) -> str:
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _decimal_to_native(value: Any) -> Any:
    if isinstance(value, Decimal):
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, dict):
        return {key: _decimal_to_native(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_decimal_to_native(item) for item in value]
    return value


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
_users = _dynamodb.Table(os.environ.get("USERS_TABLE", "Users"))
_social_graph = _dynamodb.Table(os.environ.get("SOCIAL_GRAPH_TABLE", "SocialGraph"))
_daily_posts = _dynamodb.Table(os.environ.get("DAILY_POSTS_TABLE", "DailyPosts"))
_events = _dynamodb.Table(os.environ.get("EVENTS_TABLE", "Events"))
_newsletters = _dynamodb.Table(os.environ.get("NEWSLETTERS_TABLE", "Newsletters"))
_NEWSLETTER_QUEUE_URL = os.environ.get("NEWSLETTER_QUEUE_URL", "")


def _get_profile(user_id: str) -> dict[str, Any]:
    try:
        response = _users.get_item(Key={"PK": f"USER#{user_id}", "SK": "PROFILE"})
    except Exception as exc:
        logger.warning("Failed to load profile for %s: %s", user_id, exc)
        return {}
    return response.get("Item") or {}


def _get_user_timezone(user_id: str) -> str:
    profile = _get_profile(user_id)
    timezone_name = profile.get("timezone") or "UTC"
    try:
        ZoneInfo(timezone_name)
        return timezone_name
    except Exception:
        return "UTC"


def _enumerate_users() -> list[dict[str, Any]]:
    response = _users.query(
        IndexName="SKIndex",
        KeyConditionExpression=Key("SK").eq("PROFILE"),
    )
    return response.get("Items", [])


def _resolve_friend_ids(user_id: str) -> list[str]:
    response = _social_graph.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS"),
    )
    friend_ids: list[str] = []
    for item in response.get("Items", []):
        sk = item.get("SK", "")
        if sk.startswith("FRIEND#"):
            friend_ids.append(sk.removeprefix("FRIEND#"))
    return friend_ids


def _latest_daily_post(friend_id: str, window_start: datetime, window_end: datetime) -> dict[str, Any] | None:
    try:
        response = _daily_posts.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{friend_id}") & Key("SK").begins_with("POST#"),
        )
    except Exception as exc:
        logger.warning("Failed to query daily posts for %s: %s", friend_id, exc)
        return None

    candidates: list[dict[str, Any]] = []
    window_start_iso = window_start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    window_end_iso = window_end.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    now_ts = int(window_end.timestamp())
    for item in response.get("Items", []):
        created_at = item.get("created_at")
        expires_at = int(item.get("expires_at", 0))
        if not created_at:
            continue
        if created_at < window_start_iso or created_at > window_end_iso:
            continue
        if expires_at <= now_ts:
            continue
        candidates.append(item)

    if not candidates:
        return None

    candidates.sort(key=lambda entry: entry.get("created_at", ""), reverse=True)
    return candidates[0]


def _recent_events(friend_id: str, window_start: datetime, window_end: datetime) -> list[dict[str, Any]]:
    window_start_iso = window_start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    window_end_iso = window_end.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        response = _events.query(
            IndexName="CreatedByTimeIndex",
            KeyConditionExpression=Key("created_by").eq(friend_id),
            FilterExpression=Attr("created_at").between(window_start_iso, window_end_iso),
        )
    except Exception as exc:
        logger.warning("Failed to query events for %s: %s", friend_id, exc)
        return []

    return response.get("Items", [])


def _build_friend_profile(friend_id: str) -> dict[str, Any]:
    profile = _get_profile(friend_id)
    return {
        "friend_id": friend_id,
        "friend_name": profile.get("username")
        or f"{(profile.get('first_name') or '').strip()} {(profile.get('last_name') or '').strip()}".strip()
        or friend_id,
        "friend_avatar_url": profile.get("profile_picture_url") or profile.get("avatar_url"),
    }


def _compile_newsletter_for_user(user_id: str) -> str | None:
    timezone_name = _get_user_timezone(user_id)
    user_timezone = ZoneInfo(timezone_name)
    now_utc = datetime.now(timezone.utc)
    now_local = now_utc.astimezone(user_timezone)
    window_start = now_local - timedelta(hours=24)
    window_end = now_local
    date = now_local.strftime("%Y-%m-%d")
    newsletter_id = f"NEWSLETTER#{user_id}#{date}"

    friend_ids = _resolve_friend_ids(user_id)
    items: list[dict[str, Any]] = []
    total_posts = 0
    total_events = 0

    for friend_id in friend_ids:
        friend_profile = _build_friend_profile(friend_id)
        daily_post = _latest_daily_post(friend_id, window_start, window_end)
        events = _recent_events(friend_id, window_start, window_end)
        if not daily_post and not events:
            continue

        post_payload = None
        if daily_post:
            post_payload = {
                "content_id": daily_post.get("content_id") or daily_post.get("post_id") or daily_post.get("SK", "").removeprefix("POST#"),
                "post_text": daily_post.get("post_text") or daily_post.get("post") or "",
                "image_url": daily_post.get("image_url") or daily_post.get("media_url"),
                "created_at": daily_post.get("created_at"),
                "likes_count": int(daily_post.get("likes_count", 0) or 0),
            }
            total_posts += 1

        event_payloads = []
        for event in events:
            event_payloads.append(
                {
                    "event_id": event.get("event_id") or event.get("PK", "").removeprefix("EVENT#"),
                    "title": event.get("title") or "",
                    "description": event.get("description"),
                    "location_lat": event.get("location_lat"),
                    "location_lon": event.get("location_lon"),
                    "location_name": event.get("location_name"),
                    "event_type": event.get("event_type") or event.get("scope") or "SPONTANEOUS",
                    "start_time": event.get("start_time") or "",
                    "end_time": event.get("end_time"),
                    "cover_image_url": event.get("cover_image_url"),
                    "attendees_count": len(event.get("attendees", []) or []),
                }
            )
        total_events += len(event_payloads)

        activity_score = (3 if post_payload else 0) + len(event_payloads)
        items.append(
            {
                **friend_profile,
                "daily_post": post_payload,
                "events": event_payloads,
                "activity_score": activity_score,
            }
        )

    if not items:
        return None

    items.sort(
        key=lambda entry: (
            -entry["activity_score"],
            str(entry.get("friend_name", "")).lower(),
            entry.get("friend_id", ""),
        )
    )

    snapshot = {
        "PK": f"USER#{user_id}",
        "SK": f"DATE#{date}",
        "newsletter_id": newsletter_id,
        "user_id": user_id,
        "date": date,
        "generated_at_utc": _utc_iso_z(now_utc),
        "user_local_time": now_local.strftime("%H:%M"),
        "items": items,
        "friends_data": items,
        "metadata": {
            "total_friends_featured": len(items),
            "total_posts": total_posts,
            "total_events": total_events,
            "ttl_days": 2,
        },
        "expires_at": int((now_utc + timedelta(days=2)).timestamp()),
    }

    _newsletters.put_item(Item=snapshot)
    _sqs.send_message(
        QueueUrl=_NEWSLETTER_QUEUE_URL,
        MessageBody=json.dumps({"user_id": user_id, "newsletter_id": newsletter_id}, default=str),
    )
    return newsletter_id


def lambda_handler(event: dict, context: object) -> dict:
    """Entry point invoked by EventBridge cron."""
    for user_item in _enumerate_users():
        user_id = user_item.get("user_id") or user_item.get("PK", "").removeprefix("USER#")
        if not user_id:
            continue
        try:
            _compile_newsletter_for_user(user_id)
        except Exception as exc:
            logger.warning("Failed to compile newsletter for %s: %s", user_id, exc)
    return {"statusCode": 200}
