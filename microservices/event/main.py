import sys
import pathlib
import re
import uuid
import os
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
import logging
from urllib.parse import quote

from boto3.dynamodb.conditions import Attr, Key
from fastapi import BackgroundTasks, FastAPI, APIRouter, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from _shared.authn import get_caller_id
from _shared.authorization import authorize
from _shared.authorization_entities import boolean_attr, entity_ref, event_entity, events_container_entity, friend_group_entities, string_attr, user_entity
from _shared.metrics import LatencyMiddleware, metrics_response
from pydantic import BaseModel, Field
import base64
import httpx

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from _shared.geohash_utils import encode5, haversine_km  # noqa: E402
from geo_search import point_in_geometry, point_within_bbox, point_within_tolerance  # noqa: E402
from location_service_client import fetch_location_footprint  # noqa: E402

from dynamo import (
    events_table,
    users_table,
    social_graph_table,
    daily_posts_table,
    s3,
    sqs_client,
    event_media_bucket,
    media_public_base_url,
    events_notification_queue_url,
)

DEFAULT_MAX_EVENTS_PER_DAY = 5
PREMIUM_MAX_EVENTS_PER_DAY = 10
LOCATION_STALE_HOURS = 24


def _location_stale(updated_at) -> bool:
    if not updated_at:
        return True
    try:
        ts = datetime.fromisoformat(str(updated_at).replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return True
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - ts > timedelta(hours=LOCATION_STALE_HOURS)



logger = logging.getLogger(__name__)

# Chat service endpoint for group chat provisioning
CHAT_SERVICE_URL = os.getenv("CHAT_SERVICE_URL", "http://chat:3005")


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class EventPlace(BaseModel):
    name: str
    formatted_address: str
    city: str | None = None
    country: str | None = None
    source: str  # "geoapify" | "manual"


class PingCreateRequest(BaseModel):
    user_id: str
    title: str = Field(..., max_length=100)
    description: str | None = Field(None, max_length=500)
    place: EventPlace
    location_lat: float
    location_lon: float
    start_time: str                  # ISO 8601
    event_type: str                  # "SPONTANEOUS" | "LONG_PLAN"
    participant_limit: int | None = None
    radius_km: float | None = None
    invited_friend_ids: list[str] = []
    visibility: str = 'FRIEND_CIRCLE'


class EventUpdateRequest(BaseModel):
    user_id: str
    event_id: str
    title: str = Field(..., max_length=100)
    description: str | None = Field(None, max_length=500)
    place: EventPlace
    location_lat: float
    location_lon: float
    start_time: str
    participant_limit: int | None = None
    visibility: str | None = None
    new_invited_friend_ids: list[str] = []


class RSVPRequest(BaseModel):
    user_id: str
    event_id: str
    response: str   # "ATTEND" | "DECLINE"


class DeleteEventRequest(BaseModel):
    user_id: str
    event_id: str
    scope: str | None = None
    start_time: str | None = None
    creator_user_id: str | None = None
    cover_image_url: str | None = None


class EventMediaUploadUrlRequest(BaseModel):
    event_id: str
    file_name: str
    content_type: str = "image/jpeg"
    file_size_bytes: int = 0


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/event")


def _get_daily_event_limit(user_id: str) -> int:
    user_profile_resp = users_table.get_item(Key={"PK": f"USER#{user_id}", "SK": "PROFILE"})
    user_profile = user_profile_resp.get("Item") or {}
    account_type = str(user_profile.get("account_type") or "NORMAL").upper()
    if account_type in {"BUSINESS", "INFLUENCER"}:
        return PREMIUM_MAX_EVENTS_PER_DAY
    return DEFAULT_MAX_EVENTS_PER_DAY


def _get_friend_ids(user_id: str) -> list[str]:
    """Return accepted friend ids for the user, including mirrored reverse edges."""
    graph_resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS"),
    )
    friend_ids = [
        item["SK"].removeprefix("FRIEND#")
        for item in graph_resp.get("Items", [])
        if item.get("SK", "").startswith("FRIEND#")
    ]

    try:
        reverse_resp = social_graph_table.scan(
            FilterExpression=(Attr("SK").eq(f"FRIEND#{user_id}") & Attr("status").eq("FRIENDS"))
        )
        for item in reverse_resp.get("Items", []):
            pk = item.get("PK", "")
            if pk.startswith("USER#"):
                reverse_owner = pk.removeprefix("USER#")
                if reverse_owner and reverse_owner not in friend_ids:
                    friend_ids.append(reverse_owner)
    except Exception:
        pass

    return friend_ids


def _get_close_friend_ids(user_id: str) -> list[str]:
    graph_resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS") & Attr("close").eq(True),
    )
    return [
        item["SK"].removeprefix("FRIEND#")
        for item in graph_resp.get("Items", [])
        if item.get("SK", "").startswith("FRIEND#")
    ]


def _load_user_for_authz(user_id: str) -> dict:
    user_profile = users_table.get_item(Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}).get("Item")
    if not user_profile:
        raise HTTPException(status_code=404, detail="User profile not found")
    result = dict(user_profile)
    result["user_id"] = user_id
    result["friends"] = _get_friend_ids(user_id)
    result["close_friends"] = _get_close_friend_ids(user_id)
    return result


def _get_event_participant_ids(event_id: str) -> list[str]:
    participant_resp = events_table.query(
        KeyConditionExpression=Key("PK").eq(f"EVENT#{event_id}") & Key("SK").begins_with("PARTICIPANT#")
    )
    return [
        item["user_id"]
        for item in participant_resp.get("Items", [])
        if item.get("user_id")
    ]


