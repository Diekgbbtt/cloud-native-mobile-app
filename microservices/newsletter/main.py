import os
import logging
import json
from datetime import datetime, timezone, timedelta
from typing import Optional, Union
from decimal import Decimal
from zoneinfo import ZoneInfo, available_timezones

from fastapi import FastAPI, APIRouter, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from boto3.dynamodb.conditions import Key, Attr

from dynamo import (
    users_table,
    social_graph_table,
    content_table,
    events_table,
    newsletters_table,
)
from notifications_stub import trigger_newsletter_notification, log_newsletter_notification_attempt

# ---------------------------------------------------------
# JSON Encoder - Handle DynamoDB Decimal Types
# ---------------------------------------------------------

class DecimalEncoder(json.JSONEncoder):
    """Custom JSON encoder for Decimal types returned by DynamoDB."""
    def default(self, obj):
        if isinstance(obj, Decimal):
            # Convert to int if whole number, else float
            if obj % 1 == 0:
                return int(obj)
            return float(obj)
        return super().default(obj)


def decimal_to_native(obj):
    """Recursively convert Decimal objects to native Python types."""
    if isinstance(obj, Decimal):
        return int(obj) if obj % 1 == 0 else float(obj)
    elif isinstance(obj, dict):
        return {k: decimal_to_native(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [decimal_to_native(item) for item in obj]
    return obj


# ---------------------------------------------------------
# Logging
# ---------------------------------------------------------

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)

# ---------------------------------------------------------
# Pydantic Models - Data Contract
# ---------------------------------------------------------


class DailyPostData(BaseModel):
    """Daily post from a friend"""
    content_id: str
    post_text: str
    image_url: Optional[str] = None
    created_at: str
    likes_count: int = 0


class EventData(BaseModel):
    """Event data for newsletter"""
    event_id: str
    title: str
    description: Optional[str] = None
    location_lat: float
    location_lon: float
    location_name: Optional[str] = None
    event_type: str  # "SPONTANEOUS", "PLANNED", "SCHEDULED"
    start_time: str
    end_time: Optional[str] = None
    cover_image_url: Optional[str] = None
    attendees_count: int = 0


class FriendNewsletterData(BaseModel):
    """Newsletter data compiled for a single friend"""
    friend_id: str
    friend_name: str
    friend_avatar_url: Optional[str] = None
    daily_post: Optional[DailyPostData] = None
    events: list[EventData] = Field(default_factory=list)


class NewsletterMetadata(BaseModel):
    """Metadata about the compiled newsletter"""
    total_friends_featured: int
    total_posts: int
    total_events: int
    caching_ttl_days: int = 30


class MorningNewsletterPayload(BaseModel):
    """Complete morning newsletter data contract"""
    newsletter_id: str
    user_id: str
    date: str  # YYYY-MM-DD
    generated_at_utc: str  # ISO 8601 UTC timestamp
    user_local_time: str  # HH:MM format
    friends_data: list[FriendNewsletterData] = Field(default_factory=list)
    metadata: NewsletterMetadata


class NewsletterSelectionRequest(BaseModel):
    """Store user's preferred friends for newsletter"""
    user_id: str
    friend_ids: list[str]


class NewsletterSettingsResponse(BaseModel):
    """User's newsletter preferences"""
    user_id: str
    friend_ids: list[str]
    is_enabled: bool = True
    preferred_time_utc: str = "08:30"  # Default to 8:30 AM local
    timezone: Optional[str] = None


# ---------------------------------------------------------
# Helper Functions
# ---------------------------------------------------------


def get_user_timezone(user_id: str) -> str:
    """
    Fetch user's timezone from profile (or fall back to UTC).
    
    In production, this would be stored in the Users table.
    For now, we use UTC with an offset calculation.
    """
    try:
        resp = users_table.get_item(
            Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
        )
        user_profile = resp.get("Item", {})
        # Check if timezone is stored in user profile
        if "timezone" in user_profile:
            return user_profile["timezone"]
        
        # Fall back to calculating from lat/lon via reverse geocoding (simplified)
        # For now, just use UTC
        return "UTC"
    except Exception as e:
        logger.warning(f"Failed to fetch user timezone for {user_id}: {e}")
        return "UTC"


def is_newsletter_time(user_id: str, target_hour: int = 8, target_minute: int = 30) -> tuple[bool, str]:
    """
    Check if current time in user's timezone is past 08:30 AM.
    
    Returns:
        (is_past_time, user_local_time_str) - boolean and HH:MM format time
    """
    timezone_str = get_user_timezone(user_id)
    
    try:
        if timezone_str not in available_timezones():
            timezone_str = "UTC"
        
        tz = ZoneInfo(timezone_str)
    except Exception:
        logger.warning(f"Invalid timezone {timezone_str}, falling back to UTC")
        tz = ZoneInfo("UTC")
    
    now_utc = datetime.now(timezone.utc)
    now_local = now_utc.astimezone(tz)
    
    target_time = now_local.replace(hour=target_hour, minute=target_minute, second=0, microsecond=0)
    is_past = now_local >= target_time
    
    local_time_str = now_local.strftime("%H:%M")
    
    return is_past, local_time_str


def get_top_friends(user_id: str, limit: int = 15) -> list[str]:
    """
    Get up to `limit` friends from user's social graph.
    In production, this could prioritize "close friends" or by interaction frequency.
    """
    try:
        resp = social_graph_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
            Limit=limit
        )
        items = resp.get("Items", [])
        friend_ids = [item.get("SK", "").replace("FRIEND#", "") for item in items if "FRIEND#" in item.get("SK", "")]
        return friend_ids
    except Exception as e:
        logger.error(f"Failed to fetch friends for user {user_id}: {e}")
        return []


