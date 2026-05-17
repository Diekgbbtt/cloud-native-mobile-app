import asyncio
import base64
import logging
from datetime import datetime, timezone
from decimal import Decimal
import json

from botocore.exceptions import ClientError
from boto3.dynamodb.conditions import Key, Attr
from fastapi import FastAPI, APIRouter, Depends, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from _shared.authn import get_caller_id
from _shared.authorization import authorize
from _shared.authorization_entities import entity_ref, user_entity, friend_group_entities
from _shared.metrics import LatencyMiddleware, metrics_response
from pydantic import BaseModel
import httpx
import json
import traceback
import os

logger = logging.getLogger(__name__)
import boto3
import time
import urllib.request

from botocore.exceptions import ClientError as BotoClientError
from dynamo import social_graph_table, users_table, connections_table, notifications_table


USER_SERVICE_URL = os.getenv("USER_SERVICE_URL", "http://localhost:3001")
WS_EXECUTE_API_ENDPOINT = os.getenv("WS_EXECUTE_API_ENDPOINT") or None


# ---------------------------------------------------------
# Notification dispatch helpers
# ---------------------------------------------------------

def _get_active_connection(recipient_id: str) -> str | None:
    """Return the first active WebSocket connection ID for a user, or None."""
    try:
        resp = connections_table.query(
            IndexName="UserConnectionsIndex",
            KeyConditionExpression=Key("SK").eq(f"USER#{recipient_id}"),
            FilterExpression=Attr("status").eq("ACTIVE"),
        )
        items = resp.get("Items", [])
        if items:
            return items[0]["PK"].removeprefix("CONNECTION#")
    except Exception as exc:
        print(f"[SOCIAL_SVC] _get_active_connection error: {exc}")
    return None


def _get_device_token(recipient_id: str) -> str | None:
    """Return the Expo push token for a user, or None."""
    try:
        item = users_table.get_item(
            Key={"PK": f"USER#{recipient_id}", "SK": "DEVICE_TOKEN#ios"}
        ).get("Item", {})
        return item.get("expo_token")
    except Exception as exc:
        print(f"[SOCIAL_SVC] _get_device_token error: {exc}")
    return None


def _post_to_ws(connection_id: str, data: dict) -> bool:
    if not WS_EXECUTE_API_ENDPOINT:
        return False
    try:
        client = boto3.client("apigatewaymanagementapi", endpoint_url=WS_EXECUTE_API_ENDPOINT)
        client.post_to_connection(ConnectionId=connection_id, Data=json.dumps(data).encode())
        return True
    except Exception as exc:
        code = getattr(getattr(exc, "response", {}).get("Error", {}), "get", lambda k: None)("Code")
        if code not in ("GoneException", "410"):
            print(f"[SOCIAL_SVC] _post_to_ws error: {exc}")
        return False