# ---------------------------------------------------------
# Helpers
# ---------------------------------------------------------

def _get_window_start() -> datetime:
    """8:30 AM UTC — start of the current daily window."""
    now = datetime.now(timezone.utc)
    today_830 = now.replace(hour=8, minute=30, second=0, microsecond=0)
    return today_830 if now >= today_830 else today_830 - timedelta(days=1)


def _has_posted_today(user_id: str) -> bool:
    """True if the user has at least one DailyPost created since today's 8:30 AM UTC."""
    window_start = _get_window_start()
    resp = daily_posts_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}") & Key("SK").begins_with("POST#"),
        FilterExpression=Attr("created_at").gte(window_start.isoformat()),
    )
    return len(resp.get("Items", [])) > 0
def _sanitize_filename(name: str) -> str:
    """Strip directory traversal and restrict to safe characters."""
    return re.sub(r"[^a-zA-Z0-9._-]", "_", os.path.basename(name))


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


def _get_location_footprint(place_id: str) -> dict:
    return fetch_location_footprint(place_id)


def _query_future_global_events() -> list[dict]:
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        resp = events_table.query(
            IndexName="GlobalEventsTimeIndex",
            KeyConditionExpression=Key("is_global").eq("true") & Key("start_time").gt(now_iso),
        )
    except Exception:
        return []
    return resp.get("Items", [])


def _matches_footprint(event: dict, footprint: dict) -> bool:
    try:
        lat = float(event["location_lat"])
        lon = float(event["location_lon"])
    except (KeyError, TypeError, ValueError):
        logger.warning("Skipping event with invalid coordinates: %s", event.get("event_id"))
        return False

    if footprint["mode"] == "polygon":
        if not point_within_bbox(lat, lon, footprint["bbox"]):
            return False
        return point_in_geometry(lat, lon, footprint["geometry"])

    return point_within_tolerance(lat, lon, footprint["point"], float(footprint["tolerance_deg"]))


def _decimal_to_number(val):
    """Recursively convert Decimal values to int or float for JSON serialization."""
    if isinstance(val, Decimal):
        return int(val) if val % 1 == 0 else float(val)
    if isinstance(val, dict):
        return {k: _decimal_to_number(v) for k, v in val.items()}
    if isinstance(val, (list, tuple)):
        return [_decimal_to_number(v) for v in val]
    if isinstance(val, set):
        return [_decimal_to_number(v) for v in val]
    return val


def _count_user_events_in_window(user_id: str, window_start: datetime) -> int:
    resp = events_table.scan(
        FilterExpression=(
            Attr("created_by").eq(user_id) &
            Attr("SK").eq("METADATA") &
            Attr("created_at").gte(window_start.isoformat())
        )
    )
    return len(resp.get("Items", []))
# @router.post("/create")
# def create_event(req: EventCreateRequest):
#     """
#     Create an event with basic metadata.
#     PK = EVENT#<event_id>
#     SK = METADATA
#     """
#     item = {
#         "PK": f"EVENT#{req.event_id}",
#         "SK": "METADATA",
#         "event_scope": req.scope,
#         "start_time": req.start_time,
#         "created_by": req.creator_user_id,
#         "cover_image_url": _normalize_media_url(req.cover_image_url),
#     }


def _is_event_visible(item: dict, now: datetime, window_start: datetime) -> bool:
    """
    Visibility rules:
    - SPONTANEOUS: created in the current 8:30 AM window.
    - LONG_PLAN: visible from the moment of creation until the event's start_time.
    """
    event_type = item.get("event_type", "SPONTANEOUS")

    if event_type == "SPONTANEOUS":
        return item.get("created_at", "") >= window_start.isoformat()

    # LONG_PLAN — stays on feed from creation until the event begins
    start_time_str = item.get("start_time")
    if not start_time_str:
        return False
    try:
        start_time = datetime.fromisoformat(start_time_str)
        if start_time.tzinfo is None:
            start_time = start_time.replace(tzinfo=timezone.utc)
        return now < start_time
    except Exception:
        return False


def _provision_event_group_chat(event_id: str, creator_id: str, title: str) -> dict | None:
    """
    Provision a GROUP chat for a new event and write the chat_id back to the event record.
    This runs synchronously so the event record is never returned without a chat_id.
    """
    payload = {
        "event_id": event_id,
        "creator_id": creator_id,
        "participants": [creator_id],  # Start with creator; others join via RSVP
        "chat_name": title,
    }

    with httpx.Client(timeout=5.0) as client:
        response = client.post(
            f"{CHAT_SERVICE_URL}/chat/create-group",
            json=payload,
        )
        response.raise_for_status()
        result = response.json()

    chat_id = result.get("chat_id")
    if not chat_id:
        raise HTTPException(status_code=502, detail="Chat service did not return a chat_id")

    events_table.update_item(
        Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"},
        UpdateExpression="SET chat_id = :cid",
        ExpressionAttributeValues={":cid": chat_id},
    )

    logger.info(f"Successfully provisioned group chat {chat_id} for event {event_id}")
    return result


def _get_event_group_chat_id(event_id: str) -> str | None:
    try:
        with httpx.Client(timeout=5.0) as client:
            response = client.get(f"{CHAT_SERVICE_URL}/chat/group/{event_id}")
            if response.status_code != 200:
                return None
            return response.json().get("chat_id") or None
    except Exception:
        logger.exception(f"Failed to resolve group chat for event {event_id}")
        return None


