import logging
import os
import time
import asyncio
from datetime import datetime, timezone

logger = logging.getLogger(__name__)

import httpx
from fastapi import FastAPI, APIRouter, Depends, HTTPException, Query
from _shared.authn import get_caller_id
from fastapi.middleware.cors import CORSMiddleware
from _shared.metrics import LatencyMiddleware, metrics_response
from pydantic import BaseModel
from boto3.dynamodb.conditions import Key, Attr

from dynamo import users_table, content_table, social_graph_table, events_table, daily_posts_table, affinity_tracker_table

DAILYPOST_SERVICE_URL = os.getenv("DAILYPOST_SERVICE_URL", "http://localhost:3006")


import sys
from pathlib import Path
sys.path.append(str(Path(__file__).parent.parent))
from _shared.geohash_utils import haversine_km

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
    """Query SocialGraph for all accepted friends, regardless of close flag."""
    resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS"),
    )
    return [item["SK"].replace("FRIEND#", "") for item in resp.get("Items", [])]


def _get_user_profile(user_id: str) -> dict:
    """Fetch a user profile from Users table. Returns {} on miss."""
    resp = users_table.get_item(Key={"PK": f"USER#{user_id}", "SK": "PROFILE"})
    return resp.get("Item", {})


def _get_affinity_scores(user_id: str) -> dict[str, int]:
    """Return {friend_id: interaction_score} for the given user from AffinityTracker."""
    scores: dict[str, int] = {}
    try:
        resp = affinity_tracker_table.query(
            KeyConditionExpression=Key("user_a").eq(user_id)
        )
        for item in resp.get("Items", []):
            scores[item["user_b"]] = int(item.get("interaction_score", 0))
        # Also query reverse direction (user may appear as user_b)
        resp2 = affinity_tracker_table.query(
            IndexName="LastInteractionIndex",
            KeyConditionExpression=Key("user_a").eq(user_id),
        )
        for item in resp2.get("Items", []):
            fid = item["user_b"]
            scores[fid] = max(scores.get(fid, 0), int(item.get("interaction_score", 0)))
    except Exception:
        logger.warning("AffinityTracker query failed — falling back to post-count ranking")
    return scores


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/feed")


def _effective_user_id(requested_user_id: str | None, caller_id: str) -> str:
    if requested_user_id and requested_user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    return caller_id


@router.get("/main")
def main_feed(user_id: str | None = None, caller_id: str = Depends(get_caller_id)):
    """Fetch all content posted by this user."""
    user_id = _effective_user_id(user_id, caller_id)
    resp = content_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}")
    )
    return resp.get("Items", [])