def _send_expo_push(expo_token: str, data: dict) -> str | None:
    try:
        payload = json.dumps({"to": expo_token, "data": data, "sound": "default"}).encode()
        req = urllib.request.Request(
            "https://exp.host/--/api/v2/push/send",
            data=payload,
            headers={"Content-Type": "application/json", "Accept": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=10) as r:  # nosec B310
            return json.loads(r.read()).get("data", {}).get("id")
    except Exception as exc:
        print(f"[SOCIAL_SVC] _send_expo_push error: {exc}")
    return None


def _dispatch_friend_request_notification(from_user_id: str, to_user_id: str, sender_name: str) -> None:
    """Fire-and-forget: write to Notifications table + real-time delivery."""
    try:
        ts = int(time.time() * 1000)
        data = {"type": "FRIEND_REQUEST", "reference_id": from_user_id}

        connection_id = _get_active_connection(to_user_id)
        receipt_id = None
        if connection_id:
            _post_to_ws(connection_id, data)
        else:
            expo_token = _get_device_token(to_user_id)
            if expo_token:
                receipt_id = _send_expo_push(expo_token, data)

        notif: dict = {
            "PK": f"USER#{to_user_id}",
            "SK": f"NOTIF#{ts}",
            "type": "FRIEND_REQUEST",
            "reference_id": from_user_id,
            "message": f"{sender_name} sent you a friend request.",
            "is_read": False,
        }
        if receipt_id:
            notif["receipt_id"] = receipt_id
            notif["delivery_verified"] = False
        notifications_table.put_item(Item=notif)
        print(f"[SOCIAL_SVC] Notification dispatched: FRIEND_REQUEST → USER#{to_user_id}")
    except Exception as exc:
        print(f"[SOCIAL_SVC] _dispatch_friend_request_notification error: {exc}")


# ---------------------------------------------------------
# Utilities
# ---------------------------------------------------------

def convert_decimals(obj):
    """
    Recursively convert Decimal objects to float/int for JSON serialization.
    DynamoDB returns numbers as Decimal, which json.dumps() cannot serialize.
    """
    if isinstance(obj, list):
        return [convert_decimals(i) for i in obj]
    elif isinstance(obj, dict):
        return {k: convert_decimals(v) for k, v in obj.items()}
    elif isinstance(obj, Decimal):
        # Convert Decimal to int if it's a whole number, otherwise float
        if obj % 1 == 0:
            return int(obj)
        return float(obj)
    return obj


def _jwt_for_sub(sub: str) -> str:
    payload = base64.urlsafe_b64encode(json.dumps({"sub": sub}).encode()).decode().rstrip("=")
    return f"Bearer header.{payload}.sig"


async def _load_caller_profile(caller_id: str, authorization: str) -> dict:
    """Resolve canonical user_id and real attributes from the user service for the JWT sub."""
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.get(
            f"{USER_SERVICE_URL}/user/profile?user_id={caller_id}",
            headers={"Authorization": authorization},
        )
    if resp.status_code != 200:
        raise HTTPException(status_code=403, detail="Forbidden")
    return resp.json()


def _load_principal_user(user_id: str) -> dict:
    friends_resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS"),
    )
    friends = []
    close_friends = []
    for item in friends_resp.get("Items", []):
        friend_id = item.get("SK", "").removeprefix("FRIEND#")
        if not friend_id:
            continue
        friends.append(friend_id)
        if item.get("close") is True:
            close_friends.append(friend_id)
    return {
        "user_id": user_id,
        "account_type": "NORMAL",
        "visibility": "PRIVATE",
        "status": "ENABLED",
        "friends": friends,
        "close_friends": close_friends,
    }


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class FriendRequestBody(BaseModel):
    from_user_id: str
    to_user_id: str


class FriendActionBody(BaseModel):
    friend_id: str
    user_id: str | None = None  # ignored: caller identity is taken from the JWT sub


class ToggleCloseBody(BaseModel):
    friend_id: str
    close: bool
    user_id: str | None = None  # ignored: caller identity is taken from the JWT sub


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/social")


@router.post("/request")
def send_friend_request(req: FriendRequestBody, caller_id: str = Depends(get_caller_id)):
    """Send a friend request. Creates a PENDING entry on both sides."""
    try:
        if req.from_user_id != caller_id:
            raise HTTPException(status_code=403, detail="Forbidden")
        authorize(
            principal=entity_ref("User", caller_id),
            action="SocialSendRequest",
            resource=entity_ref("User", req.to_user_id),
            entities=[user_entity(_load_principal_user(caller_id))],
        )
        if req.from_user_id == req.to_user_id:
            raise HTTPException(status_code=400, detail="Cannot send a friend request to yourself")

        existing = social_graph_table.get_item(
            Key={"PK": f"USER#{req.from_user_id}", "SK": f"FRIEND#{req.to_user_id}"}
        ).get("Item")
        if existing:
            raise HTTPException(status_code=409, detail="Friendship or request already exists")

        now = datetime.now(timezone.utc).isoformat()
        social_graph_table.put_item(Item={
            "PK": f"USER#{req.from_user_id}",
            "SK": f"FRIEND#{req.to_user_id}",
            "status": "PENDING",
            "initiated_by": req.from_user_id,
            "created_at": now,
        })
        social_graph_table.put_item(Item={
            "PK": f"USER#{req.to_user_id}",
            "SK": f"FRIEND#{req.from_user_id}",
            "status": "PENDING",
            "initiated_by": req.from_user_id,
            "created_at": now,
        })
        # Resolve sender display name (best-effort; don't block on failure)
        sender_name = req.from_user_id
        try:
            with httpx.Client(timeout=3.0) as client:
                profile_resp = client.get(
                    f"{USER_SERVICE_URL}/user/profile?user_id={req.from_user_id}",
                    headers={"Authorization": "Bearer system-service"},
                )
                if profile_resp.status_code == 200:
                    p = profile_resp.json()
                    first = p.get("first_name", "")
                    last = p.get("last_name", "")
                    sender_name = f"{first} {last}".strip() or p.get("username") or req.from_user_id
        except Exception:
            pass

        _dispatch_friend_request_notification(req.from_user_id, req.to_user_id, sender_name)

        return {"status": "PENDING", "from_user_id": req.from_user_id, "to_user_id": req.to_user_id}
    except HTTPException:
        raise
    except Exception as e:
        print(f"[SOCIAL_SVC] Error sending friend request: {type(e).__name__}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to send request: {str(e)}")