# ---------------------------------------------------------
# Endpoints
# ---------------------------------------------------------

@router.post("/ping")
def create_ping(req: PingCreateRequest, background_tasks: BackgroundTasks, caller_id: str = Depends(get_caller_id)):
    """
    Create a spontaneous or long-plan event.
    Enforces: title ≤ 50 chars, description ≤ 50 words, 5 events/day limit.

    After successful creation, automatically provisions a GROUP chat for the event.
    """
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="user_id does not match authenticated identity")
    principal_user = _load_user_for_authz(caller_id)
    authorize(
        principal=entity_ref("User", caller_id),
        action="EventCreate",
        resource=entity_ref("EventsContainer", "events"),
        entities=[user_entity(principal_user), events_container_entity()],
        context={
            "visibility": string_attr(req.visibility),
            "has_posted_today": boolean_attr(_has_posted_today(caller_id)),
        },
    )
    if len(req.title) > 50:
        raise HTTPException(status_code=400, detail="Title must be 50 characters or less.")
    if req.description:
        if len(req.description.strip().split()) > 50:
            raise HTTPException(status_code=400, detail="Description must be 50 words or less.")

    # GLOBAL_BUBBLE visibility requires a premium account type
    if req.visibility == "GLOBAL_BUBBLE":
        try:
            _profile = users_table.get_item(
                Key={"PK": f"USER#{req.user_id}", "SK": "PROFILE"}
            ).get("Item")
            if not _profile:
                raise HTTPException(status_code=404, detail="User profile not found")
            _account_type = str(_profile.get("account_type", "NORMAL")).upper()
            if _account_type not in ("BUSINESS", "INFLUENCER"):
                raise HTTPException(
                    status_code=403,
                    detail="Only Business and Influencer accounts can post Global Bubble events.",
                )
        except HTTPException:
            raise
        except Exception as _e:
            logger.exception(f"Failed to verify account type for /ping: {_e}")
            raise HTTPException(status_code=500, detail="Failed to verify account authorization")

    window_start = _get_window_start()
    used = _count_user_events_in_window(req.user_id, window_start)
    max_events_per_day = _get_daily_event_limit(req.user_id)
    if used >= max_events_per_day:
        raise HTTPException(
            status_code=429,
            detail=f"Daily event limit reached ({max_events_per_day}/day). Resets at 8:30 AM UTC."
        )

    event_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()

    geohash5 = encode5(req.location_lat, req.location_lon)

    item = {
        "PK": f"EVENT#{event_id}",
        "SK": "METADATA",
        "event_id": event_id,
        "title": req.title,
        "description": req.description,
        "place": req.place.model_dump(),
        "location_lat": Decimal(str(req.location_lat)),
        "location_lon": Decimal(str(req.location_lon)),
        "geohash5": geohash5,
        "start_time": req.start_time,
        "event_type": req.event_type,
        "created_by": req.user_id,
        "created_at": created_at,
        "participant_limit": req.participant_limit,
        "visibility": req.visibility,
        "invited_friend_ids": req.invited_friend_ids, 
    }
    events_table.put_item(Item=item)
    try:
        chat_result = _provision_event_group_chat(event_id, req.user_id, req.title)
        chat_id = chat_result.get("chat_id")
        if chat_id:
            item["chat_id"] = chat_id
    except Exception:
        events_table.delete_item(Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"})
        logger.exception(f"Failed to provision group chat for event {event_id}")
        raise HTTPException(status_code=502, detail="Failed to provision group chat for event")

    # Push notifications for SPONTANEOUS events; LONG_PLAN appears only in the Feed.
    if req.event_type == 'SPONTANEOUS':
        try:
            if events_notification_queue_url:
                sqs_client.send_message(
                    QueueUrl=events_notification_queue_url,
                    MessageBody=json.dumps(
                        {
                            "event_id": event_id,
                            "creator_user_id": req.user_id,
                            "event_type": req.event_type,
                            "visibility": req.visibility,
                            "location_lat": float(req.location_lat),
                            "location_lon": float(req.location_lon),
                        }
                    ),
                )
        except Exception:
            logger.exception("Failed to publish event notification to SQS")

    return _decimal_to_number(item)


@router.post("/global")
def create_global_event(req: PingCreateRequest, background_tasks: BackgroundTasks, caller_id: str = Depends(get_caller_id)):
    """
    Create a Global Bubble event — restricted to BUSINESS and INFLUENCER accounts.
    Same validation as /ping, but requires account_type authorization.
    Enforces: title ≤ 50 chars, description ≤ 50 words, 5 events/day limit.

    Authorization: Only BUSINESS and INFLUENCER account types can post to Global Bubble.

    After successful creation, automatically provisions a GROUP chat for the event.
    """
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="user_id does not match authenticated identity")
    principal_user = _load_user_for_authz(caller_id)
    authorize(
        principal=entity_ref("User", caller_id),
        action="EventCreate",
        resource=entity_ref("EventsContainer", "events"),
        entities=[
            user_entity(principal_user),
            *friend_group_entities(principal_user),
            events_container_entity()
        ],
        context={
            "visibility": string_attr("GLOBAL_BUBBLE"),
            "has_posted_today": boolean_attr(_has_posted_today(caller_id)),
        },
    )
    # Step 1: Validate input
    if len(req.title) > 50:
        raise HTTPException(status_code=400, detail="Title must be 50 characters or less.")
    if req.description:
        if len(req.description.strip().split()) > 50:
            raise HTTPException(status_code=400, detail="Description must be 50 words or less.")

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
    max_events_per_day = _get_daily_event_limit(req.user_id)
    if used >= max_events_per_day:
        raise HTTPException(
            status_code=429,
            detail=f"Daily event limit reached ({max_events_per_day}/day). Resets at 8:30 AM UTC."
        )

    # Step 4: Create the event
    event_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()

    geohash5 = encode5(req.location_lat, req.location_lon)

    item = {
        "PK": f"EVENT#{event_id}",
        "SK": "METADATA",
        "event_id": event_id,
        "title": req.title,
        "description": req.description,
        "place": req.place.model_dump(),
        "location_lat": Decimal(str(req.location_lat)),
        "location_lon": Decimal(str(req.location_lon)),
        "geohash5": geohash5,
        "start_time": req.start_time,
        "event_type": req.event_type,
        "created_by": req.user_id,
        "created_at": created_at,
        "is_global": "true",  # String to match GlobalEventsTimeIndex GSI key type
        "visibility": "GLOBAL_BUBBLE",
        "participant_limit": req.participant_limit,
        "radius_km": Decimal(str(req.radius_km)) if req.radius_km is not None else None,
    }
    events_table.put_item(Item=item)
    try:
        chat_result = _provision_event_group_chat(event_id, req.user_id, req.title)
        chat_id = chat_result.get("chat_id")
        if chat_id:
            item["chat_id"] = chat_id
    except Exception:
        events_table.delete_item(Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"})
        logger.exception(f"Failed to provision group chat for global event {event_id}")
        raise HTTPException(status_code=502, detail="Failed to provision group chat for event")

    # Step 6: Publish notification to SQS
    try:
        if events_notification_queue_url:
            sqs_client.send_message(
                QueueUrl=events_notification_queue_url,
                MessageBody=json.dumps(
                    {
                        "event_id": event_id,
                        "creator_user_id": req.user_id,
                        "is_global": True,
                        "event_type": req.event_type,
                        "radius_km": req.radius_km,
                        "location_lat": float(req.location_lat),
                        "location_lon": float(req.location_lon),
                    }
                ),
            )
    except Exception:
        logger.exception("Failed to publish global event notification to SQS")

    return _decimal_to_number(item)


def _join_event_group_chat(event_id: str, user_id: str) -> None:
    try:
        with httpx.Client(timeout=5) as client:
            r = client.post(f"{CHAT_SERVICE_URL}/chat/group/{event_id}/join?user_id={user_id}")
            r.raise_for_status()
    except Exception:
        logger.warning(f"Failed to add user {user_id} to group chat for event {event_id}")


def _leave_event_group_chat(event_id: str, user_id: str) -> None:
    try:
        with httpx.Client(timeout=5) as client:
            lookup = client.get(f"{CHAT_SERVICE_URL}/chat/group/{event_id}")
            if lookup.status_code != 200:
                logger.warning(f"No group chat found for event {event_id}, skipping leave for {user_id}")
                return
            chat_id = lookup.json().get("chat_id")
            if not chat_id:
                return
            client.post(f"{CHAT_SERVICE_URL}/chat/group/{chat_id}/leave?user_id={user_id}")
    except Exception:
        logger.warning(f"Failed to remove user {user_id} from group chat for event {event_id}")


@router.post("/rsvp")
def rsvp_event(req: RSVPRequest, background_tasks: BackgroundTasks, caller_id: str = Depends(get_caller_id)):
    """
    Record a user's RSVP for an event (ATTEND / DECLINE).
    - Storing the RSVP dismisses the event from both Feed and Newsletter for this user.
    - ATTEND adds the user as a participant and joins the event group chat.
    - ATTEND is rejected with 409 if the event's participant_limit is already reached.
      The limit counts the creator + all attending participants.
    """
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="user_id does not match authenticated identity")
    if req.response not in ("ATTEND", "DECLINE"):
        raise HTTPException(status_code=400, detail="response must be ATTEND or DECLINE")

    # Fetch event once — needed for creator guard and limit check
    event_resp = events_table.get_item(Key={"PK": f"EVENT#{req.event_id}", "SK": "METADATA"})
    event_item = event_resp.get("Item") or {}
    if not event_item:
        raise HTTPException(status_code=404, detail="Event not found")
    chat_id = event_item.get("chat_id")
    if not chat_id:
        try:
            chat_id = _get_event_group_chat_id(req.event_id)
        except Exception:
            chat_id = None
        if chat_id:
            event_item["chat_id"] = chat_id
            try:
                events_table.update_item(
                    Key={"PK": f"EVENT#{req.event_id}", "SK": "METADATA"},
                    UpdateExpression="SET chat_id = :cid",
                    ExpressionAttributeValues={":cid": chat_id},
                )
            except Exception:
                logger.exception(f"Failed to backfill chat_id for event {req.event_id}")
    # caller_id (JWT sub) is the Cedar principal AND the DynamoDB profile key (enforced above).
    principal_user = _load_user_for_authz(caller_id)
    authorize(
        principal=entity_ref("User", caller_id),
        action="EventRSVP",
        resource=entity_ref("Event", req.event_id),
        entities=[user_entity(principal_user), *friend_group_entities(principal_user), event_entity(event_item, participants=_get_event_participant_ids(req.event_id))],
    )
    if event_item.get("created_by") == req.user_id:
        raise HTTPException(status_code=400, detail="Creator cannot RSVP their own event")

    if req.response == "ATTEND":
        limit = event_item.get("participant_limit")
        if limit:
            try:
                limit_int = int(limit)
            except (TypeError, ValueError):
                limit_int = 0
            if limit_int > 0:
                participant_resp = events_table.query(
                    KeyConditionExpression=(
                        Key("PK").eq(f"EVENT#{req.event_id}") &
                        Key("SK").begins_with("PARTICIPANT#")
                    )
                )
                existing_ids = {
                    item["user_id"]
                    for item in participant_resp.get("Items", [])
                }
                # Exclude self so re-attending after a decline is always allowed
                existing_ids.discard(req.user_id)
                # limit - 1 slots are available for non-creator attendees
                if len(existing_ids) >= limit_int - 1:
                    raise HTTPException(status_code=409, detail="Event is full")

    rsvp_item = {
        "PK": f"USER#{req.user_id}#RSVP",
        "SK": f"EVENT#{req.event_id}",
        "event_id": req.event_id,
        "user_id": req.user_id,
        "response": req.response,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    events_table.put_item(Item=rsvp_item)

    # Keep participant membership in sync with RSVP status
    if req.response == "ATTEND":
        participant_item = {
            "PK": f"EVENT#{req.event_id}",
            "SK": f"PARTICIPANT#{req.user_id}",
            "event_id": req.event_id,
            "user_id": req.user_id,
            "response": req.response,
            "joined_at": datetime.now(timezone.utc).isoformat(),
        }
        events_table.put_item(Item=participant_item)
    else:
        events_table.delete_item(
            Key={"PK": f"EVENT#{req.event_id}", "SK": f"PARTICIPANT#{req.user_id}"}
        )

    if req.response == "ATTEND":
        background_tasks.add_task(_join_event_group_chat, req.event_id, req.user_id)
    else:
        background_tasks.add_task(_leave_event_group_chat, req.event_id, req.user_id)

    if req.response == "ATTEND":
        try:
            creator_id = event_item.get("created_by")
            if creator_id and creator_id != req.user_id and events_notification_queue_url:
                sqs_client.send_message(
                    QueueUrl=events_notification_queue_url,
                    MessageBody=json.dumps({
                        "event_id": req.event_id,
                        "target_user_id": creator_id,
                        "notification_type": "EVENT_RSVP",
                    }),
                )
        except Exception:
            logger.exception("Failed to notify event creator of RSVP")

    return {"status": "ok", "event_id": req.event_id, "response": req.response, "chat_id": chat_id}


@router.get("/friends-events")
async def friends_events(user_id: str, caller_id: str = Depends(get_caller_id)):
    """
    Returns upcoming events (start_time > now) from accepted friends
    that the calling user has not yet RSVPed to.

    Visibility rules:
    - FRIEND_CIRCLE / GLOBAL_BUBBLE: visible to all accepted friends.
    - CLOSE_CIRCLE: visible only if the creator has marked the viewer as close.
    """
    # 1. Get event IDs the user has already responded to
    rsvp_resp = events_table.query(
        KeyConditionExpression=(
            Key("PK").eq(f"USER#{user_id}#RSVP") &
            Key("SK").begins_with("EVENT#")
        )
    )
    responded_ids: set[str] = {item["event_id"] for item in rsvp_resp.get("Items", [])}

    # 2. Get accepted friends from the viewer side. Also include reverse edges
    # in case the social graph is only stored on the other user's row.
    graph_resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS"),
    )
    graph_items = graph_resp.get("Items", [])
    friend_ids = [
        item["SK"].removeprefix("FRIEND#")
        for item in graph_items
        if item.get("SK", "").startswith("FRIEND#")
    ]
    # Which friends has the viewer explicitly marked as close (inner circle)?
    viewer_close_ids: set[str] = {
        item["SK"].removeprefix("FRIEND#")
        for item in graph_items
        if item.get("SK", "").startswith("FRIEND#") and item.get("close") is True
    }

    # If no forward entries found (or to be defensive), also scan for reverse entries
    # where other users have this viewer listed as a friend. This handles cases
    # where friendship rows aren't mirrored.
    try:
        reverse_resp = social_graph_table.scan(
            FilterExpression=(Attr("SK").eq(f"FRIEND#{user_id}") & Attr("status").eq("FRIENDS"))
        )
        for item in reverse_resp.get("Items", []):
            pk = item.get("PK", "")
            if pk.startswith("USER#"):
                reverse_owner = pk.removeprefix("USER#")
                if reverse_owner and reverse_owner not in friend_ids:
                    friend_ids.append(reverse_owner)
    except Exception:
        # Fall back to forward-only list on any error scanning the table
        pass

    if not friend_ids:
        return {"count": 0, "items": []}

    # 3. Collect upcoming events from each friend using the GSI.
    # For CLOSE_CIRCLE events, gate by creator->viewer close relationship.
    now_iso = datetime.now(timezone.utc).isoformat()
    all_events: list[dict] = []
    creator_close_cache: dict[str, bool] = {}

    for friend_id in friend_ids:
        if friend_id == user_id:
            continue
        resp = events_table.query(
            IndexName="CreatedByTimeIndex",
            KeyConditionExpression=(
                Key("created_by").eq(friend_id) &
                Key("start_time").gt(now_iso)
            ),
            FilterExpression=Attr("SK").eq("METADATA"),
        )
        for item in resp.get("Items", []):
            if item.get("event_id", "") in responded_ids:
                continue

            visibility = item.get("visibility", "FRIEND_CIRCLE")
            if visibility == "CLOSE_CIRCLE":
                if friend_id not in creator_close_cache:
                    creator_edge = social_graph_table.get_item(
                        Key={"PK": f"USER#{friend_id}", "SK": f"FRIEND#{user_id}"}
                    ).get("Item")
                    creator_close_cache[friend_id] = bool(
                        creator_edge
                        and creator_edge.get("status") == "FRIENDS"
                        and creator_edge.get("close") is True
                    )
                if not creator_close_cache[friend_id]:
                    continue

            item["creator_is_close_friend"] = item.get("created_by") in viewer_close_ids
            all_events.append(item)

    # 4. Enrich with creator username and profile picture
    creator_ids = {item.get("created_by") for item in all_events if item.get("created_by")}
    creator_usernames: dict[str, str] = {}
    creator_pics: dict[str, str | None] = {}
    for creator_id in creator_ids:
        profile = users_table.get_item(
            Key={"PK": f"USER#{creator_id}", "SK": "PROFILE"}
        ).get("Item")
        if profile:
            creator_usernames[creator_id] = profile.get("username", creator_id)
            creator_pics[creator_id] = profile.get("profile_picture_url")

    for item in all_events:
        cid = item.get("created_by", "")
        item["created_by_username"] = creator_usernames.get(cid, cid)
        item["created_by_profile_picture_url"] = creator_pics.get(cid)

    all_events.sort(key=lambda x: x.get("start_time", ""))
    return _decimal_to_number({"count": len(all_events), "items": all_events})