def get_friend_posts_24h(friend_id: str) -> Optional[DailyPostData]:
    """
    Fetch the most recent daily post from a friend within the last 24 hours.
    
    Query: PK = USER#{friend_id}, SK begins with CONTENT#
    Filter by created_at >= now - 24 hours
    Return the most recent one (assumes SK is sortable by time)
    """
    try:
        utc_now = datetime.now(timezone.utc)
        cutoff_time = utc_now - timedelta(hours=24)
        cutoff_iso = cutoff_time.isoformat()
        
        resp = content_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{friend_id}") & Key("SK").begins_with("CONTENT#"),
            FilterExpression=Attr("created_at").gte(cutoff_iso),
            ScanIndexForward=False,  # Most recent first
            Limit=1
        )
        
        items = resp.get("Items", [])
        if not items:
            return None
        
        post = items[0]
        return DailyPostData(
            content_id=post.get("SK", "").replace("CONTENT#", ""),
            post_text=post.get("text", ""),
            image_url=post.get("image_url"),
            created_at=post.get("created_at", ""),
            likes_count=int(post.get("likes_count", 0))
        )
    except Exception as e:
        logger.warning(f"Failed to fetch posts for friend {friend_id}: {e}")
        return None


def get_friend_events_24h(friend_id: str) -> list[EventData]:
    """
    Fetch all events created by or involving a friend in the last 24 hours.
    
    Query: All events where created_by = friend_id or friend_id in attendees
    Try: CreatedByIndex GSI first, fall back to scan if unavailable
    """
    try:
        utc_now = datetime.now(timezone.utc)
        cutoff_time = utc_now - timedelta(hours=24)
        cutoff_iso = cutoff_time.isoformat()
        
        # FIX #3: Use proper try/except for GSI query instead of hasattr check
        # hasattr() doesn't work on boto3 Table objects
        resp = None
        try:
            resp = events_table.query(
                IndexName="CreatedByIndex",
                KeyConditionExpression=Key("created_by").eq(friend_id),
                FilterExpression=Attr("created_at").gte(cutoff_iso),  # FIX #4: Use created_at, not start_time
                ScanIndexForward=False
            )
            logger.debug(f"Events query used GSI for friend {friend_id}")
        except Exception as gsi_error:
            logger.debug(f"GSI query failed for {friend_id}, falling back to scan: {gsi_error}")
            resp = None
        
        # Fallback: Scan and filter (less efficient but works)
        if not resp or "Items" not in resp:
            resp = events_table.scan(
                FilterExpression=Attr("created_by").eq(friend_id) & Attr("created_at").gte(cutoff_iso)  # FIX #4: Use created_at
            )
        
        items = resp.get("Items", [])
        events = []
        
        for event_item in items:
            events.append(EventData(
                event_id=event_item.get("PK", "").replace("EVENT#", ""),
                title=event_item.get("title", "Untitled Event"),
                description=event_item.get("description"),
                location_lat=float(event_item.get("location_lat", 0)),
                location_lon=float(event_item.get("location_lon", 0)),
                location_name=event_item.get("location_name"),
                event_type=event_item.get("event_type", "SPONTANEOUS"),
                start_time=event_item.get("start_time", ""),
                end_time=event_item.get("end_time"),
                cover_image_url=event_item.get("cover_image_url"),
                attendees_count=len(event_item.get("attendees", [])) if isinstance(event_item.get("attendees"), list) else 0
            ))
        
        return events
    except Exception as e:
        logger.warning(f"Failed to fetch events for friend {friend_id}: {e}")
        return []