@router.post("/accept")
def accept_friend_request(req: FriendActionBody, caller_id: str = Depends(get_caller_id)):
    """Accept a received friend request. Both sides become FRIENDS."""
    try:
        requester_item = social_graph_table.get_item(
            Key={"PK": f"USER#{req.friend_id}", "SK": f"FRIEND#{caller_id}"}
        ).get("Item")
        if not requester_item or requester_item.get("status") != "PENDING":
            raise HTTPException(status_code=404, detail="Pending friend request not found")
        if requester_item.get("initiated_by") != req.friend_id:
            raise HTTPException(status_code=400, detail="No incoming request from this user")
        authorize(
            principal=entity_ref("User", caller_id),
            action="SocialAcceptRequest",
            resource=entity_ref("User", req.friend_id),
            entities=[user_entity(_load_principal_user(caller_id))],
            context={"is_incoming_request": {"boolean": True}},
        )

        for pk_user, sk_user in [
            (caller_id, req.friend_id),
            (req.friend_id, caller_id),
        ]:
            social_graph_table.update_item(
                Key={"PK": f"USER#{pk_user}", "SK": f"FRIEND#{sk_user}"},
                UpdateExpression="SET #s = :s REMOVE initiated_by",
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={":s": "FRIENDS"},
            )
        return {"status": "FRIENDS", "user_id": caller_id, "friend_id": req.friend_id}
    except HTTPException:
        raise
    except Exception as e:
        print(f"[SOCIAL_SVC] Error accepting friend request: {type(e).__name__}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to accept request: {str(e)}")


@router.post("/reject")
def reject_friend_request(req: FriendActionBody, caller_id: str = Depends(get_caller_id)):
    """Reject a received friend request. Removes both PENDING entries."""
    try:
        requester_item = social_graph_table.get_item(
            Key={"PK": f"USER#{req.friend_id}", "SK": f"FRIEND#{caller_id}"}
        ).get("Item")
        if not requester_item or requester_item.get("status") != "PENDING":
            raise HTTPException(status_code=404, detail="Pending friend request not found")
        if requester_item.get("initiated_by") != req.friend_id:
            raise HTTPException(status_code=400, detail="No incoming request from this user")
        principal_user = _load_principal_user(caller_id)
        authorize(
            principal=entity_ref("User", caller_id),
            action="SocialRejectRequest",
            resource=entity_ref("User", req.friend_id),
            entities=[
                user_entity(principal_user),
                *friend_group_entities(principal_user)
            ],
            context={"is_incoming_request": {"boolean": True}},
        )

        social_graph_table.delete_item(Key={"PK": f"USER#{caller_id}", "SK": f"FRIEND#{req.friend_id}"})
        social_graph_table.delete_item(Key={"PK": f"USER#{req.friend_id}", "SK": f"FRIEND#{caller_id}"})
        return {"status": "REJECTED", "user_id": caller_id, "friend_id": req.friend_id}
    except HTTPException:
        raise
    except Exception as e:
        print(f"[SOCIAL_SVC] Error rejecting friend request: {type(e).__name__}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to reject request: {str(e)}")