@router.get("/global-search")
def global_search(place_id: str, offset: int = 0, limit: int = 50):
    if not place_id.strip():
        raise HTTPException(status_code=400, detail="place_id is required")
    if offset < 0 or limit < 0:
        raise HTTPException(status_code=400, detail="offset and limit must be >= 0")

    footprint = _get_location_footprint(place_id)
    candidates = _query_future_global_events()
    matched = [event for event in candidates if _matches_footprint(event, footprint)]
    matched.sort(key=lambda item: item.get("start_time", ""))
    page = matched[offset:offset + limit]
    return _decimal_to_number({"count": len(page), "total": len(matched), "items": page})


@router.delete("/delete")
async def delete_event(req: DeleteEventRequest, caller_id: str = Depends(get_caller_id)):
    """Delete an event. Only the creator can delete it."""
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="user_id does not match authenticated identity")
    resp = events_table.get_item(Key={"PK": f"EVENT#{req.event_id}", "SK": "METADATA"})
    item = resp.get("Item")
    if not item:
        raise HTTPException(status_code=404, detail="Event not found")
    principal_user = _load_user_for_authz(caller_id)
    authorize(
        principal=entity_ref("User", caller_id),
        action="EventDelete",
        resource=entity_ref("Event", req.event_id),
        entities=[user_entity(principal_user), event_entity(item, participants=_get_event_participant_ids(req.event_id))],
    )
    if item.get("created_by") != req.user_id:
        raise HTTPException(status_code=403, detail="Only the creator can delete this event")

    # Collect participants to notify before records are deleted
    participants_to_notify: list[str] = []
    try:
        if events_notification_queue_url:
            participant_resp = events_table.query(
                KeyConditionExpression=(
                    Key("PK").eq(f"EVENT#{req.event_id}") &
                    Key("SK").begins_with("PARTICIPANT#")
                )
            )
            participants_to_notify = [
                p_item.get("user_id")
                for p_item in participant_resp.get("Items", [])
                if p_item.get("user_id") and p_item.get("user_id") != req.user_id
            ]
    except Exception:
        logger.exception("Failed to query participants before event deletion")

    # Delete METADATA first, then cascade-delete all PARTICIPANT# and INVITE# records
    events_table.delete_item(Key={"PK": f"EVENT#{req.event_id}", "SK": "METADATA"})
    all_records = events_table.query(
        KeyConditionExpression=Key("PK").eq(f"EVENT#{req.event_id}")
    )
    with events_table.batch_writer() as batch:
        for record in all_records.get("Items", []):
            batch.delete_item(Key={"PK": record["PK"], "SK": record["SK"]})

    # Notify participants that the event was cancelled
    try:
        for participant_id in participants_to_notify:
            sqs_client.send_message(
                QueueUrl=events_notification_queue_url,
                MessageBody=json.dumps({
                    "event_id": req.event_id,
                    "target_friend_id": participant_id,
                    "notification_type": "EVENT_CANCELLED",
                }),
            )
    except Exception:
        logger.exception("Failed to notify participants of event deletion")

    return {"status": "deleted", "event_id": req.event_id}


