from datetime import datetime, timezone

from botocore.exceptions import ClientError
from boto3.dynamodb.conditions import Key, Attr
from fastapi import FastAPI, APIRouter, HTTPException
from pydantic import BaseModel
from dynamo import social_graph_table


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class FriendRequestBody(BaseModel):
    from_user_id: str
    to_user_id: str


class FriendActionBody(BaseModel):
    user_id: str
    friend_id: str


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/social")


@router.post("/request")
def send_friend_request(req: FriendRequestBody):
    """Send a friend request. Creates a PENDING entry on both sides."""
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
    return {"status": "PENDING", "from_user_id": req.from_user_id, "to_user_id": req.to_user_id}


@router.post("/accept")
def accept_friend_request(req: FriendActionBody):
    """Accept a received friend request. Both sides become FRIENDS."""
    requester_item = social_graph_table.get_item(
        Key={"PK": f"USER#{req.friend_id}", "SK": f"FRIEND#{req.user_id}"}
    ).get("Item")
    if not requester_item or requester_item.get("status") != "PENDING":
        raise HTTPException(status_code=404, detail="Pending friend request not found")
    if requester_item.get("initiated_by") != req.friend_id:
        raise HTTPException(status_code=400, detail="No incoming request from this user")

    for pk_user, sk_user in [
        (req.user_id, req.friend_id),
        (req.friend_id, req.user_id),
    ]:
        social_graph_table.update_item(
            Key={"PK": f"USER#{pk_user}", "SK": f"FRIEND#{sk_user}"},
            UpdateExpression="SET #s = :s REMOVE initiated_by",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":s": "FRIENDS"},
        )
    return {"status": "FRIENDS", "user_id": req.user_id, "friend_id": req.friend_id}


@router.post("/reject")
def reject_friend_request(req: FriendActionBody):
    """Reject a received friend request. Removes both PENDING entries."""
    requester_item = social_graph_table.get_item(
        Key={"PK": f"USER#{req.friend_id}", "SK": f"FRIEND#{req.user_id}"}
    ).get("Item")
    if not requester_item or requester_item.get("status") != "PENDING":
        raise HTTPException(status_code=404, detail="Pending friend request not found")
    if requester_item.get("initiated_by") != req.friend_id:
        raise HTTPException(status_code=400, detail="No incoming request from this user")

    social_graph_table.delete_item(Key={"PK": f"USER#{req.user_id}", "SK": f"FRIEND#{req.friend_id}"})
    social_graph_table.delete_item(Key={"PK": f"USER#{req.friend_id}", "SK": f"FRIEND#{req.user_id}"})
    return {"status": "REJECTED", "user_id": req.user_id, "friend_id": req.friend_id}


@router.delete("/friendship")
def delete_friendship(req: FriendActionBody):
    """Remove an existing friendship. Deletes both sides."""
    existing = social_graph_table.get_item(
        Key={"PK": f"USER#{req.user_id}", "SK": f"FRIEND#{req.friend_id}"}
    ).get("Item")
    if not existing or existing.get("status") != "FRIENDS":
        raise HTTPException(status_code=404, detail="Friendship not found")

    social_graph_table.delete_item(Key={"PK": f"USER#{req.user_id}", "SK": f"FRIEND#{req.friend_id}"})
    social_graph_table.delete_item(Key={"PK": f"USER#{req.friend_id}", "SK": f"FRIEND#{req.user_id}"})
    return {"deleted": True, "user_id": req.user_id, "friend_id": req.friend_id}


@router.get("/friends")
def get_friends(user_id: str):
    """Return all accepted friends for a user."""
    resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS"),
    )
    friends = [
        {"friend_id": item["SK"].removeprefix("FRIEND#"), "created_at": item.get("created_at")}
        for item in resp.get("Items", [])
    ]
    return {"user_id": user_id, "friends": friends}


@router.get("/pending")
def get_pending(user_id: str):
    """Return pending requests sent and received by a user."""
    resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("PENDING"),
    )
    sent = []
    received = []
    for item in resp.get("Items", []):
        other_id = item["SK"].removeprefix("FRIEND#")
        entry = {"friend_id": other_id, "created_at": item.get("created_at")}
        if item.get("initiated_by") == user_id:
            sent.append(entry)
        else:
            received.append(entry)
    return {"user_id": user_id, "sent": sent, "received": received}


@router.get("/status")
def get_status(user_id: str, other_user_id: str):
    """Return the friendship status between two users."""
    item = social_graph_table.get_item(
        Key={"PK": f"USER#{user_id}", "SK": f"FRIEND#{other_user_id}"}
    ).get("Item")

    if not item:
        return {"user_id": user_id, "other_user_id": other_user_id, "status": "NONE"}

    if item["status"] == "FRIENDS":
        return {"user_id": user_id, "other_user_id": other_user_id, "status": "FRIENDS"}

    if item["status"] == "PENDING":
        direction = "PENDING_SENT" if item.get("initiated_by") == user_id else "PENDING_RECEIVED"
        return {"user_id": user_id, "other_user_id": other_user_id, "status": direction}

    return {"user_id": user_id, "other_user_id": other_user_id, "status": item["status"]}


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="Social Service")
app.include_router(router)


@app.get("/")
def root():
    return {"service": "social", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}