@router.delete("/friendship")
def delete_friendship(req: FriendActionBody, caller_id: str = Depends(get_caller_id)):
    """Remove an existing friendship. Deletes both sides."""
    try:
        existing = social_graph_table.get_item(
            Key={"PK": f"USER#{caller_id}", "SK": f"FRIEND#{req.friend_id}"}
        ).get("Item")
        if not existing or existing.get("status") != "FRIENDS":
            raise HTTPException(status_code=404, detail="Friendship not found")
        authorize(
            principal=entity_ref("User", caller_id),
            action="SocialDeleteFriend",
            resource=entity_ref("User", req.friend_id),
            entities=[user_entity(_load_principal_user(caller_id))],
        )

        social_graph_table.delete_item(Key={"PK": f"USER#{caller_id}", "SK": f"FRIEND#{req.friend_id}"})
        social_graph_table.delete_item(Key={"PK": f"USER#{req.friend_id}", "SK": f"FRIEND#{caller_id}"})
        return {"deleted": True, "user_id": caller_id, "friend_id": req.friend_id}
    except HTTPException:
        raise
    except Exception as e:
        print(f"[SOCIAL_SVC] Error deleting friendship: {type(e).__name__}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to delete friendship: {str(e)}")


@router.get("/friends")
def get_friends(user_id: str, caller_id: str = Depends(get_caller_id), authorization: str = Header(..., alias="Authorization")):
    """Return all accepted friends for a user with enriched profile data."""
    try:
        if user_id != caller_id:
            raise HTTPException(status_code=403, detail="Forbidden")
        principal_user = _load_principal_user(caller_id)
        authorize(
            principal=entity_ref("User", caller_id),
            action="SocialReadFriends",
            resource=entity_ref("User", user_id),
            entities=[
                user_entity(principal_user),
                *friend_group_entities(principal_user)
            ],
        )
        resp = social_graph_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
            FilterExpression=Attr("status").eq("FRIENDS"),
        )
        friends = []
        close_by_id: dict[str, bool] = {}
        for item in resp.get("Items", []):
            try:
                friend_id = item.get("SK", "").removeprefix("FRIEND#")
                friends.append(friend_id)
                close_by_id[friend_id] = bool(item.get("close", False))
            except Exception as item_err:
                print(f"[SOCIAL_SVC] Error parsing friend item: {item_err}")

        # Enrich friend data by fetching user profiles (single shared client)
        enriched_friends = []
        with httpx.Client(timeout=5.0) as client:
            for friend_id in friends:
                try:
                    profile_resp = client.get(
                        f"{USER_SERVICE_URL}/user/profile?user_id={friend_id}",
                        headers={"Authorization": authorization},
                    )
                    if profile_resp.status_code == 200:
                        profile = profile_resp.json()
                        enriched_friends.append({
                            "user_id": profile.get("user_id"),
                            "username": profile.get("username"),
                            "first_name": profile.get("first_name"),
                            "last_name": profile.get("last_name"),
                            "profile_picture_url": profile.get("profile_picture_url"),
                            "close": close_by_id.get(friend_id, False),
                        })
                    else:
                        print(f"[SOCIAL_SVC] Failed to fetch profile for {friend_id}: {profile_resp.status_code}")
                except Exception as e:
                    print(f"[SOCIAL_SVC] Error enriching friend {friend_id}: {e}")
        
        result = {"user_id": user_id, "friends": enriched_friends}
        result = convert_decimals(result)
        return result
    except HTTPException:
        raise
    except Exception as e:
        print(f"[SOCIAL_SVC] Error fetching friends: {type(e).__name__}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to fetch friends: {str(e)}")


