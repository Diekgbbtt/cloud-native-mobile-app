import asyncio
import base64
import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

logger = logging.getLogger(__name__)


def _sanitize_filename(name: str) -> str:
    """Strip directory traversal and restrict to safe characters."""
    return re.sub(r"[^a-zA-Z0-9._-]", "_", os.path.basename(name))

import httpx
from boto3.dynamodb.conditions import Attr, Key
from fastapi import FastAPI, APIRouter, BackgroundTasks, Depends, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from _shared.authn import get_caller_id
from _shared.authorization import authorize
from _shared.authorization_entities import daily_post_entity, daily_posts_container_entity, entity_ref, friend_group_entities, user_entity
from _shared.metrics import LatencyMiddleware, metrics_response
import json
from pydantic import BaseModel, Field
from dynamo import (
    daily_posts_table,
    dailypost_media_bucket,
    media_public_base_url,
    event_service_url,
    social_service_url,
    user_service_url,
    s3,
    sqs_client,
    events_notification_queue_url,
)


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class DailyPostEvent(BaseModel):
    event_id: str | None = None
    title: str
    description: str | None = None
    start_time: str
    scope: str = "PRIVATE"
    cover_image_url: str | None = None


class CreatePostRequest(BaseModel):
    user_id: str
    post: str = Field(..., max_length=500)
    events: list[DailyPostEvent] = []
    media_url: str | None = None
    media_type: str | None = None  # "image" or "video"


class MediaUploadUrlRequest(BaseModel):
    user_id: str
    file_name: str
    content_type: str = "image/jpeg"
    file_size_bytes: int = 0


class SharePostRequest(BaseModel):
    post_id: str
    sender_id: str
    friend_ids: list[str]


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/dailypost")


# ---------------------------------------------------------
# Window helpers
# ---------------------------------------------------------

def get_current_timestamp() -> int:
    """Returns the current UTC timestamp as integer seconds since epoch."""
    return int(datetime.now(timezone.utc).timestamp())


def is_post_expired(expires_at: int) -> bool:
    """Check if a post has expired (expires_at is in the past)."""
    return expires_at <= get_current_timestamp()


def filter_active_posts(posts: list[dict]) -> list[dict]:
    """Filter out expired posts from a list."""
    now_ts = get_current_timestamp()
    return [p for p in posts if int(p.get("expires_at", 0)) > now_ts]


# ---------------------------------------------------------
# Helpers
# ---------------------------------------------------------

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


def _jwt_for_sub(sub: str) -> str:
    payload = base64.urlsafe_b64encode(json.dumps({"sub": sub}).encode()).decode().rstrip("=")
    return f"Bearer header.{payload}.sig"


def _load_principal_user(user_id: str, authorization: str) -> dict:
    friends = []
    close_friends = []
    try:
        resp = httpx.get(f"{social_service_url}/social/friends", params={"user_id": user_id}, headers={"Authorization": authorization}, timeout=5.0)
        if resp.status_code == 200:
            for item in resp.json().get("friends", []):
                friend_id = item.get("user_id")
                if not friend_id:
                    continue
                friends.append(friend_id)
                if item.get("close"):
                    close_friends.append(friend_id)
    except Exception:
        pass
    visibility = "PRIVATE"
    account_type = "NORMAL"
    try:
        resp = httpx.get(f"{user_service_url}/user/profile", params={"user_id": user_id}, headers={"Authorization": authorization}, timeout=5.0)
        if resp.status_code == 200:
            profile = resp.json()
            visibility = str(profile.get("visibility", "PRIVATE")).upper()
            account_type = profile.get("account_type", "NORMAL")
    except Exception:
        pass
    return {
        "user_id": user_id,
        "account_type": account_type,
        "visibility": visibility,
        "status": "ENABLED",
        "friends": friends,
        "close_friends": close_friends,
    }


