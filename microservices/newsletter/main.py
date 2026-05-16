import json
import logging
import os
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Optional

from boto3.dynamodb.conditions import Key
from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from _shared.metrics import LatencyMiddleware, metrics_response
from pydantic import BaseModel, Field

from dynamo import newsletters_table, users_table


logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)


class DecimalEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, Decimal):
            if obj % 1 == 0:
                return int(obj)
            return float(obj)
        return super().default(obj)


def decimal_to_native(obj):
    if isinstance(obj, Decimal):
        return int(obj) if obj % 1 == 0 else float(obj)
    if isinstance(obj, dict):
        return {key: decimal_to_native(value) for key, value in obj.items()}
    if isinstance(obj, list):
        return [decimal_to_native(item) for item in obj]
    return obj


class NewsletterDailyPost(BaseModel):
    content_id: str
    post_text: str
    image_url: Optional[str] = None
    created_at: str
    likes_count: int = 0


class NewsletterEvent(BaseModel):
    event_id: str
    title: str
    description: Optional[str] = None
    location_lat: Optional[float] = None
    location_lon: Optional[float] = None
    location_name: Optional[str] = None
    event_type: str
    start_time: str
    end_time: Optional[str] = None
    cover_image_url: Optional[str] = None
    attendees_count: int = 0


class NewsletterItem(BaseModel):
    friend_id: str
    friend_name: str
    friend_avatar_url: Optional[str] = None
    daily_post: Optional[NewsletterDailyPost] = None
    events: list[NewsletterEvent] = Field(default_factory=list)
    activity_score: int = 0


class NewsletterMetadata(BaseModel):
    total_friends_featured: int
    total_posts: int
    total_events: int
    ttl_days: int = 2


class NewsletterPayload(BaseModel):
    newsletter_id: str
    user_id: str
    date: str
    generated_at_utc: str
    user_local_time: Optional[str] = None
    items: list[NewsletterItem] = Field(default_factory=list)
    friends_data: list[NewsletterItem] = Field(default_factory=list)
    metadata: NewsletterMetadata


router = APIRouter(prefix="/newsletter")


def _get_user_profile(user_id: str) -> dict[str, Any]:
    try:
        response = users_table.get_item(Key={"PK": f"USER#{user_id}", "SK": "PROFILE"})
    except Exception as exc:
        logger.warning("Failed to load profile for %s: %s", user_id, exc)
        return {}
    return response.get("Item") or {}


def _get_user_timezone(user_id: str) -> str:
    profile = _get_user_profile(user_id)
    timezone_name = profile.get("timezone") or "UTC"
    try:
        from zoneinfo import ZoneInfo

        ZoneInfo(timezone_name)
        return timezone_name
    except Exception:
        return "UTC"


def _friend_display_name(profile: dict[str, Any], friend_id: str) -> str:
    username = profile.get("username")
    if username:
        return username

    first_name = profile.get("first_name") or ""
    last_name = profile.get("last_name") or ""
    display_name = f"{first_name} {last_name}".strip()
    return display_name or friend_id


def _friend_avatar_url(profile: dict[str, Any]) -> Optional[str]:
    return profile.get("profile_picture_url") or profile.get("avatar_url")


def _snapshot_to_payload(item: dict[str, Any]) -> dict[str, Any]:
    items = decimal_to_native(item.get("items") or item.get("friends_data") or [])
    metadata = decimal_to_native(item.get("metadata") or {})
    payload = {
        "newsletter_id": item.get("newsletter_id") or item.get("SK", "").removeprefix("DATE#"),
        "user_id": item.get("user_id") or item.get("PK", "").removeprefix("USER#"),
        "date": item.get("date") or item.get("SK", "").removeprefix("DATE#"),
        "generated_at_utc": item.get("generated_at_utc"),
        "user_local_time": item.get("user_local_time"),
        "items": items,
        "friends_data": items,
        "metadata": metadata,
    }
    return payload


def _get_latest_snapshot(user_id: str) -> Optional[dict[str, Any]]:
    """Return the most recent newsletter snapshot for *user_id*, or None if absent."""
    try:
        response = newsletters_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
            ScanIndexForward=False,
            Limit=1,
        )
    except Exception as exc:
        logger.error("Failed to query latest newsletter for %s: %s", user_id, exc)
        raise HTTPException(status_code=500, detail="Failed to load newsletter snapshot")

    items = response.get("Items", [])
    if not items:
        return None

    return items[0]


def _empty_payload(user_id: str) -> dict[str, Any]:
    """Return a minimal valid NewsletterPayload for users with no snapshot."""
    now = datetime.now(timezone.utc)
    return {
        "newsletter_id": "",
        "user_id": user_id,
        "date": now.strftime("%Y-%m-%d"),
        "generated_at_utc": now.isoformat(),
        "user_local_time": now.strftime("%H:%M"),
        "items": [],
        "friends_data": [],
        "metadata": {
            "total_friends_featured": 0,
            "total_posts": 0,
            "total_events": 0,
            "ttl_days": 2,
        },
    }


def _parse_newsletter_id(newsletter_id: str) -> Optional[tuple[str, str]]:
    if not newsletter_id or not newsletter_id.startswith("NEWSLETTER#"):
        return None

    parts = newsletter_id.split("#", 2)
    if len(parts) != 3:
        return None

    _, owner_id, date = parts
    try:
        datetime.strptime(date, "%Y-%m-%d")
    except ValueError:
        return None

    return owner_id, date


def _get_snapshot_by_id(user_id: str, newsletter_id: str) -> dict[str, Any]:
    parsed = _parse_newsletter_id(newsletter_id)
    if not parsed:
        raise HTTPException(status_code=404, detail="Newsletter snapshot not found")

    owner_id, date = parsed
    if owner_id != user_id:
        raise HTTPException(
            status_code=403,
            detail="Ownership guard: you can only access your own newsletter snapshots",
        )

    try:
        response = newsletters_table.get_item(
            Key={"PK": f"USER#{user_id}", "SK": f"DATE#{date}"}
        )
    except Exception as exc:
        logger.error("Failed to fetch newsletter %s for %s: %s", newsletter_id, user_id, exc)
        raise HTTPException(status_code=500, detail="Failed to load newsletter snapshot")

    item = response.get("Item")
    if not item:
        raise HTTPException(status_code=404, detail="Newsletter snapshot not found")

    return item


@router.get("/latest", response_model=NewsletterPayload)
def get_latest_newsletter(user_id: str) -> dict[str, Any]:
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id query parameter is required")

    snapshot = _get_latest_snapshot(user_id)
    if snapshot is None:
        return _empty_payload(user_id)
    return _snapshot_to_payload(snapshot)


@router.get("/fetch", response_model=NewsletterPayload)
def fetch_newsletter(user_id: str, newsletter_id: str) -> dict[str, Any]:
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id query parameter is required")
    if not newsletter_id:
        raise HTTPException(status_code=400, detail="newsletter_id query parameter is required")

    return _snapshot_to_payload(_get_snapshot_by_id(user_id, newsletter_id))


app = FastAPI(title="Newsletter Service", json_encoder=DecimalEncoder)

_allowed_origins = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:8081").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(LatencyMiddleware, service_name="newsletter")
app.include_router(router)


@app.get("/")
def root():
    return {"service": "newsletter", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/metrics")
def metrics():
    return metrics_response()