def get_friend_profile(friend_id: str) -> dict:
    """Fetch friend's basic profile info (name, avatar)"""
    try:
        resp = users_table.get_item(
            Key={"PK": f"USER#{friend_id}", "SK": "PROFILE"}
        )
        return resp.get("Item", {"user_id": friend_id, "username": "Unknown"})
    except Exception as e:
        logger.warning(f"Failed to fetch profile for friend {friend_id}: {e}")
        return {"user_id": friend_id, "username": "Unknown"}


def compile_morning_newsletter(user_id: str) -> MorningNewsletterPayload:
    """
    Main aggregation logic: Compile a morning newsletter for a user.
    
    Steps:
    1. Get up to 15 friends from SocialGraph
    2. For each friend: fetch last 24h posts and events
    3. Bundle into MorningNewsletterPayload
    4. Store in Newsletters table with today's date
    5. Trigger notification (non-blocking)
    """
    utc_now = datetime.now(timezone.utc)
    is_past, local_time = is_newsletter_time(user_id)
    
    # FIX #2: Use LOCAL date in cache key, not UTC date
    timezone_str = get_user_timezone(user_id)
    try:
        if timezone_str not in available_timezones():
            timezone_str = "UTC"
        tz = ZoneInfo(timezone_str)
    except Exception:
        tz = ZoneInfo("UTC")
    
    now_local = utc_now.astimezone(tz)
    today_date = now_local.strftime("%Y-%m-%d")  # FIXED: Use local date, not UTC
    newsletter_id = f"NEWSLETTER#{user_id}#{today_date}"
    
    logger.info(f"Compiling newsletter for {user_id}, is_past_time={is_past}")
    
    # Fetch friends
    friend_ids = get_top_friends(user_id, limit=15)
    logger.info(f"Found {len(friend_ids)} friends for {user_id}")
    
    friends_data = []
    total_posts = 0
    total_events = 0
    
    for friend_id in friend_ids:
        friend_profile = get_friend_profile(friend_id)
        daily_post = get_friend_posts_24h(friend_id)
        events = get_friend_events_24h(friend_id)
        
        if daily_post:
            total_posts += 1
        total_events += len(events)
        
        # Only include friend if they have posts or events
        if daily_post or events:
            friend_data = FriendNewsletterData(
                friend_id=friend_id,
                friend_name=friend_profile.get("username", "Friend"),
                friend_avatar_url=friend_profile.get("profile_picture_url"),
                daily_post=daily_post,
                events=events
            )
            friends_data.append(friend_data)
    
    # Create newsletter payload
    newsletter = MorningNewsletterPayload(
        newsletter_id=newsletter_id,
        user_id=user_id,
        date=today_date,
        generated_at_utc=utc_now.isoformat(),
        user_local_time=local_time,
        friends_data=friends_data,
        metadata=NewsletterMetadata(
            total_friends_featured=len(friends_data),
            total_posts=total_posts,
            total_events=total_events,
            caching_ttl_days=30
        )
    )
    
    # Store in newsletters_table for caching
    try:
        newsletters_table.put_item(
            Item={
                "PK": f"NEWSLETTER#{user_id}",
                "SK": f"DATE#{today_date}",
                "newsletter_id": newsletter_id,
                "generated_at_utc": utc_now.isoformat(),
                "user_local_time": local_time,
                "friends_data": [f.model_dump() for f in friends_data],
                "metadata": newsletter.metadata.model_dump(),
                "ttl": int((utc_now + timedelta(days=30)).timestamp())
            }
        )
        logger.info(f"Stored newsletter {newsletter_id} in DynamoDB")
    except Exception as e:
        logger.error(f"Failed to store newsletter {newsletter_id}: {e}")
        # Non-critical, continue anyway
    
    # Trigger notification (non-blocking stub call)
    try:
        trigger_newsletter_notification(user_id=user_id)
        log_newsletter_notification_attempt(user_id, "QUEUED", {
            "newsletter_id": newsletter_id,
            "friends_count": len(friends_data)
        })
    except Exception as e:
        logger.warning(f"Failed to trigger notification for {user_id}: {e}")
    
    return newsletter


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/newsletter")