@router.get("/enriched-friends")
async def get_friends_enriched(user_id: str, caller_id: str = Depends(get_caller_id), authorization: str = Header(..., alias="Authorization")):
    """
    Return all accepted friends for a user with enriched profile data.
    Fetches friend profiles from the user service.
    Endpoint: GET /social/enriched-friends?user_id={user_id}
    """
    print(f"[SOCIAL_SVC] Fetching enriched friends for user_id: {user_id}")

    try:
        if not user_id:
            raise ValueError("user_id must be provided")

        if user_id != caller_id:
            raise HTTPException(status_code=403, detail="Forbidden")
        canonical_user_id = caller_id

        # social_data = _load_principal_user(canonical_user_id)
        # principal_ent = user_entity({
        #     "user_id": canonical_user_id,
        #     "account_type": caller_profile.get("account_type", "NORMAL"),
        #     "visibility": "PUBLIC" if caller_profile.get("is_public") else "PRIVATE",
        #     "status": caller_profile.get("status", "ENABLED"),
        #     "friends": social_data["friends"],
        #     "close_friends": social_data["close_friends"],
        # })
        # authorize(
        #     principal=entity_ref("User", canonical_user_id),
        #     action="SocialReadFriends",
        #     resource=entity_ref("User", canonical_user_id),
        #     entities=[principal_ent],
        # )

        # Get friend IDs from social graph
        print(f"[SOCIAL_SVC] Querying social graph for friends of {canonical_user_id}")
        resp = social_graph_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{canonical_user_id}"),
            FilterExpression=Attr("status").eq("FRIENDS"),
        )
        
        # Extract friend IDs from DynamoDB items
        items = resp.get("Items", [])
        print(f"[SOCIAL_SVC] Query returned {len(items)} items")
        
        friend_ids = []
        close_by_id: dict[str, bool] = {}
        for item in items:
            try:
                sk = item.get("SK", "")
                if sk:
                    friend_id = sk.removeprefix("FRIEND#")
                    friend_ids.append(friend_id)
                    close_by_id[friend_id] = bool(item.get("close", False))
            except Exception as item_err:
                print(f"[SOCIAL_SVC] Error parsing item: {item_err}, item: {item}")
        
        print(f"[SOCIAL_SVC] Extracted {len(friend_ids)} friend IDs, fetching profiles...")

        if not friend_ids:
            print(f"[SOCIAL_SVC] No friends found for user {user_id}")
            return {"user_id": user_id, "friends": []}

        # Fetch all profiles concurrently
        async def _fetch_one(client: httpx.AsyncClient, friend_id: str) -> dict:
            try:
                resp = await client.get(
                    f"{USER_SERVICE_URL}/user/profile?user_id={friend_id}",
                    headers={"Authorization": authorization},
                )
                if resp.status_code == 200:
                    profile = resp.json()
                    return {
                        "user_id": profile.get("user_id", friend_id),
                        "username": profile.get("username", ""),
                        "first_name": profile.get("first_name", ""),
                        "last_name": profile.get("last_name", ""),
                        "profile_picture_url": profile.get("profile_picture_url") or None,
                        "created_at": profile.get("created_at"),
                        "close": close_by_id.get(friend_id, False),
                    }
                print(f"[SOCIAL_SVC] HTTP {resp.status_code} fetching profile for {friend_id}")
            except Exception as e:
                print(f"[SOCIAL_SVC] Error fetching profile for {friend_id}: {e}")
            return {"user_id": friend_id, "close": close_by_id.get(friend_id, False)}

        async with httpx.AsyncClient(timeout=10) as client:
            results = await asyncio.gather(
                *[_fetch_one(client, fid) for fid in friend_ids],
                return_exceptions=False,
            )
        enriched_friends = list(results)
        print(f"[SOCIAL_SVC] ✓ Enriched friends retrieved: {len(enriched_friends)} profiles")
        
        # Convert Decimals to JSON-serializable types
        result = {"user_id": user_id, "friends": enriched_friends}
        result = convert_decimals(result)
        return result

    except HTTPException:
        raise
    except Exception as e:
        error_msg = f"{type(e).__name__}: {str(e)}"
        print(f"[SOCIAL_SVC] ✗ Error fetching enriched friends: {error_msg}")
        traceback.print_exc()
        raise HTTPException(
            status_code=500,
            detail=f"Failed to fetch friends: {error_msg}"
        )


@router.get("/pending")
def get_pending(user_id: str, caller_id: str = Depends(get_caller_id)):
    """Return pending requests sent and received by a user."""
    try:
        if user_id != caller_id:
            raise HTTPException(status_code=403, detail="Forbidden")
        resp = social_graph_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
            FilterExpression=Attr("status").eq("PENDING"),
        )
        sent = []
        received = []
        for item in resp.get("Items", []):
            try:
                other_id = item.get("SK", "").removeprefix("FRIEND#")
                entry = {
                    "friend_id": other_id,
                    "created_at": item.get("created_at"),
                }
                if item.get("initiated_by") == user_id:
                    sent.append(entry)
                else:
                    received.append(entry)
            except Exception as item_err:
                print(f"[SOCIAL_SVC] Error parsing pending item: {item_err}")
        
        result = {"user_id": user_id, "sent": sent, "received": received}
        result = convert_decimals(result)
        return result
    except Exception as e:
        print(f"[SOCIAL_SVC] Error fetching pending requests: {type(e).__name__}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to fetch pending requests: {str(e)}")