async def _persist_events_to_event_service(events: list[DailyPostEvent]) -> list[dict]:
    """Best-effort: call the event service to persist each event."""
    created = []
    async with httpx.AsyncClient() as client:
        for event in events:
            eid = event.event_id or str(uuid.uuid4())
            payload = {
                "event_id": eid,
                "scope": event.scope,
                "start_time": event.start_time,
                "cover_image_url": event.cover_image_url,
            }
            try:
                resp = await client.post(
                    f"{event_service_url}/event/create",
                    json=payload,
                    timeout=5.0,
                )
                if resp.status_code == 200:
                    created.append({**resp.json(), "title": event.title, "description": event.description})
                else:
                    created.append({**payload, "title": event.title, "description": event.description})
            except Exception:
                created.append({**payload, "title": event.title, "description": event.description})
    return created


async def _deliver_posts(post_id: str, recipient_ids: list[str]) -> None:
    """
    Simulate 8:30 AM morning delivery: wait 1 second then flip delivered=True
    on the delivery records already written into the DailyPosts table.
    """
    await asyncio.sleep(1)
    delivered_at = datetime.now(timezone.utc).isoformat()
    for rid in recipient_ids:
        try:
            daily_posts_table.update_item(
                Key={"PK": f"RECIPIENT#{rid}", "SK": f"POST#{post_id}"},
                UpdateExpression="SET delivered = :t, delivered_at = :d",
                ExpressionAttributeValues={":t": True, ":d": delivered_at},
            )
        except Exception:
            pass


def _get_user_posts_in_window(user_id: str, window_start: datetime) -> list[dict]:
    """Query all posts by user_id that fall within the current window."""
    resp = daily_posts_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}") & Key("SK").begins_with("POST#"),
        FilterExpression=Attr("created_at").gte(window_start.isoformat()),
    )
    items = resp.get("Items", [])
    for item in items:
        item["media_url"] = _normalize_media_url(item.get("media_url"))
    return items


def _delete_user_posts_before_window(user_id: str, window_start: datetime) -> int:
    """
    Delete all posts by user_id created before the current window start.
    Returns the number of deleted items.
    """
    count = 0
    last_key = None
    while True:
        query_kwargs: dict = {
            "KeyConditionExpression": Key("PK").eq(f"USER#{user_id}") & Key("SK").begins_with("POST#"),
            "FilterExpression": Attr("created_at").lt(window_start.isoformat()),
        }
        if last_key:
            query_kwargs["ExclusiveStartKey"] = last_key
        resp = daily_posts_table.query(**query_kwargs)
        for item in resp.get("Items", []):
            try:
                daily_posts_table.delete_item(
                    Key={"PK": item["PK"], "SK": item["SK"]}
                )
                count += 1
            except Exception:
                pass
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
    return count


# ---------------------------------------------------------
# Endpoints
# ---------------------------------------------------------

@router.post("/create")
async def create_post(req: CreatePostRequest, caller_id: str = Depends(get_caller_id), authorization: str = Header(..., alias="Authorization")):
    """
    Create a daily post with optional media and events.
    Single-table item: PK=USER#{user_id}, SK=POST#{post_id}
    
    Post remains visible for exactly 24 hours from creation (expires_at timestamp).
    DynamoDB TTL will automatically clean up expired posts.
    """
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    try:
      principal_user = _load_principal_user(caller_id, authorization)
      authorize(
          principal=entity_ref("User", caller_id),
          action="DailyPostCreate",
          resource=entity_ref("DailyPostsContainer", "daily-posts"),
          entities=[
              user_entity(principal_user),
              *friend_group_entities(principal_user),
              daily_posts_container_entity()
          ],
      )
    except Exception:
      raise HTTPException(status_code=403, detail="Cannot create post on behalf of another user")

    post_id = str(uuid.uuid4())
    now_utc = datetime.now(timezone.utc)
    created_at = now_utc.isoformat()
    
    # Calculate expiration: 24 hours from now (stored as Unix timestamp)
    expires_at = int((now_utc + timedelta(hours=24)).timestamp())

    persisted_events = await _persist_events_to_event_service(req.events)

    item = {
        "PK": f"USER#{req.user_id}",
        "SK": f"POST#{post_id}",
        "post_id": post_id,
        "user_id": req.user_id,
        "post": req.post,
        "media_url": _normalize_media_url(req.media_url),
        "media_type": req.media_type,
        "events": persisted_events,
        "created_at": created_at,
        "expires_at": expires_at,
    }

    daily_posts_table.put_item(Item=item)

    # Notify friends via the shared events_notification SQS queue so the
    # event_ping_dispatcher Lambda can push a DAILY_POST WebSocket message to
    # each friend — same mechanism used by event pings.
    if events_notification_queue_url:
        try:
            sqs_client.send_message(
                QueueUrl=events_notification_queue_url,
                MessageBody=json.dumps({
                    "event_id": post_id,
                    "creator_user_id": req.user_id,
                    "notification_type": "DAILY_POST",
                    "visibility": "FRIEND_CIRCLE",
                }),
            )
        except Exception:
            logger.exception("Failed to publish DAILY_POST notification to SQS")

    return item


