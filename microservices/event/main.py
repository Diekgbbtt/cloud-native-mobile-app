import uuid
from datetime import datetime, timedelta, timezone
import json
import logging
from urllib.parse import quote

from boto3.dynamodb.conditions import Attr, Key
from fastapi import FastAPI, APIRouter, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dynamo import (
    events_table,
    users_table,
    social_graph_table,
    s3,
    sqs_client,
    event_media_bucket,
    media_public_base_url,
    events_notification_queue_url,
)

MAX_EVENTS_PER_DAY = 5
logger = logging.getLogger(__name__)


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class PingCreateRequest(BaseModel):
    user_id: str
    title: str                       # max 50 chars
    description: str | None = None  # max 50 chars
    location: str
    start_time: str                  # ISO 8601
    event_type: str                  # "SPONTANEOUS" | "LONG_PLAN"
    participant_limit: int | None = None
    visibility: str = "PRIVATE"


class EventCreateRequest(BaseModel):
    event_id: str
    scope: str
    start_time: str
    creator_user_id: str
    title: str | None = None
    description: str | None = None
    location: str | None = None
    cover_image_url: str | None = None
    participant_limit: int | None = None
    visibility: str | None = None


class RSVPRequest(BaseModel):
    user_id: str
    event_id: str
    response: str   # "ATTEND" | "MAYBE" | "DECLINE"


class DeleteEventRequest(BaseModel):
    user_id: str
    event_id: str
    scope: str
    start_time: str
    creator_user_id: str
    cover_image_url: str | None = None


class EventMediaUploadUrlRequest(BaseModel):
    event_id: str
    file_name: str
    content_type: str = "image/jpeg"


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/event")


# ---------------------------------------------------------
# Helpers
# ---------------------------------------------------------

def _get_window_start() -> datetime:
    """8:30 AM UTC — start of the current daily window."""
    now = datetime.now(timezone.utc)
    today_830 = now.replace(hour=8, minute=30, second=0, microsecond=0)
    return today_830 if now >= today_830 else today_830 - timedelta(days=1)


def _public_media_url(bucket_name: str, object_key: str) -> str:
    return f"{media_public_base_url.rstrip('/')}/{bucket_name}/{quote(object_key)}"


def _normalize_media_url(value: str | None) -> str | None:
    if not value:
        return value
    if value.startswith("s3://"):
        bucket_and_key = value.removeprefix("s3://")
        if "/" not in bucket_and_key:
            return value
        bucket_name, object_key = bucket_and_key.split("/", 1)
        return _public_media_url(bucket_name, object_key)
    return value


def _count_user_events_in_window(user_id: str, window_start: datetime) -> int:
    resp = events_table.scan(
        FilterExpression=(
            Attr("created_by").eq(user_id) &
            Attr("SK").eq("METADATA") &
            Attr("created_at").gte(window_start.isoformat())
        )
    )
    return len(resp.get("Items", []))


def _validate_text_limits(title: str, description: str | None = None):
    if len(title) > 50:
        raise HTTPException(status_code=400, detail="Title must be 50 characters or less.")
    if description and len(description) > 50:
        raise HTTPException(status_code=400, detail="Description must be 50 characters or less.")


def _validate_event_date(event_type: str, start_time: str):
    try:
        parsed_time = datetime.fromisoformat(start_time.replace("Z", "+00:00"))
        if parsed_time.tzinfo is None:
            parsed_time = parsed_time.replace(tzinfo=timezone.utc)
    except ValueError:
        raise HTTPException(status_code=400, detail="start_time must be a valid ISO 8601 date-time.")

    today = datetime.now(timezone.utc).date()
    tomorrow = today + timedelta(days=1)
    event_date = parsed_time.date()

    if event_type == "SPONTANEOUS" and event_date not in (today, tomorrow):
        raise HTTPException(status_code=400, detail="Spontaneous events must use today's date or tomorrow's date.")

    if event_type == "LONG_PLAN" and event_date < tomorrow:
        raise HTTPException(status_code=400, detail="Long plan events must be scheduled for tomorrow or later.")


@router.post("/create")
def create_event(req: EventCreateRequest):
    """
    Create an event with basic metadata.
    PK = EVENT#<event_id>
    SK = METADATA
    """
    _validate_text_limits(req.title or "", req.description)
    created_at = datetime.now(timezone.utc).isoformat()
    item = {
        "PK": f"EVENT#{req.event_id}",
        "SK": "METADATA",
        "event_id": req.event_id,
        "event_scope": req.scope,
        "created_by": req.creator_user_id,
        "creator_id": req.creator_user_id,
        "title": req.title,
        "description": req.description,
        "location": req.location,
        "start_time": req.start_time,
        "created_at": created_at,
        "participant_limit": req.participant_limit,
        "visibility": (req.visibility or req.scope).upper(),
        "cover_image_url": _normalize_media_url(req.cover_image_url),
    }
    events_table.put_item(Item=item)
    return item


