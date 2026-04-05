import asyncio
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import httpx
from boto3.dynamodb.conditions import Attr, Key
from fastapi import FastAPI, APIRouter, BackgroundTasks, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dynamo import (
    daily_posts_table,
    dailypost_media_bucket,
    media_public_base_url,
    event_service_url,
    social_service_url,
    user_service_url,
    s3,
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
    post: str
    events: list[DailyPostEvent] = []
    media_url: str | None = None
    media_type: str | None = None  # "image" or "video"


class MediaUploadUrlRequest(BaseModel):
    user_id: str
    file_name: str
    content_type: str = "image/jpeg"


class SharePostRequest(BaseModel):
    post_id: str
    sender_id: str
    friend_ids: list[str]


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/dailypost")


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


@router.post("/create")
async def create_post(req: CreatePostRequest):
    """
    Create a daily post with optional media and events.
    Single-table item: PK=USER#{user_id}, SK=POST#{post_id}

    Also persists any attached events to the event service.
    """
    post_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()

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
    }

    daily_posts_table.put_item(Item=item)
    return item


@router.get("/posts")
def get_posts(user_id: str):
    """
    Fetch all daily posts created by a user.
    Queries: PK=USER#{user_id}, SK begins_with POST#
    """
    resp = daily_posts_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}") & Key("SK").begins_with("POST#"),
    )
    items = resp.get("Items", [])
    for item in items:
        item["media_url"] = _normalize_media_url(item.get("media_url"))
    return {"count": len(items), "items": items}


@router.post("/media/upload-url")
def media_upload_url(req: MediaUploadUrlRequest):
    """
    Generate a presigned S3 PUT URL for uploading post media (image or video).
    """
    object_key = f"{req.user_id}/{req.file_name}"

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
async def share_post(req: SharePostRequest, background_tasks: BackgroundTasks):
    """
    Share a daily post with up to 10 friends.
    Writes delivery records into the same DailyPosts table:
      PK=RECIPIENT#{friend_id}, SK=POST#{post_id}
    Delivery is simulated: records are marked delivered after a 5-second delay
    (production would schedule for next morning at 8:30 AM).
    """
    if len(req.friend_ids) > 10:
        raise HTTPException(
            status_code=400,
            detail="Cannot share with more than 10 friends",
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


@router.get("/feed")
async def get_feed(user_id: str):
    """
    Pull-based feed: automatically aggregates today's daily posts from all friends.
    Calls the social service to resolve friends, then queries each friend's posts
    from the last 24 hours. Enriches each post with the sender's name and profile
    picture from the user service. Returns up to 50 posts sorted newest first.
    """
    # 1. Resolve friends via social service
    friend_ids: list[str] = []
    try:
        async with httpx.AsyncClient() as client:
            resp = await client.get(
                f"{social_service_url}/social/friends",
                params={"user_id": user_id},
                timeout=5.0,
            )
            if resp.status_code == 200:
                friend_ids = [f["friend_id"] for f in resp.json().get("friends", [])]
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

    # 3. Query each friend's posts from the last 24 hours
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
    all_posts: list[dict] = []
    for fid in friend_ids:
        try:
            query_resp = daily_posts_table.query(
                KeyConditionExpression=Key("PK").eq(f"USER#{fid}") & Key("SK").begins_with("POST#"),
                FilterExpression=Attr("created_at").gte(cutoff),
            )
            for item in query_resp.get("Items", []):
                item["media_url"] = _normalize_media_url(item.get("media_url"))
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


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="Daily Post Service")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router)


@app.get("/")
def root():
    return {"service": "dailypost", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}
