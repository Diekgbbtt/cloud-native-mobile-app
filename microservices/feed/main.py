import os
import time
import asyncio
from datetime import datetime, timezone

import httpx
from fastapi import FastAPI, APIRouter
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from boto3.dynamodb.conditions import Key, Attr

from dynamo import users_table, content_table, social_graph_table, events_table, daily_posts_table

DAILYPOST_SERVICE_URL = os.getenv("DAILYPOST_SERVICE_URL", "http://localhost:3006")


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class LikeRequest(BaseModel):
    content_id: str
    user_id: str


class CommentRequest(BaseModel):
    content_id: str
    user_id: str
    text: str


# ---------------------------------------------------------
# Helpers
# ---------------------------------------------------------

def _filter_active_posts(posts: list[dict]) -> list[dict]:
    """Return only posts whose expires_at is in the future."""
    now_ts = int(time.time())
    active = []
    for p in posts:
        expires_at = p.get("expires_at")
        if expires_at is None:
            continue
        try:
            if int(expires_at) > now_ts:
                active.append(p)
        except (ValueError, TypeError):
            pass
    return active


def _get_close_friends(user_id: str) -> list[str]:
    """Query SocialGraph for accepted close friends."""
    resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS") & Attr("close").eq(True),
    )
    return [item["SK"].replace("FRIEND#", "") for item in resp.get("Items", [])]


def _get_all_friends(user_id: str) -> list[str]:
    """Query SocialGraph for accepted non-close friends (close=False or unset)."""
    resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS") & Attr("close").ne(True),
    )
    return [item["SK"].replace("FRIEND#", "") for item in resp.get("Items", [])]


def _get_user_profile(user_id: str) -> dict:
    """Fetch a user profile from Users table. Returns {} on miss."""
    resp = users_table.get_item(Key={"PK": f"USER#{user_id}", "SK": "PROFILE"})
    return resp.get("Item", {})


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/feed")


@router.get("/main")
def main_feed(user_id: str):
    """Fetch all content posted by this user."""
    resp = content_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}")
    )
    return resp.get("Items", [])


@router.get("/daily-posts")
async def daily_posts(user_id: str):
    """Fetch delivered daily posts for this user by calling the dailypost service."""
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.get(f"{DAILYPOST_SERVICE_URL}/dailypost/friends-post?user_id={user_id}")
        resp.raise_for_status()
        return resp.json()


@router.get("/search")
def search(username: str):
    """Fetch a user profile by username."""
    resp = users_table.get_item(
        Key={"PK": f"USER#{username}", "SK": "PROFILE"}
    )
    return resp.get("Item")


@router.get("/inner-circle")
def get_inner_circle(user_id: str):
    """
    Inner Circle feed: aggregates active (non-expired) daily posts AND upcoming
    CLOSE_CIRCLE events from the top 15 most-active CLOSE friends
    (status=FRIENDS, close=True).

    Posts algorithm:
    1. Fetch close friends from SocialGraph
    2. For each friend query DailyPosts, keep only active (expires_at > now)
    3. Select top 15 friends by active post count
    4. Enrich each post with sender_name and sender_picture_url from Users table
    5. Return posts sorted newest first

    Events:
    - Queries each close friend's CLOSE_CIRCLE events (start_time > now)
    - Enriches with creator_username and creator_picture_url
    - Returned separately under the "events" key
    """
    friend_ids = _get_close_friends(user_id) # TODO change to 

    if not friend_ids:
        return {"count": 0, "total": 0, "inner_circle_friends": 0, "items": [], "events": []}

    # Gather active posts per friend
    friend_post_map: dict[str, list[dict]] = {}
    for fid in friend_ids:
        try:
            resp = daily_posts_table.query(
                KeyConditionExpression=Key("PK").eq(f"USER#{fid}") & Key("SK").begins_with("POST#")
            )
            active = _filter_active_posts(resp.get("Items", []))
            if active:
                friend_post_map[fid] = active
        except Exception:
            pass

    # Top 15 by post count
    top_friends = sorted(
        friend_post_map.keys(),
        key=lambda fid: len(friend_post_map[fid]),
        reverse=True,
    )[:15]

    # Enrich and collect posts
    all_posts: list[dict] = []
    for fid in top_friends:
        profile = _get_user_profile(fid)
        sender_name = profile.get("username") or profile.get("first_name") or fid
        sender_picture_url = profile.get("profile_picture_url")
        for post in friend_post_map[fid]:
            enriched = dict(post)
            enriched["sender_id"] = fid
            enriched["sender_name"] = sender_name
            enriched["sender_picture_url"] = sender_picture_url
            all_posts.append(enriched)

    all_posts.sort(key=lambda x: x.get("created_at", ""), reverse=True)

    # Collect CLOSE_CIRCLE events from all close friends
    now_iso = datetime.now(timezone.utc).isoformat()
    close_events: list[dict] = []
    for fid in friend_ids:
        try:
            resp = events_table.query(
                IndexName="CreatedByTimeIndex",
                KeyConditionExpression=Key("created_by").eq(fid) & Key("start_time").gt(now_iso),
                FilterExpression=Attr("visibility").eq("CLOSE_CIRCLE"),
            )
            for event in resp.get("Items", []):
                if event.get("created_by") == user_id:
                    continue
                profile = _get_user_profile(fid)
                event["creator_username"] = profile.get("username") or fid
                event["creator_picture_url"] = profile.get("profile_picture_url")
                close_events.append(event)
        except Exception:
            pass

    close_events.sort(key=lambda x: x.get("start_time", ""))

    return {
        "count": len(all_posts),
        "total": len(all_posts),
        "inner_circle_friends": len(top_friends) if friend_post_map else 0,
        "items": all_posts,
        "events": close_events,
    }


@router.get("/friend-circle")
def get_friend_circle(user_id: str):
    """
    Friend-circle feed: upcoming events (start_time > now) with
    visibility=FRIEND_CIRCLE from all accepted friends (status=FRIENDS,
    any close value).

    Filters applied:
    - visibility == FRIEND_CIRCLE (explicit tier match)
    - created_by != requesting user_id
    - start_time > now (upcoming only)

    Each event is enriched with creator_username and creator_picture_url.
    Returns {"count": N, "items": [...]}.
    """
    friend_ids = _get_all_friends(user_id)

    if not friend_ids:
        return {"count": 0, "items": []}

    now_iso = datetime.now(timezone.utc).isoformat()
    result_items: list[dict] = []

    for fid in friend_ids:
        try:
            resp = events_table.query(
                IndexName="CreatedByTimeIndex",
                KeyConditionExpression=Key("created_by").eq(fid) & Key("start_time").gt(now_iso),
                FilterExpression=Attr("visibility").eq("FRIEND_CIRCLE"),
            )
            for event in resp.get("Items", []):
                if event.get("created_by") == user_id:
                    continue
                profile = _get_user_profile(fid)
                event["creator_username"] = profile.get("username") or fid
                event["creator_picture_url"] = profile.get("profile_picture_url")
                result_items.append(event)
        except Exception:
            pass

    result_items.sort(key=lambda x: x.get("start_time", ""))

    return {"count": len(result_items), "items": result_items}


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="Feed Service")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router)


@app.get("/")
def root():
    return {"service": "feed", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}