def _is_event_visible(item: dict, now: datetime, window_start: datetime) -> bool:
    """
    Visibility rules:
    - SPONTANEOUS: visible for 24 hours from creation.
    - LONG_PLAN: visible until the scheduled start time.
    """
    event_type = item.get("event_type", "SPONTANEOUS")

    if event_type == "SPONTANEOUS":
        created_at = item.get("created_at")
        if not created_at:
            return False
        try:
            created_time = datetime.fromisoformat(created_at)
            if created_time.tzinfo is None:
                created_time = created_time.replace(tzinfo=timezone.utc)
            return created_time <= now < created_time + timedelta(hours=24)
        except Exception:
            return False

    # LONG_PLAN
    start_time_str = item.get("start_time")
    if not start_time_str:
        return False
    try:
        start_time = datetime.fromisoformat(start_time_str)
        if start_time.tzinfo is None:
            start_time = start_time.replace(tzinfo=timezone.utc)
        # 8:30 AM UTC on the event's day
        event_day_830 = start_time.replace(hour=8, minute=30, second=0, microsecond=0)
        return event_day_830 <= now < start_time
    except Exception:
        return False


# ---------------------------------------------------------
# Endpoints
# ---------------------------------------------------------

@router.post("/ping")
def create_ping(req: PingCreateRequest):
    """
    Create a spontaneous or long-plan event.
    Enforces: title ≤ 50 chars, description ≤ 50 chars, 5 events/day limit.
    """
    _validate_text_limits(req.title, req.description)
    _validate_event_date(req.event_type, req.start_time)

    window_start = _get_window_start()
    used = _count_user_events_in_window(req.user_id, window_start)
    if used >= MAX_EVENTS_PER_DAY:
        raise HTTPException(
            status_code=429,
            detail=f"Daily event limit reached ({MAX_EVENTS_PER_DAY}/day). Resets at 8:30 AM UTC."
        )

    event_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()

    item = {
        "PK": f"EVENT#{event_id}",
        "SK": "METADATA",
        "event_id": event_id,
        "title": req.title,
        "description": req.description,
        "location": req.location,
        "start_time": req.start_time,
        "event_type": req.event_type,
        "created_by": req.user_id,
        "created_at": created_at,
        "participant_limit": req.participant_limit,
        "visibility": req.visibility.upper(),
    }
    events_table.put_item(Item=item)

    # Publish notification to SQS — failure must never break the HTTP response
    try:
        if events_notification_queue_url:
            sqs_client.send_message(
                QueueUrl=events_notification_queue_url,
                MessageBody=json.dumps(
                    {"event_id": event_id, "creator_user_id": req.user_id}
                ),
            )
    except Exception:
        logger.exception("Failed to publish event notification to SQS")

    return item