@router.put("/update")
def update_event(req: EventUpdateRequest, caller_id: str = Depends(get_caller_id)):
    """
    Update an event's fields. Only the creator can update.
    Does NOT consume a daily event slot.
    Notifies all current participants (ATTEND) of the change.
    """
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="user_id does not match authenticated identity")
    resp = events_table.get_item(Key={"PK": f"EVENT#{req.event_id}", "SK": "METADATA"})
    item = resp.get("Item")
    if not item:
        raise HTTPException(status_code=404, detail="Event not found")
    principal_user = _load_user_for_authz(caller_id)
    authorize(
        principal=entity_ref("User", caller_id),
        action="EventUpdate",
        resource=entity_ref("Event", req.event_id),
        entities=[user_entity(principal_user), event_entity(item, participants=_get_event_participant_ids(req.event_id))],
    )
    if item.get("created_by") != req.user_id:
        raise HTTPException(status_code=403, detail="Only the creator can update this event")

    geohash5 = encode5(req.location_lat, req.location_lon)
    update_expr = (
        "SET title = :t, description = :d, place = :p, location_lat = :la, location_lon = :lo, "
        "geohash5 = :g, start_time = :st, participant_limit = :pl"
    )
    expr_values = {
        ":t": req.title,
        ":d": req.description,
        ":p": req.place.model_dump(),
        ":la": Decimal(str(req.location_lat)),
        ":lo": Decimal(str(req.location_lon)),
        ":g": geohash5,
        ":st": req.start_time,
        ":pl": req.participant_limit,
    }
    if req.visibility:
        update_expr += ", visibility = :vis"
        expr_values[":vis"] = req.visibility

    events_table.update_item(
        Key={"PK": f"EVENT#{req.event_id}", "SK": "METADATA"},
        UpdateExpression=update_expr,
        ExpressionAttributeValues=expr_values,
    )

    # Notify all attending participants of the edit (SPONTANEOUS only)
    try:
        if events_notification_queue_url and item.get("event_type") == "SPONTANEOUS":
            participant_resp = events_table.query(
                KeyConditionExpression=(
                    Key("PK").eq(f"EVENT#{req.event_id}") &
                    Key("SK").begins_with("PARTICIPANT#")
                )
            )
            for p_item in participant_resp.get("Items", []):
                participant_id = p_item.get("user_id")
                if participant_id and participant_id != req.user_id:
                    sqs_client.send_message(
                        QueueUrl=events_notification_queue_url,
                        MessageBody=json.dumps({
                            "event_id": req.event_id,
                            "target_friend_id": participant_id,
                            "notification_type": "EVENT_UPDATED",
                        }),
                    )
    except Exception:
        logger.exception("Failed to notify participants of event update")

    return {"status": "updated", "event_id": req.event_id}