@router.get("/status")
def get_status(user_id: str, other_user_id: str, caller_id: str = Depends(get_caller_id)):
    """Return the friendship status between two users."""
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    print(f"[SOCIAL_SVC] Checking status between {user_id} and {other_user_id}")
    try:
        item = social_graph_table.get_item(
            Key={"PK": f"USER#{user_id}", "SK": f"FRIEND#{other_user_id}"}
        ).get("Item")

        if not item:
            print(f"[SOCIAL_SVC] No relationship found, returning NONE")
            return {"user_id": user_id, "other_user_id": other_user_id, "status": "NONE"}

        status = item.get("status", "NONE")
        
        if status == "FRIENDS":
            print(f"[SOCIAL_SVC] Status is FRIENDS")
            return {"user_id": user_id, "other_user_id": other_user_id, "status": "FRIENDS"}

        if status == "PENDING":
            direction = "PENDING_SENT" if item.get("initiated_by") == user_id else "PENDING_RECEIVED"
            print(f"[SOCIAL_SVC] Status is PENDING ({direction})")
            return {"user_id": user_id, "other_user_id": other_user_id, "status": direction}

        print(f"[SOCIAL_SVC] Status is {status}")
        return {"user_id": user_id, "other_user_id": other_user_id, "status": status}
    except Exception as e:
        print(f"[SOCIAL_SVC] Error checking status: {type(e).__name__}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to check status: {str(e)}")


@router.get("/status/{target_user_id}")
def get_status_path(user_id: str, target_user_id: str, caller_id: str = Depends(get_caller_id)):
    """Return the friendship status between two users (path-based endpoint).
    
    Query params:
    - user_id: current user (can be the authenticated user)
    - target_user_id: the user to check status with (from path)
    
    Returns: { status: NONE | FRIENDS | PENDING_SENT | PENDING_RECEIVED }
    """
    print(f"[SOCIAL_SVC] Checking status (path) from {user_id} to {target_user_id}")
    try:
        if user_id != caller_id:
            raise HTTPException(status_code=403, detail="Forbidden")
        if user_id == target_user_id:
            raise HTTPException(status_code=400, detail="Cannot check status with yourself")
        
        item = social_graph_table.get_item(
            Key={"PK": f"USER#{user_id}", "SK": f"FRIEND#{target_user_id}"}
        ).get("Item")

        if not item:
            print(f"[SOCIAL_SVC] No relationship found, status is NONE")
            return {"status": "NONE"}

        status = item.get("status", "NONE")
        
        if status == "FRIENDS":
            print(f"[SOCIAL_SVC] Status is FRIENDS")
            return {"status": "FRIENDS"}

        if status == "PENDING":
            direction = "PENDING_SENT" if item.get("initiated_by") == user_id else "PENDING_RECEIVED"
            print(f"[SOCIAL_SVC] Status is {direction}")
            return {"status": direction}

        print(f"[SOCIAL_SVC] Status is {status}")
        return {"status": status}
    
    except HTTPException:
        raise
    except Exception as e:
        print(f"[SOCIAL_SVC] Status lookup error: {type(e).__name__}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to check status: {str(e)}")