@router.get("/daily", response_model=Union[MorningNewsletterPayload, dict])
def get_daily_newsletter(user_id: str) -> Union[MorningNewsletterPayload, dict]:
    """
    Return the morning newsletter for today.
    
    The newsletter is generated once per day at 08:30 AM (user's local time),
    then cached and available for the rest of the day. Subsequent requests
    return the cached version.
    
    Query Params:
        user_id (str): The user requesting their newsletter
    
    Returns:
        MorningNewsletterPayload: Cached or freshly compiled friend activity
    """
    # Get user's timezone to determine today's date in their local timezone
    timezone_str = get_user_timezone(user_id)
    try:
        if timezone_str not in available_timezones():
            timezone_str = "UTC"
        tz = ZoneInfo(timezone_str)
    except Exception:
        tz = ZoneInfo("UTC")
    
    utc_now = datetime.now(timezone.utc)
    now_local = utc_now.astimezone(tz)
    today_date = now_local.strftime("%Y-%m-%d")  # User's local date
    local_time = now_local.strftime("%H:%M")
    
    # FIRST: Check if today's newsletter is already cached
    try:
        cached_resp = newsletters_table.get_item(
            Key={"PK": f"NEWSLETTER#{user_id}", "SK": f"DATE#{today_date}"}
        )
        if cached_resp.get("Item"):
            logger.info(f"Returning cached newsletter for {user_id} on {today_date}")
            item = cached_resp["Item"]
            # FIX #1: Convert Decimal objects to native Python types
            friends_data = decimal_to_native(item.get("friends_data", []))
            metadata = decimal_to_native(item.get("metadata", {}))
            return {
                "newsletter_id": item.get("newsletter_id"),
                "user_id": user_id,
                "date": today_date,
                "generated_at_utc": item.get("generated_at_utc"),
                "user_local_time": item.get("user_local_time"),
                "friends_data": friends_data,
                "metadata": metadata
            }
    except Exception as e:
        logger.warning(f"Cache lookup failed for {user_id}: {e}")
    
    # NOT CACHED: Check if it's past 8:30 AM to generate fresh newsletter
    is_past, _ = is_newsletter_time(user_id)
    
    if not is_past:
        logger.info(f"Newsletter not ready for {user_id} (local time: {local_time})")
        return {
            "error": "Newsletter available after 08:30 AM local time",
            "user_local_time": local_time,
            "message": "Come back after 8:30 AM to view your morning newsletter"
        }
    
    # Past 8:30 AM and not cached: compile fresh newsletter
    newsletter = compile_morning_newsletter(user_id)
    return newsletter.model_dump()


@router.get("/settings", response_model=NewsletterSettingsResponse)
def get_newsletter_settings(user_id: str) -> NewsletterSettingsResponse:
    """
    Fetch user's newsletter settings and preferred friends list.
    """
    try:
        resp = users_table.get_item(
            Key={"PK": f"USER#{user_id}", "SK": "NEWSLETTER_SETTINGS"}
        )
        settings = resp.get("Item", {})
        
        return NewsletterSettingsResponse(
            user_id=user_id,
            friend_ids=settings.get("friend_ids", []),
            is_enabled=settings.get("is_enabled", True),
            preferred_time_utc=settings.get("preferred_time_utc", "08:30"),
            timezone=settings.get("timezone")
        )
    except Exception as e:
        logger.error(f"Failed to fetch settings for {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to fetch newsletter settings")


@router.post("/settings", response_model=dict)
def update_newsletter_settings(user_id: str, req: NewsletterSelectionRequest) -> dict:
    """
    Update user's newsletter preferences (preferred friends list).
    """
    try:
        users_table.put_item(
            Item={
                "PK": f"USER#{user_id}",
                "SK": "NEWSLETTER_SETTINGS",
                "friend_ids": req.friend_ids,
                "is_enabled": True,
                "preferred_time_utc": "08:30"
            }
        )
        logger.info(f"Updated newsletter settings for {user_id}: {len(req.friend_ids)} friends")
        
        return {
            "status": "success",
            "message": f"Newsletter settings updated with {len(req.friend_ids)} friends",
            "user_id": user_id
        }
    except Exception as e:
        logger.error(f"Failed to update settings for {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to update newsletter settings")


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(
    title="Newsletter Service",
    json_encoder=DecimalEncoder  # Use custom encoder for Decimal types
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router)


@app.get("/")
def root():
    return {"service": "newsletter", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/health")
def health():
    return {"ok": True}