@router.post("/global")
def create_global_event(req: PingCreateRequest):
    """
    Create a Global Bubble event — restricted to BUSINESS and INFLUENCER accounts.
    Same validation as /ping, but requires account_type authorization.
    Enforces: title ≤ 50 chars, description ≤ 50 chars, 5 events/day limit.
    
    Authorization: Only BUSINESS and INFLUENCER account types can post to Global Bubble.
    """
    # Step 1: Validate input
    _validate_text_limits(req.title, req.description)
    _validate_event_date(req.event_type, req.start_time)

    # Step 2: Authorization check — fetch user profile and verify account_type
    try:
        user_profile_resp = users_table.get_item(
            Key={"PK": f"USER#{req.user_id}", "SK": "PROFILE"}
        )
        user_profile = user_profile_resp.get("Item")
        
        if not user_profile:
            raise HTTPException(status_code=404, detail="User profile not found")
        
        account_type = user_profile.get("account_type", "NORMAL")
        
        if account_type not in ("BUSINESS", "INFLUENCER"):
            raise HTTPException(
                status_code=403,
                detail=f"Only subscribed Business and Influencer accounts can post Global events. Your account type: {account_type}"
            )
    except HTTPException:
        raise
    except Exception as e:
        logger.exception(f"Failed to verify user account type: {e}")
        raise HTTPException(status_code=500, detail="Failed to verify account authorization")

    # Step 3: Rate limiting — enforce 5 events per day
    window_start = _get_window_start()
    used = _count_user_events_in_window(req.user_id, window_start)
    if used >= MAX_EVENTS_PER_DAY:
        raise HTTPException(
            status_code=429,
            detail=f"Daily event limit reached ({MAX_EVENTS_PER_DAY}/day). Resets at 8:30 AM UTC."
        )

    # Step 4: Create the event
    event_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()

    item = {
        "PK": f"EVENT#{event_id}",
        "SK": "METADATA",
        "event_id": event_id,
        "title": req.title,
        "description": req.description,
        "location": req.location,
        "start_time": req.start_time,
        "event_type": req.event_type,
        "created_by": req.user_id,
        "created_at": created_at,
        "is_global": True,  # Mark as global for filtering in discovery
        "participant_limit": req.participant_limit,
        "visibility": req.visibility.upper(),
    }
    events_table.put_item(Item=item)

    # Publish notification to SQS
    try:
        if events_notification_queue_url:
            sqs_client.send_message(
                QueueUrl=events_notification_queue_url,
                MessageBody=json.dumps(
                    {
                        "event_id": event_id,
                        "creator_user_id": req.user_id,
                        "is_global": True,
                    }
                ),
            )
    except Exception:
        logger.exception("Failed to publish global event notification to SQS")

    return item


@router.post("/rsvp")
def rsvp_event(req: RSVPRequest):
    """
    Record a user's RSVP for an event (ATTEND / MAYBE / DECLINE).
    - Storing the RSVP dismisses the event from both Feed and Newsletter for this user.
    - ATTEND and MAYBE also add the user as a participant (for future group chat).
    """
    if req.response not in ("ATTEND", "MAYBE", "DECLINE"):
        raise HTTPException(status_code=400, detail="response must be ATTEND, MAYBE, or DECLINE")

    rsvp_item = {
        "PK": f"USER#{req.user_id}#RSVP",
        "SK": f"EVENT#{req.event_id}",
        "event_id": req.event_id,
        "user_id": req.user_id,
        "response": req.response,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    events_table.put_item(Item=rsvp_item)

    # Add as participant if attending or maybe
    if req.response in ("ATTEND", "MAYBE"):
        participant_item = {
            "PK": f"EVENT#{req.event_id}",
            "SK": f"PARTICIPANT#{req.user_id}",
            "event_id": req.event_id,
            "user_id": req.user_id,
            "response": req.response,
            "joined_at": datetime.now(timezone.utc).isoformat(),
        }
        events_table.put_item(Item=participant_item)

    return {"status": "ok", "event_id": req.event_id, "response": req.response}


@router.get("/friends-events")
async def friends_events(user_id: str):
    """
    Returns visible events from friends that the user hasn't responded to yet.

    Visibility:
    - SPONTANEOUS: created in the current 8:30 AM window.
    - LONG_PLAN: visible from 8:30 AM on the event day until the event's start_time.

    Events the user has already RSVPed to (any response) are excluded.
    """
    # 1. Get user's existing RSVPs to exclude already-responded events
    rsvp_resp = events_table.query(
        KeyConditionExpression=(
            Key("PK").eq(f"USER#{user_id}#RSVP") &
            Key("SK").begins_with("EVENT#")
        )
    )
    responded_ids: set[str] = {item["event_id"] for item in rsvp_resp.get("Items", [])}

    # 2. Get friend list directly from SocialGraph (same DB, no inter-service HTTP)
    graph_resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS"),
    )
    friend_ids: list[str] = [
        item["SK"].removeprefix("FRIEND#")
        for item in graph_resp.get("Items", [])
        if item.get("SK", "").startswith("FRIEND#")
    ]

    if not friend_ids:
        return {"count": 0, "items": []}

    # 3. Collect visible, non-responded events from all friends
    now = datetime.now(timezone.utc)
    window_start = _get_window_start()
    all_events: list[dict] = []

    for friend_id in friend_ids:
        scan_resp = events_table.scan(
            FilterExpression=(
                Attr("created_by").eq(friend_id) &
                Attr("SK").eq("METADATA")
            )
        )
        for item in scan_resp.get("Items", []):
            event_id = item.get("event_id", "")
            if event_id in responded_ids:
                continue
            if _is_event_visible(item, now, window_start):
                all_events.append(item)

    # Enrich each event with the creator's username
    creator_ids = {item.get("created_by") for item in all_events if item.get("created_by")}
    creator_usernames: dict[str, str] = {}
    for creator_id in creator_ids:
        resp = users_table.get_item(Key={"PK": f"USER#{creator_id}", "SK": "PROFILE"})
        profile = resp.get("Item")
        if profile:
            creator_usernames[creator_id] = profile.get("username", creator_id)

    for item in all_events:
        creator_id = item.get("created_by", "")
        item["created_by_username"] = creator_usernames.get(creator_id, creator_id)

    all_events.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return {"count": len(all_events), "items": all_events}