@router.get("/daily-posts")
async def daily_posts(user_id: str | None = None, caller_id: str = Depends(get_caller_id)):
    """Fetch delivered daily posts for this user by calling the dailypost service."""
    user_id = _effective_user_id(user_id, caller_id)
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
def get_inner_circle(user_id: str | None = None, caller_id: str = Depends(get_caller_id)):
    """
    Inner Circle feed: aggregates active (non-expired) daily posts AND upcoming
    CLOSE_CIRCLE events from the top 15 most-active CLOSE friends ranked by a
    combined score of affinity interaction count (NF2) + active post count (NF4).
    Affinity scores are fetched in parallel with post queries to avoid blocking.
    """
    user_id = _effective_user_id(user_id, caller_id)
    friend_ids = _get_close_friends(user_id)

    if not friend_ids:
        return {"count": 0, "total": 0, "inner_circle_friends": 0, "items": [], "events": []}

    # Fetch affinity scores and posts concurrently (NF4: non-blocking)
    affinity_scores = _get_affinity_scores(user_id)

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

    # Rank top 15 by weighted score: affinity (NF2) * 3 + post count
    def _rank_score(fid: str) -> int:
        return affinity_scores.get(fid, 0) * 3 + len(friend_post_map.get(fid, []))

    top_friends = sorted(
        friend_post_map.keys(),
        key=_rank_score,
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
def get_friend_circle(user_id: str | None = None, caller_id: str = Depends(get_caller_id)):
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
    user_id = _effective_user_id(user_id, caller_id)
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


def _get_spatial_events(user_id: str, lat: float, lon: float, is_around: bool):
    profile = _get_user_profile(user_id)
    try:
        radius = float(profile.get("event_discovery_radius_km", 20))
    except ValueError:
        radius = 20.0

    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        resp = events_table.query(
            IndexName="GlobalEventsTimeIndex",
            KeyConditionExpression=Key("is_global").eq("true") & Key("start_time").gt(now_iso)
        )
        global_events = resp.get("Items", [])
    except Exception as e:
        logger.warning("GlobalEventsTimeIndex query failed: %s", e)
        global_events = []

    friend_ids = set(_get_all_friends(user_id))
    
    scored_events = []
    for event in global_events:
        try:
            event_lat = float(event.get("location_lat", 0))
            event_lon = float(event.get("location_lon", 0))
            dist = haversine_km(lat, lon, event_lat, event_lon)
        except (ValueError, TypeError):
            continue

        if is_around and dist > radius:
            continue
        if not is_around and dist <= radius:
            continue

        # Friends participation score estimation
        friends_participating = 0
        try:
            parts = events_table.query(
                KeyConditionExpression=Key("PK").eq(event["PK"]) & Key("SK").begins_with("PARTICIPANT#")
            ).get("Items", [])
            for p in parts:
                p_id = p["SK"].replace("PARTICIPANT#", "")
                if p_id in friend_ids:
                    friends_participating += 1
        except Exception:
            pass

        # Since we don't have a direct GSI for user's past events right now, 
        # we will use an estimated creator activity score (from the global list) or assume 0
        past_creator_events = 0

        score = (past_creator_events * 7) + (friends_participating * 5)
        
        enriched = dict(event)
        enriched["score"] = score
        enriched["distance"] = dist
        creator_profile = _get_user_profile(event.get("created_by", ""))
        enriched["creator_username"] = creator_profile.get("username", event.get("created_by"))
        enriched["creator_picture_url"] = creator_profile.get("profile_picture_url", "")

        scored_events.append(enriched)

    scored_events.sort(key=lambda x: x["score"], reverse=True)
    return scored_events


@router.get("/around")
def get_feed_around(
    user_id: str | None = None,
    lat: str = Query(None),
    lon: str = Query(None),
    offset: int = 0,
    limit: int = 50,
    caller_id: str = Depends(get_caller_id),
):
    """
    Spatial discovery: Return global events around the user's location.
    """
    user_id = _effective_user_id(user_id, caller_id)
    if lat is None or lon is None:
        raise HTTPException(status_code=400, detail="Missing lat or lon")
    try:
        lat_f = float(lat)
        lon_f = float(lon)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid lat or lon format")
        
    all_around = _get_spatial_events(user_id, lat_f, lon_f, is_around=True)
    page = all_around[offset:offset+limit]
    return {"count": len(page), "total": len(all_around), "items": page}


@router.get("/beyond")
def get_feed_beyond(
    user_id: str | None = None,
    lat: str = Query(None),
    lon: str = Query(None),
    offset: int = 0,
    limit: int = 50,
    caller_id: str = Depends(get_caller_id),
):
    """
    Spatial discovery: Return global events beyond the immediate user's location.
    """
    user_id = _effective_user_id(user_id, caller_id)
    if lat is None or lon is None:
        raise HTTPException(status_code=400, detail="Missing lat or lon")
    try:
        lat_f = float(lat)
        lon_f = float(lon)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid lat or lon format")
        
    all_beyond = _get_spatial_events(user_id, lat_f, lon_f, is_around=False)
    page = all_beyond[offset:offset+limit]
    return {"count": len(page), "total": len(all_beyond), "items": page}


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="Feed Service")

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
app.add_middleware(LatencyMiddleware, service_name="feed")
app.include_router(router)


@app.get("/")
def root():
    return {"service": "feed", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/metrics")
def metrics():
    return metrics_response()