@router.get("/posts")
def get_posts(user_id: str, caller_id: str = Depends(get_caller_id)):
    """
    Fetch all active (non-expired) daily posts created by a user.
    Only returns posts that haven't passed their 24-hour expiration timestamp.
    """
    try:
        response = daily_posts_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{caller_id}") & Key("SK").begins_with("POST#")
        )
        posts = response.get("Items", [])
    except Exception:
        return {"count": 0, "items": []}
    
    # Filter out expired posts
    active_posts = filter_active_posts(posts)
    return {"count": len(active_posts), "items": active_posts}


@router.get("/profile-post")
async def get_profile_post(viewer_id: str, target_user_id: str, caller_id: str = Depends(get_caller_id), authorization: str = Header(..., alias="Authorization")):
    """
    Returns the target user's most recent active (non-expired) Daily Post.
    Post must not have passed its 24-hour expiration timestamp (expires_at > now).
    
    Access rules:
    1. If viewer == target → return most recent active post
    2. If target user has visibility="public" → return most recent active post (bypass friendship check)
    3. If target user has visibility="private":
       - Check if viewer and target are confirmed friends
       - If NOT friends → return HTTP 403 Forbidden "Account is private."
       - If friends → return most recent active post
    4. If no active post exists → return {"post": null}
    
    Note: Expired posts (expires_at <= current_timestamp) are filtered out automatically.
    """
    # Allow self access
    if viewer_id == target_user_id:
        try:
            response = daily_posts_table.query(
                KeyConditionExpression=Key("PK").eq(f"USER#{target_user_id}") & Key("SK").begins_with("POST#")
            )
            posts = response.get("Items", [])
        except Exception:
            return {"post": None}
        
        active_posts = filter_active_posts(posts)
        if not active_posts:
            return {"post": None}
        active_posts.sort(key=lambda x: x.get("created_at", ""), reverse=True)
        principal_user = _load_principal_user(caller_id, authorization)
        authorize(
            principal=entity_ref("User", caller_id),
            action="DailyPostReadOwn",
            resource=entity_ref("DailyPost", active_posts[0]["post_id"]),
            entities=[
                user_entity(principal_user),
                *friend_group_entities(principal_user),
                daily_post_entity(active_posts[0])
            ],
        )
        return {"post": active_posts[0]}

    # Fetch target user's profile and evaluate privacy from boolean is_public.
    target_is_public = False
    try:
        async with httpx.AsyncClient() as client:
            user_resp = await client.get(
                f"{user_service_url}/user/profile",
                params={"user_id": target_user_id},
                headers={"Authorization": authorization},
                timeout=5.0,
            )
            if user_resp.status_code == 200:
                user_data = user_resp.json()
                is_public_raw = user_data.get("is_public", False)

                if isinstance(is_public_raw, bool):
                    target_is_public = is_public_raw is True
                elif isinstance(is_public_raw, str):
                    target_is_public = is_public_raw.strip().lower() == "true"
                else:
                    target_is_public = False

                # Backward compatibility for profiles that only have visibility.
                if not target_is_public:
                    visibility = user_data.get("visibility", "private")
                    if isinstance(visibility, str):
                        target_is_public = visibility.strip().lower() == "public"
    except Exception:
        pass

    # If profile is private, enforce friendship check.
    # Use caller_id (JWT sub) as user_id so the social service identity check
    # passes, and forward the Authorization header which social service now requires.
    if not target_is_public:
        are_friends = False
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{social_service_url}/social/status",
                    params={"user_id": caller_id, "other_user_id": target_user_id},
                    headers={"Authorization": authorization},
                    timeout=5.0,
                )
                if resp.status_code == 200:
                    status = resp.json().get("status", "NONE")
                    are_friends = (status == "FRIENDS")
        except Exception:
            pass

        # If not friends and profile is private, deny access with 403
        if not are_friends:
            raise HTTPException(
                status_code=403,
                detail="Account is private."
            )

    # Fetch the target user's most recent active post
    # filter_active_posts() handles expiry: post.expires_at > current_timestamp
    try:
        response = daily_posts_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{target_user_id}") & Key("SK").begins_with("POST#")
        )
        posts = response.get("Items", [])
    except Exception:
        return {"post": None}
    
    active_posts = filter_active_posts(posts)
    if not active_posts:
        return {"post": None}

    # Return the most recent post
    active_posts.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    target_post = active_posts[0]
    principal_user = _load_principal_user(caller_id, authorization)
    authorize(
        principal=entity_ref("User", caller_id),
        action="DailyPostReadUserPost",
        resource=entity_ref("DailyPost", target_post["post_id"]),
        entities=[
            user_entity(principal_user),
            *friend_group_entities(principal_user),
            daily_post_entity(target_post, owner_visibility="PUBLIC" if target_is_public else "PRIVATE"),
        ],
    )
    return {"post": target_post}


_ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png"}
_MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB


@router.post("/media/upload-url")
def media_upload_url(req: MediaUploadUrlRequest, caller_id: str = Depends(get_caller_id)):
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    if req.content_type not in _ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=400, detail="Only image/jpeg and image/png are supported")
    if req.file_size_bytes > _MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="File size must not exceed 5 MB")

    object_key = f"{req.user_id}/{_sanitize_filename(req.file_name)}"

    upload_url = s3.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": dailypost_media_bucket,
            "Key": object_key,
            "ContentType": req.content_type,
        },
        ExpiresIn=900,
    )

    # Replace internal docker hostname with localhost so browsers can reach it
    client_upload_url = upload_url.replace("host.docker.internal", "localhost")

    return {
        "bucket": dailypost_media_bucket,
        "object_key": object_key,
        "upload_url": client_upload_url,
        "public_url": _public_media_url(dailypost_media_bucket, object_key),
        "expires_in_seconds": 900,
    }


@router.post("/share")
async def share_post(req: SharePostRequest, background_tasks: BackgroundTasks, caller_id: str = Depends(get_caller_id)):
    """
    Share a daily post with up to 10 friends.
    Writes delivery records into the same DailyPosts table:
      PK=RECIPIENT#{friend_id}, SK=POST#{post_id}
    Delivery is simulated: records are marked delivered after a 1-second delay
    (production would schedule for next morning at 8:30 AM).
    """
    if req.sender_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    if len(req.friend_ids) > 15:
        raise HTTPException(
            status_code=400,
            detail="Cannot share with more than 15 friends",
        )
    if len(req.friend_ids) == 0:
        raise HTTPException(status_code=400, detail="Provide at least one friend_id")

    # Verify post exists
    post_item = daily_posts_table.get_item(
        Key={"PK": f"USER#{req.sender_id}", "SK": f"POST#{req.post_id}"}
    ).get("Item")
    if not post_item:
        raise HTTPException(status_code=404, detail="Post not found")

    scheduled_at = datetime.now(timezone.utc).isoformat()

    for friend_id in req.friend_ids:
        record = {
            "PK": f"RECIPIENT#{friend_id}",
            "SK": f"POST#{req.post_id}",
            "post_id": req.post_id,
            "sender_id": req.sender_id,
            "post": post_item.get("post", ""),
            "media_url": post_item.get("media_url"),
            "media_type": post_item.get("media_type"),
            "events": post_item.get("events", []),
            "created_at": post_item.get("created_at"),
            "scheduled_at": scheduled_at,
            "delivered": False,
            "delivered_at": None,
        }
        daily_posts_table.put_item(Item=record)

    # Schedule delivery after 1-second delay (simulates 8:30 AM morning delivery)
    background_tasks.add_task(_deliver_posts, req.post_id, req.friend_ids)

    return {
        "shared": True,
        "post_id": req.post_id,
        "recipient_count": len(req.friend_ids),
        "scheduled_at": scheduled_at,
        "delivery_note": "Posts will be delivered after 1 second (simulated morning delivery)",
    }