@router.delete("/delete")
async def delete_event(req: DeleteEventRequest):
    """Delete an event. Only the creator can delete it."""
    resp = events_table.get_item(Key={"PK": f"EVENT#{req.event_id}", "SK": "METADATA"})
    item = resp.get("Item")
    if not item:
        raise HTTPException(status_code=404, detail="Event not found")
    if item.get("created_by") != req.user_id:
        raise HTTPException(status_code=403, detail="Only the creator can delete this event")
    events_table.delete_item(Key={"PK": f"EVENT#{req.event_id}", "SK": "METADATA"})
    return {"status": "deleted", "event_id": req.event_id}


@router.get("/my-events")
async def my_events(user_id: str):
    """Returns the current user's own currently-visible events."""
    now = datetime.now(timezone.utc)
    window_start = _get_window_start()
    scan_resp = events_table.scan(
        FilterExpression=(
            Attr("created_by").eq(user_id) &
            Attr("SK").eq("METADATA")
        )
    )
    visible = [
        item for item in scan_resp.get("Items", [])
        if _is_event_visible(item, now, window_start)
    ]
    visible.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return {"count": len(visible), "items": visible}


@router.get("/user-events")
async def user_events(creator_id: str, viewer_id: str):
    """
    Returns visible events created by creator_id, annotated with the viewer's
    RSVP response (viewer_rsvp: ATTEND | MAYBE | DECLINE | null).
    Used on profile pages so the viewer can see events and their own RSVP status.
    """
    now = datetime.now(timezone.utc)
    window_start = _get_window_start()

    # Viewer's existing RSVPs
    rsvp_resp = events_table.query(
        KeyConditionExpression=(
            Key("PK").eq(f"USER#{viewer_id}#RSVP") &
            Key("SK").begins_with("EVENT#")
        )
    )
    rsvp_map: dict[str, str] = {
        item["event_id"]: item["response"]
        for item in rsvp_resp.get("Items", [])
    }

    scan_resp = events_table.scan(
        FilterExpression=(
            Attr("created_by").eq(creator_id) &
            Attr("SK").eq("METADATA")
        )
    )
    result = []
    for item in scan_resp.get("Items", []):
        if not _is_event_visible(item, now, window_start):
            continue
        event_id = item.get("event_id", "")
        result.append({**item, "viewer_rsvp": rsvp_map.get(event_id)})

    result.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return {"count": len(result), "items": result}


@router.get("/daily-count")
def daily_event_count(user_id: str):
    """Returns events used today and remaining quota."""
    window_start = _get_window_start()
    used = _count_user_events_in_window(user_id, window_start)
    return {
        "used": used,
        "remaining": max(0, MAX_EVENTS_PER_DAY - used),
        "limit": MAX_EVENTS_PER_DAY,
    }


@router.get("/details")
def event_details(event_id: str):
    resp = events_table.get_item(
        Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
    )
    item = resp.get("Item")
    if not item:
        raise HTTPException(status_code=404, detail="Event not found")
    if "cover_image_url" in item:
        item["cover_image_url"] = _normalize_media_url(item["cover_image_url"])
    return item


@router.post("/media/upload-url")
def event_upload_url(req: EventMediaUploadUrlRequest):
    object_key = f"{req.event_id}/{req.file_name}"
    upload_url = s3.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": event_media_bucket,
            "Key": object_key,
            "ContentType": req.content_type,
        },
        ExpiresIn=900,
    )
    
    # Replace internal docker hostname with localhost so browsers can reach it
    upload_url = upload_url.replace("host.docker.internal", "localhost")
    
    print(f"[EVENT_SVC] Generated presigned URL for {req.event_id}: {upload_url}")
    
    return {
        "bucket": event_media_bucket,
        "object_key": object_key,
        "upload_url": upload_url,
        "public_url": _public_media_url(event_media_bucket, object_key),
        "expires_in_seconds": 900,
    }


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="Event Service")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router)


@app.get("/")
def root():
    return {"service": "event", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}