@router.get("/pending-requests")
async def get_pending_requests(user_id: str, caller_id: str = Depends(get_caller_id), authorization: str = Header(..., alias="Authorization")):
    """
    Return all INCOMING pending friend requests for a user with enriched profile data.
    Filters for requests where the current user is the recipient (not the initiator).
    Endpoint: GET /social/pending-requests?user_id={user_id}
    """
    print(f"[SOCIAL_SVC] Fetching enriched pending requests for user_id: {user_id}")
    
    try:
        if user_id != caller_id:
            raise HTTPException(status_code=403, detail="Forbidden")
        if not user_id:
            raise ValueError("user_id must be provided")
        
        # Get all pending relationships where this user is the recipient
        resp = social_graph_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
            FilterExpression=Attr("status").eq("PENDING"),
        )
        
        # Extract incoming request IDs (where initiated_by != user_id)
        requester_ids = []
        for item in resp.get("Items", []):
            try:
                if item.get("initiated_by") != user_id:
                    sk = item.get("SK", "")
                    if sk:
                        requester_id = sk.removeprefix("FRIEND#")
                        requester_ids.append(requester_id)
            except Exception as item_err:
                print(f"[SOCIAL_SVC] Error parsing pending item: {item_err}, item: {item}")
        
        print(f"[SOCIAL_SVC] Found {len(requester_ids)} incoming pending requests")

        if not requester_ids:
            print(f"[SOCIAL_SVC] No incoming requests for user {user_id}")
            return {"user_id": user_id, "pending_requests": []}

        # Fetch profiles from user service
        enriched_requests = []
        async with httpx.AsyncClient(timeout=10) as client:
            for requester_id in requester_ids:
                try:
                    profile_url = f"{USER_SERVICE_URL}/user/profile?user_id={requester_id}"
                    print(f"[SOCIAL_SVC] Fetching profile from: {profile_url}")
                    
                    profile_resp = await client.get(profile_url, headers={"Authorization": authorization})
                    if profile_resp.status_code == 200:
                        profile = profile_resp.json()
                        enriched_requests.append({
                            "user_id": requester_id,
                            "username": profile.get("username", ""),
                            "first_name": profile.get("first_name", ""),
                            "last_name": profile.get("last_name", ""),
                            "profile_picture_url": profile.get("profile_picture_url"),
                        })
                        print(f"[SOCIAL_SVC] ✓ Fetched profile for requester {requester_id}")
                    else:
                        print(f"[SOCIAL_SVC] Failed to fetch profile for {requester_id}: HTTP {profile_resp.status_code}")
                        enriched_requests.append({"user_id": requester_id})
                except Exception as profile_err:
                    print(f"[SOCIAL_SVC] Error fetching profile for {requester_id}: {type(profile_err).__name__}: {profile_err}")
                    traceback.print_exc()
                    enriched_requests.append({"user_id": requester_id})

        result = {"user_id": user_id, "pending_requests": enriched_requests}
        result = convert_decimals(result)
        return result

    except ValueError as ve:
        print(f"[SOCIAL_SVC] Validation error: {ve}")
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        print(f"[SOCIAL_SVC] Error fetching pending requests: {type(e).__name__}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to fetch pending requests: {str(e)}")


@router.patch("/close-friendship")
def toggle_close_friendship(req: ToggleCloseBody, caller_id: str = Depends(get_caller_id)):
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    item = social_graph_table.get_item(
        Key={"PK": f"USER#{caller_id}", "SK": f"FRIEND#{req.friend_id}"}
    ).get("Item")
    if not item or item.get("status") != "FRIENDS":
        raise HTTPException(status_code=404, detail="Friendship not found")

    if req.close and not item.get("close", False):
        resp = social_graph_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{caller_id}"),
            FilterExpression=Attr("status").eq("FRIENDS") & Attr("close").eq(True),
        )
        if len(resp.get("Items", [])) >= 25:
            raise HTTPException(status_code=422, detail="Inner circle limit of 25 reached")

    for pk, sk in [
        (caller_id, req.friend_id),
        (req.friend_id, caller_id),
    ]:
        social_graph_table.update_item(
            Key={"PK": f"USER#{pk}", "SK": f"FRIEND#{sk}"},
            UpdateExpression="SET #cl = :c",
            ExpressionAttributeNames={"#cl": "close"},
            ExpressionAttributeValues={":c": req.close},
        )

    return {"user_id": caller_id, "friend_id": req.friend_id, "close": req.close}


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="Social Service")

_allowed_origins = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:8081").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(LatencyMiddleware, service_name="social")

app.include_router(router)


@app.get("/")
def root():
    return {"service": "social", "status": "running", "version": "1.0.0"}


@app.get("/health")
def health():
    return {"ok": True, "service": "social"}


@app.get("/metrics")
def metrics():
    return metrics_response()