@router.get("/friends-post")
async def get_friends_posts(user_id: str, caller_id: str = Depends(get_caller_id), authorization: str = Header(..., alias="Authorization")):
    """
    Returns active (non-expired) daily posts from ALL friends sorted newest first.
    Enriches each post with the sender's name and profile picture from the user service.
    Returns up to 50 posts.
    """
    # 1. Resolve ALL friends via social service
    friend_ids: list[str] = []
    try:
        async with httpx.AsyncClient() as client:
            resp = await client.get(
                f"{social_service_url}/social/friends",
                params={"user_id": user_id},
                headers={"Authorization": authorization},
                timeout=5.0,
            )
            if resp.status_code == 200:
                for f in resp.json().get("friends", []):
                    fid = f.get("user_id")
                    if not fid:
                        continue
                    friend_ids.append(fid)
    except Exception:
        pass

    if not friend_ids:
        return {"count": 0, "total": 0, "items": []}

    # 2. Fetch user profiles concurrently for name + picture enrichment
    profiles: dict[str, dict] = {}
    try:
        async with httpx.AsyncClient() as client:
            responses = await asyncio.gather(
                *[
                    client.get(
                        f"{user_service_url}/user/profile",
                        params={"user_id": fid},
                        headers={"Authorization": authorization},
                        timeout=5.0,
                    )
                    for fid in friend_ids
                ],
                return_exceptions=True,
            )
        for fid, r in zip(friend_ids, responses):
            if isinstance(r, Exception):
                continue
            if r.status_code == 200:
                data = r.json()
                profiles[fid] = {
                    "sender_name": data.get("username") or data.get("first_name") or fid,
                    "sender_picture_url": data.get("profile_picture_url"),
                }
    except Exception:
        pass

    # 3. Query each friend's active posts (within 24 hours)
    all_posts: list[dict] = []
    for fid in friend_ids:
        try:
            response = daily_posts_table.query(
                KeyConditionExpression=Key("PK").eq(f"USER#{fid}") & Key("SK").begins_with("POST#")
            )
            posts = response.get("Items", [])
            active_posts = filter_active_posts(posts)
            for item in active_posts:
                profile = profiles.get(fid, {})
                item["sender_id"] = fid
                item["sender_name"] = profile.get("sender_name", fid)
                item["sender_picture_url"] = profile.get("sender_picture_url")
                all_posts.append(item)
        except Exception:
            pass

    # 4. Sort newest first, cap at 50
    all_posts.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    capped = all_posts[:50]
    return {"count": len(capped), "total": len(all_posts), "items": capped}


@router.post("/cleanup")
async def cleanup_expired_posts(caller_id: str = Depends(get_caller_id)):
    """
    Admin/scheduled endpoint: scans the DailyPosts table and deletes all expired posts
    (where expires_at <= current UTC timestamp).
    
    In production, DynamoDB TTL should handle this automatically.
    This endpoint is provided as a manual cleanup utility.
    Returns a count of deleted items.
    """
    now_ts = get_current_timestamp()
    deleted = 0

    # Scan only USER# partition keys
    last_key = None
    while True:
        scan_kwargs: dict = {
            "FilterExpression": (
                Attr("PK").begins_with("USER#") &
                Attr("expires_at").lte(now_ts)
            )
        }
        if last_key:
            scan_kwargs["ExclusiveStartKey"] = last_key

        result = daily_posts_table.scan(**scan_kwargs)
        items = result.get("Items", [])
        for item in items:
            try:
                daily_posts_table.delete_item(
                    Key={"PK": item["PK"], "SK": item["SK"]}
                )
                deleted += 1
            except Exception:
                pass

        last_key = result.get("LastEvaluatedKey")
        if not last_key:
            break

    return {"deleted": deleted}


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="Daily Post Service")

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
app.add_middleware(LatencyMiddleware, service_name="dailypost")
app.include_router(router)


@app.get("/")
def root():
    return {"service": "dailypost", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/metrics")
def metrics():
    return metrics_response()
    if viewer_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    _ = caller_id