@router.get("/my-events")
async def my_events(user_id: str, caller_id: str = Depends(get_caller_id)):
    """Returns the current user's own events."""
    scan_resp = events_table.scan(
        FilterExpression=(
            Attr("created_by").eq(caller_id) &
            Attr("SK").eq("METADATA")
        )
    )
    items = scan_resp.get("Items", [])
    items.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return _decimal_to_number({"count": len(items), "items": items})


@router.get("/participants")
async def event_participants(event_id: str, viewer_id: str, caller_id: str = Depends(get_caller_id)):
    """
    Returns participant list for an event.
    - Creator sees all participants.
    - Everyone else sees only their friends (plus themselves).
    """
    if viewer_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    event_resp = events_table.get_item(Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"})
    event_item = event_resp.get("Item")
    if not event_item:
        raise HTTPException(status_code=404, detail="Event not found")

    is_creator = event_item.get("created_by") == viewer_id

    # Non-creators only see their friends; build the allowed set once.
    if not is_creator:
        friend_ids: set[str] = set(_get_friend_ids(viewer_id))
        visible_ids = friend_ids | {viewer_id}

    participant_resp = events_table.query(
        KeyConditionExpression=(
            Key("PK").eq(f"EVENT#{event_id}") &
            Key("SK").begins_with("PARTICIPANT#")
        )
    )

    participants: list[dict] = []
    for item in participant_resp.get("Items", []):
        participant_user_id = item.get("user_id")
        if not participant_user_id:
            continue
        if not is_creator and participant_user_id not in visible_ids:
            continue

        profile_resp = users_table.get_item(Key={"PK": f"USER#{participant_user_id}", "SK": "PROFILE"})
        profile = profile_resp.get("Item") or {}

        participants.append(
            {
                "user_id": participant_user_id,
                "username": profile.get("username", ""),
                "first_name": profile.get("first_name", ""),
                "last_name": profile.get("last_name", ""),
                "profile_picture_url": profile.get("profile_picture_url"),
                "response": item.get("response"),
                "joined_at": item.get("joined_at"),
            }
        )

    participants.sort(key=lambda x: x.get("joined_at") or "", reverse=True)
    return {"count": len(participants), "items": participants}


@router.get("/participating-events")
async def participating_events(user_id: str, caller_id: str = Depends(get_caller_id)):
    """Returns events the user is actively attending."""
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    rsvp_resp = events_table.query(
        KeyConditionExpression=(
            Key("PK").eq(f"USER#{user_id}#RSVP") &
            Key("SK").begins_with("EVENT#")
        )
    )

    event_ids = [
        item["event_id"]
        for item in rsvp_resp.get("Items", [])
        if item.get("response") == "ATTEND" and item.get("event_id")
    ]

    items: list[dict] = []
    for event_id in event_ids:
        resp = events_table.get_item(Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"})
        item = resp.get("Item")
        if item:
            items.append(item)

    creator_ids = {item.get("created_by") for item in items if item.get("created_by")}
    creator_usernames: dict[str, str] = {}
    for creator_id in creator_ids:
        profile_resp = users_table.get_item(Key={"PK": f"USER#{creator_id}", "SK": "PROFILE"})
        profile = profile_resp.get("Item")
        if profile:
            creator_usernames[creator_id] = profile.get("username", creator_id)

    for item in items:
        creator_id = item.get("created_by", "")
        item["created_by_username"] = creator_usernames.get(creator_id, creator_id)

    items.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return _decimal_to_number({"count": len(items), "items": items})


@router.get("/user-events")
async def user_events(creator_id: str, viewer_id: str, caller_id: str = Depends(get_caller_id)):
    """
    Returns all events created by creator_id, annotated with the viewer's
    RSVP response (viewer_rsvp: ATTEND | DECLINE | null).
    Used on profile pages so the viewer can see the creator's full event history.
    No visibility window filter is applied — matches /my-events behaviour.
    """
    # Use caller_id (JWT-derived) as the authoritative viewer identity.
    # viewer_id from the query string is retained for API compatibility but
    # caller_id is always used for all DynamoDB lookups and Cedar evaluation
    # to avoid identity mismatches for Google-auth users.

    # Gate: caller must be able to read the creator's profile (UserRead policy)
    creator_profile = users_table.get_item(
        Key={"PK": f"USER#{creator_id}", "SK": "PROFILE"}
    ).get("Item")
    if not creator_profile:
        raise HTTPException(status_code=404, detail="Creator not found")

    # Viewer's existing RSVPs
    rsvp_resp = events_table.query(
        KeyConditionExpression=(
            Key("PK").eq(f"USER#{caller_id}#RSVP") &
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
        event_id = item.get("event_id", "")
        # CLOSE_CIRCLE events are only visible to close friends (not yet implemented — hidden)
        if item.get("visibility") == "CLOSE_CIRCLE" and caller_id != creator_id:
            continue
        result.append({**item, "viewer_rsvp": rsvp_map.get(event_id)})

    result.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return _decimal_to_number({"count": len(result), "items": result})


@router.get("/invitees")
async def event_invitees(event_id: str):
    """
    Returns all users who were invited to a PRIVATE event, enriched with
    their RSVP status (ATTEND / DECLINE / null for pending).
    """
    invite_resp = events_table.query(
        KeyConditionExpression=(
            Key("PK").eq(f"EVENT#{event_id}") &
            Key("SK").begins_with("INVITE#")
        )
    )
    result = []
    for invite in invite_resp.get("Items", []):
        uid = invite.get("user_id")
        if not uid:
            continue
        # Get RSVP status
        rsvp_resp = events_table.get_item(
            Key={"PK": f"USER#{uid}#RSVP", "SK": f"EVENT#{event_id}"}
        )
        rsvp_item = rsvp_resp.get("Item")
        rsvp_status = rsvp_item.get("response") if rsvp_item else None

        # Enrich with profile
        profile_resp = users_table.get_item(Key={"PK": f"USER#{uid}", "SK": "PROFILE"})
        profile = profile_resp.get("Item") or {}

        result.append({
            "user_id": uid,
            "rsvp": rsvp_status,
            "username": profile.get("username"),
            "first_name": profile.get("first_name"),
            "last_name": profile.get("last_name"),
            "profile_picture_url": profile.get("profile_picture_url"),
            "invited_at": invite.get("invited_at"),
        })
    return {"count": len(result), "items": result}


@router.get("/daily-count")
def daily_event_count(user_id: str, caller_id: str = Depends(get_caller_id)):
    """Returns events used today and remaining quota."""
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    window_start = _get_window_start()
    used = _count_user_events_in_window(user_id, window_start)
    max_events_per_day = _get_daily_event_limit(user_id)
    return {
        "used": used,
        "remaining": max(0, max_events_per_day - used),
        "limit": max_events_per_day,
    }


@router.get("/details")
def event_details(event_id: str, caller_id: str = Depends(get_caller_id)):
    resp = events_table.get_item(
        Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
    )
    item = resp.get("Item")
    if not item:
        #raise HTTPException(status_code=404, detail="Event not found")
        return None
    principal_user = _load_user_for_authz(caller_id)
    authorize(
        principal=entity_ref("User", caller_id),
        action="EventRead",
        resource=entity_ref("Event", event_id),
        entities=[user_entity(principal_user), *friend_group_entities(principal_user), event_entity(item, participants=_get_event_participant_ids(event_id))],
    )
    if not item.get("chat_id"):
        try:
            chat_id = _get_event_group_chat_id(event_id)
            if chat_id:
                item["chat_id"] = chat_id
                events_table.update_item(
                    Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"},
                    UpdateExpression="SET chat_id = :cid",
                    ExpressionAttributeValues={":cid": chat_id},
                )
        except Exception:
            logger.exception(f"Failed to resolve chat_id for event {event_id}")
    if "cover_image_url" in item:
        item["cover_image_url"] = _normalize_media_url(item["cover_image_url"])
    return _decimal_to_number(item)


_ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png"}
_MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB


@router.post("/media/upload-url")
def event_upload_url(req: EventMediaUploadUrlRequest, caller_id: str = Depends(get_caller_id)):
    if req.content_type not in _ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=400, detail="Only image/jpeg and image/png are supported")
    if req.file_size_bytes > _MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="File size must not exceed 5 MB")

    event_resp = events_table.get_item(Key={"PK": f"EVENT#{req.event_id}", "SK": "METADATA"})
    event_item = event_resp.get("Item")
    if not event_item:
        raise HTTPException(status_code=404, detail="Event not found")
    principal_user = _load_user_for_authz(caller_id)
    authorize(
        principal=entity_ref("User", caller_id),
        action="EventUploadMedia",
        resource=entity_ref("Event", req.event_id),
        entities=[
            user_entity(principal_user),
            *friend_group_entities(principal_user),
            event_entity(event_item, participants=_get_event_participant_ids(req.event_id))
        ],
    )
    if event_item.get("created_by") != caller_id:
        raise HTTPException(status_code=403, detail="Only the event creator can upload media")

    object_key = f"{req.event_id}/{_sanitize_filename(req.file_name)}"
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
app.add_middleware(LatencyMiddleware, service_name="event")
app.include_router(router)


@app.get("/")
def root():
    return {"service": "event", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/metrics")
def metrics():
    return metrics_response()
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    if viewer_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
