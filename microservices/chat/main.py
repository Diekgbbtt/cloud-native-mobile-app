from datetime import datetime, timezone
from enum import Enum
import uuid
import logging
import json
import os
import re

from fastapi import FastAPI, APIRouter, Depends, HTTPException, Query, Body
from _shared.auth import get_caller_id
from _shared.metrics import LatencyMiddleware, metrics_response
from pydantic import BaseModel, Field
from boto3.dynamodb.conditions import Key, Attr
from ulid import ULID
import httpx
import boto3

from dynamo import (
    users_table,
    chats_table,
    messages_table,
    affinity_tracker_table,
)

logger = logging.getLogger(__name__)


def _sanitize_filename(name: str) -> str:
    """Strip directory traversal and restrict to safe characters."""
    return re.sub(r"[^a-zA-Z0-9._-]", "_", os.path.basename(name))


# =====================================================
# AWS S3 Client Initialization
# =====================================================
_region = os.getenv("AWS_REGION", "eu-west-3")
_s3_bucket = os.getenv("CHAT_MEDIA_BUCKET", "app-chat-media-dev")

s3_client = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_ENDPOINT") or None,  # Use LocalStack for dev
    region_name=_region,
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)

# =====================================================
# Enums
# =====================================================

class ChatType(str, Enum):
    DIRECT = "DIRECT"
    GROUP = "GROUP"


# =====================================================
# Models
# =====================================================

class ChatMessagePayload(BaseModel):
    """
    E2E Encrypted message. The encrypted_payload now expects a JSON-stringified rich media object:
    {
        "type": "TEXT" | "IMAGE" | "VOICE" | "LOCATION" | "GIF",
        "text": "Optional text message...",
        "media": {
            "url": "https://s3.amazonaws.com/...",
            "aes_key": "base64_encoded_key",
            "iv": "base64_encoded_iv"
        }
    }
    
    The entire payload is JSON-stringified and AES-encrypted before being stored as encrypted_payload.
    Backend stores encrypted_payload as opaque data.
    
    Additional fields expose non-sensitive metadata for querying:
    - has_media: Boolean flag to enable ?media_only=true queries
    - media_type: Type classification (IMAGE, VOICE, LOCATION, GIF, NONE) for filtering
    """
    chat_id: str
    sender_id: str
    encrypted_payload: str = Field(
        ...,
        description="JSON-stringified rich media payload, fully encrypted (opaque to backend)"
    )
    has_media: bool = Field(default=False, description="Whether message contains media")
    media_type: str = Field(
        default="NONE",
        description="Type of media: NONE, TEXT, IMAGE, VOICE, LOCATION, GIF"
    )


class CreateDirectChatRequest(BaseModel):
    """Request to create or fetch a direct chat between two users."""
    user_a: str
    user_b: str


class DirectChatRequest(BaseModel):
    """Request to create or fetch a direct chat with target user.
    Sender ID comes from authenticated user context."""
    target_user_id: str


class CreateGroupChatRequest(BaseModel):
    """Request to create a group chat (called by event service)."""
    event_id: str
    creator_id: str
    participants: list[str] = Field(
        ...,
        description="List of user IDs in the group"
    )
    chat_name: str | None = None


class CreateUserGroupChatRequest(BaseModel):
    """Request to create a user-initiated group chat (not tied to an event)."""
    participant_ids: list[str] = Field(..., description="User IDs to include (creator is added automatically)")
    chat_name: str = Field(..., min_length=1, max_length=50)


class CreateChatRequest(BaseModel):
    """Generic request to create a chat. Caller is added automatically if missing."""
    participant_ids: list[str] = Field(..., description="User IDs to include in the chat (may exclude caller)")
    chat_name: str | None = None


class UploadUrlRequest(BaseModel):
    """Request for S3 presigned upload URL."""
    file_name: str = Field(..., description="Name of file to upload (e.g., 'image_1234.jpg')")
    content_type: str = Field(..., description="MIME type (e.g., 'image/jpeg', 'audio/m4a')")


class UploadUrlResponse(BaseModel):
    """Response with presigned upload URL and final file URL."""
    upload_url: str = Field(..., description="Presigned PUT URL for direct browser/app upload to S3")
    file_url: str = Field(..., description="Final publicly accessible S3 file URL after upload")


class ChatResponse(BaseModel):
    """Chat metadata response."""
    chat_id: str
    type: str
    participants: list[str]
    event_id: str | None = None
    created_at: str


class MessageResponse(BaseModel):
    """Message metadata response."""
    message_id: str
    chat_id: str
    sender_id: str
    created_at: str


class ChatHistoryResponse(BaseModel):
    """Chat history with messages."""
    chat_id: str
    messages: list[dict]


# =====================================================
# Router
# =====================================================

router = APIRouter(prefix="/chat")


# =====================================================
# Helper Functions
# =====================================================

def _normalize_user_pair(user_a: str, user_b: str) -> tuple[str, str]:
    """
    Normalize user pair alphabetically to avoid duplicate affinity entries.
    Returns (user_a, user_b) sorted.
    """
    return tuple(sorted([user_a, user_b]))


def _update_affinity(user_a: str, user_b: str, increment: int = 1) -> None:
    """
    Update or create affinity score between two users.
    Stores pairs alphabetically to avoid duplicates.
    """
    user_a_norm, user_b_norm = _normalize_user_pair(user_a, user_b)
    now = datetime.now(timezone.utc).isoformat()

    affinity_tracker_table.update_item(
        Key={"user_a": user_a_norm, "user_b": user_b_norm},
        UpdateExpression="ADD interaction_score :inc SET last_interaction = :now",
        ExpressionAttributeValues={
            ":inc": increment,
            ":now": now,
        },
    )


def _validate_chat_exists(chat_id: str) -> dict:
    """Fetch and validate that a chat exists."""
    resp = chats_table.get_item(Key={"chat_id": chat_id})
    if "Item" not in resp:
        raise HTTPException(status_code=404, detail=f"Chat {chat_id} not found")
    return resp["Item"]


def _validate_user_in_chat(chat_id: str, user_id: str) -> dict:
    """Validate that user is a participant in the chat."""
    chat = _validate_chat_exists(chat_id)
    if user_id not in chat.get("participants", []):
        raise HTTPException(
            status_code=403,
            detail=f"User {user_id} is not a participant in chat {chat_id}"
        )
    return chat


def _get_direct_chat_id(user_a: str, user_b: str) -> str | None:
    """
    Query for an existing DIRECT chat between two users.
    Returns chat_id if found, None otherwise.
    """
    # Query chats where both users are in participants and type is DIRECT
    resp = chats_table.scan(
        FilterExpression=(
            Attr("type").eq("DIRECT") &
            Attr("participants").contains(user_a) &
            Attr("participants").contains(user_b)
        )
    )
    items = resp.get("Items", [])
    if items:
        return items[0]["chat_id"]
    return None


# =====================================================
# Endpoints
# =====================================================

@router.post("/create-direct")
def create_direct_chat(req: CreateDirectChatRequest) -> ChatResponse:
    """
    Create or fetch a DIRECT chat between two users.
    If a direct chat already exists, return it.
    Otherwise, create a new one.
    """
    if req.user_a == req.user_b:
        raise HTTPException(status_code=400, detail="Cannot create a chat with yourself")

    # Check if direct chat already exists
    existing_chat_id = _get_direct_chat_id(req.user_a, req.user_b)
    if existing_chat_id:
        chat = _validate_chat_exists(existing_chat_id)
        return ChatResponse(**chat)

    # Create new direct chat
    chat_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()

    chat_item = {
        "chat_id": chat_id,
        "type": ChatType.DIRECT.value,
        "participants": [req.user_a, req.user_b],
        "created_at": now,
    }

    chats_table.put_item(Item=chat_item)
    return ChatResponse(**chat_item)


@router.post("/create-group")
def create_group_chat(req: CreateGroupChatRequest) -> ChatResponse:
    """
    Create a GROUP chat (called by event service).
    This is called when an event is created.
    """
    chat_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()

    chat_item = {
        "chat_id": chat_id,
        "type": ChatType.GROUP.value,
        "event_id": req.event_id,
        "participants": req.participants,
        "chat_name": req.chat_name or f"Event {req.event_id}",
        "created_at": now,
    }

    chats_table.put_item(Item=chat_item)
    return ChatResponse(**chat_item)


@router.post("/group")
def create_user_group_chat(
    user_id: str = Query(...),
    req: CreateUserGroupChatRequest = Body(...),
    caller_id: str = Depends(get_caller_id),
) -> dict:
    """
    Create a user-initiated GROUP chat (not tied to an event).
    The caller (user_id) is automatically added as a participant.
    """
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Cannot create group chat on behalf of another user")
    if len(req.participant_ids) < 1:
        raise HTTPException(status_code=400, detail="A group needs at least 2 members")

    all_participants = list(set([user_id] + req.participant_ids))
    chat_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()

    chat_item = {
        "chat_id": chat_id,
        "type": ChatType.GROUP.value,
        "participants": all_participants,
        "chat_name": req.chat_name,
        "created_at": now,
    }

    chats_table.put_item(Item=chat_item)
    logger.info(f"[/chat/group] Created group '{req.chat_name}' ({chat_id}) with {len(all_participants)} members")
    return {"chat_id": chat_id}


@router.post("/group/{event_id}/join")
def join_event_group_chat(event_id: str, user_id: str = Query(...), caller_id: str = Depends(get_caller_id)) -> dict:
    """Add a user to an existing event group chat (called on RSVP ATTEND)."""
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Cannot join chat on behalf of another user")

    resp = chats_table.query(
        IndexName="EventIdIndex",
        KeyConditionExpression=Key("event_id").eq(event_id),
    )
    items = resp.get("Items", [])
    if not items:
        raise HTTPException(status_code=404, detail="Group chat for this event not found")

    chat = items[0]
    chat_id = chat["chat_id"]
    participants = chat.get("participants", [])

    if user_id in participants:
        return {"chat_id": chat_id, "joined": False}

    chats_table.update_item(
        Key={"chat_id": chat_id},
        UpdateExpression="SET participants = list_append(participants, :u)",
        ExpressionAttributeValues={":u": [user_id]},
    )
    logger.info(f"[/chat/group/{event_id}/join] User {user_id} joined chat {chat_id}")
    return {"chat_id": chat_id, "joined": True}


@router.post("/direct")
def get_or_create_direct_chat(user_id: str = Query(...), req: DirectChatRequest = Body(...), caller_id: str = Depends(get_caller_id)) -> dict:
    """
    Get or create a direct chat between the authenticated user and target_user_id.
    
    Args:
        user_id: The authenticated sender's user ID (from query parameter)
        req: DirectChatRequest containing target_user_id (from request body)
        
    Returns:
        { "chat_id": "..." } - The chat room ID for this 1-on-1 conversation
    """
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Cannot create direct chat on behalf of another user")

    logger.info(f"[/chat/direct] Received request - user_id={user_id}, target_user_id={req.target_user_id}")

    target_user_id = req.target_user_id

    if user_id == target_user_id:
        logger.warning(f"[/chat/direct] User tried to chat with themselves: {user_id}")
        raise HTTPException(status_code=400, detail="Cannot create a chat with yourself")
    
    # Check if direct chat already exists
    existing_chat_id = _get_direct_chat_id(user_id, target_user_id)
    if existing_chat_id:
        logger.info(f"[/chat/direct] Found existing chat: {existing_chat_id}")
        return {"chat_id": existing_chat_id}
    
    # Create new direct chat
    chat_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    
    chat_item = {
        "chat_id": chat_id,
        "type": ChatType.DIRECT.value,
        "participants": [user_id, target_user_id],
        "created_at": now,
    }
    
    chats_table.put_item(Item=chat_item)
    logger.info(f"[/chat/direct] Created new direct chat {chat_id} between {user_id} and {target_user_id}")
    
    return {"chat_id": chat_id}


@router.post("/create")
def create_chat(user_id: str = Query(...), req: CreateChatRequest = Body(...)) -> ChatResponse:
    """
    Create a chat with arbitrary participants. Behavior:
    - If resulting participant set length == 2 -> DIRECT (chat_name cleared)
    - If >2 -> GROUP (chat_name used or defaults to 'New Group')

    The caller (user_id) is automatically included in the participants list.
    If a DIRECT chat already exists between two users, return the existing chat.
    """
    # Build canonical participant list (unique)
    participants = list(dict.fromkeys([user_id] + req.participant_ids))

    if len(participants) < 2:
        raise HTTPException(status_code=400, detail="A chat requires at least two participants")

    now = datetime.now(timezone.utc).isoformat()

    if len(participants) == 2:
        # Check for existing direct chat
        existing_chat_id = _get_direct_chat_id(participants[0], participants[1])
        if existing_chat_id:
            chat = _validate_chat_exists(existing_chat_id)
            return ChatResponse(**chat)

        chat_id = str(uuid.uuid4())
        chat_item = {
            "chat_id": chat_id,
            "type": ChatType.DIRECT.value,
            "participants": participants,
            "chat_name": None,
            "created_at": now,
        }

        chats_table.put_item(Item=chat_item)
        # Persist routing/affinity if desired (no-op here)
        return ChatResponse(**chat_item)

    # GROUP chat
    chat_id = str(uuid.uuid4())
    chat_item = {
        "chat_id": chat_id,
        "type": ChatType.GROUP.value,
        "participants": participants,
        "chat_name": req.chat_name or "New Group",
        "created_at": now,
    }

    chats_table.put_item(Item=chat_item)
    return ChatResponse(**chat_item)


def _send_push_notifications(chat_id: str, sender_id: str, recipient_ids: list[str]) -> None:
    """
    Fire push notifications to all recipients after a message is stored.
    MVP: resolves sender name, logs intent, and scaffolds the Expo push call.
    Non-blocking best-effort — failures are logged but never raise.
    """
    # Resolve sender display name for the notification title
    sender_name = sender_id
    try:
        sender_resp = users_table.get_item(Key={"user_id": sender_id})
        if "Item" in sender_resp:
            item = sender_resp["Item"]
            first = item.get("first_name", "")
            last = item.get("last_name", "")
            sender_name = f"{first} {last}".strip() or sender_id
    except Exception as exc:
        logger.warning(f"[PUSH] Could not resolve sender name for {sender_id}: {exc}")

    for recipient_id in recipient_ids:
        logger.info(f"[PUSH] Sending notification to {recipient_id}: 'New message from {sender_name}'")

        # Fetch recipient's Expo push token (stored on registration)
        expo_token: str | None = None
        try:
            recipient_resp = users_table.get_item(Key={"user_id": recipient_id})
            expo_token = recipient_resp.get("Item", {}).get("expo_push_token")
        except Exception as exc:
            logger.warning(f"[PUSH] Could not fetch push token for {recipient_id}: {exc}")

        if not expo_token:
            logger.info(f"[PUSH] No push token registered for {recipient_id}, skipping")
            continue

        # Expo Push API — fire-and-forget with short timeout so it never blocks the response
        try:
            httpx.post(
                "https://exp.host/--/api/v2/push/send",
                json={
                    "to": expo_token,
                    "title": sender_name,
                    "body": "Sent you a message",
                    "data": {"chat_id": chat_id, "sender_id": sender_id},
                    "sound": "default",
                },
                timeout=3.0,
            )
            logger.info(f"[PUSH] Delivered to {recipient_id} via token {expo_token[:10]}...")
        except Exception as exc:
            logger.warning(f"[PUSH] Push delivery failed for {recipient_id}: {exc}")


@router.post("/send")
def send_message(msg: ChatMessagePayload, caller_id: str = Depends(get_caller_id)) -> MessageResponse:
    """
    Send an E2E encrypted message in a chat.
    - Validates sender is a participant
    - Saves encrypted_payload as opaque data
    - Stores media metadata (has_media, media_type) for queryable access
    - Updates affinity score for DIRECT chats
    - Returns message metadata (NOT the encrypted content)

    The encrypted_payload is stored as-is by the backend.
    Frontend is responsible for encryption/decryption.
    """
    if msg.sender_id != caller_id:
        raise HTTPException(status_code=403, detail="Cannot send message as another user")
    # Validate chat and sender participation
    chat = _validate_user_in_chat(msg.chat_id, msg.sender_id)

    # Generate ULID message ID (chronologically sortable)
    message_id = str(ULID())
    now = datetime.now(timezone.utc).isoformat()

    # Store message with media metadata for querying
    message_item = {
        "chat_id": msg.chat_id,
        "message_id": message_id,
        "sender_id": msg.sender_id,
        "encrypted_payload": msg.encrypted_payload,
        "created_at": now,
        "has_media": msg.has_media,
        "media_type": msg.media_type,
    }

    messages_table.put_item(Item=message_item)

    # Update affinity score for DIRECT chats
    participants = chat.get("participants", [])
    if chat.get("type") == ChatType.DIRECT.value:
        if len(participants) == 2:
            other_user = [u for u in participants if u != msg.sender_id][0]
            _update_affinity(msg.sender_id, other_user, increment=1)

    # Notify all recipients (everyone in the chat except the sender)
    recipient_ids = [u for u in participants if u != msg.sender_id]
    if recipient_ids:
        _send_push_notifications(msg.chat_id, msg.sender_id, recipient_ids)

    return MessageResponse(**message_item)


@router.get("/history")
def chat_history(chat_id: str, limit: int = 100, media_only: bool = False, caller_id: str = Depends(get_caller_id)) -> ChatHistoryResponse:
    """
    Fetch chat message history.
    - Returns message_id, sender_id, created_at, has_media, media_type (NOT encrypted_payload by default)
    - Newest messages first (reverse sort by message_id)
    - Optional ?media_only=true to filter for messages with media only

    Frontend can use message_id to correlate with cached encrypted content.
    
    Args:
        chat_id: The chat room ID
        limit: Maximum messages to return (default 100)
        media_only: If true, return only messages where has_media=true
    """
    # Validate caller is a participant in the chat
    _validate_user_in_chat(chat_id, caller_id)

    # Query messages, sorted by message_id (ULID = chronological)
    if media_only:
        # Query with filter for media only
        resp = messages_table.query(
            KeyConditionExpression=Key("chat_id").eq(chat_id),
            FilterExpression=Attr("has_media").eq(True),
            ScanIndexForward=False,  # Newest first
            Limit=limit,
        )
    else:
        resp = messages_table.query(
            KeyConditionExpression=Key("chat_id").eq(chat_id),
            ScanIndexForward=False,  # Newest first
            Limit=limit,
        )

    messages = [
        {
            "message_id": m["message_id"],
            "sender_id": m["sender_id"],
            "created_at": m["created_at"],
            "has_media": m.get("has_media", False),
            "media_type": m.get("media_type", "NONE"),
            "encrypted_payload": m.get("encrypted_payload", ""),
        }
        for m in resp.get("Items", [])
    ]

    return ChatHistoryResponse(chat_id=chat_id, messages=messages)



@router.get("/details")
def get_chat_details(chat_id: str) -> dict:
    """Get chat metadata by chat_id."""
    resp = chats_table.get_item(Key={"chat_id": chat_id})

    if "Item" not in resp:
        raise HTTPException(status_code=404, detail="Chat not found")

    item = resp["Item"]
    return {
        "chat_id": item["chat_id"],
        "type": item["type"],
        "participants": item["participants"],
        "chat_name": item.get("chat_name"),
        "event_id": item.get("event_id"),
        "created_at": item["created_at"],
    }


@router.get("/list")
def list_user_chats(user_id: str) -> dict:
    """
    Get all chats for a user.
    Returns chat metadata including type, participants, and last message info.
    """
    # Query chats table for all chats where user is a participant
    resp = chats_table.scan(
        FilterExpression=Attr("participants").contains(user_id)
    )

    chats = []
    for item in resp.get("Items", []):
        # Get last message if exists
        msg_resp = messages_table.query(
            KeyConditionExpression=Key("chat_id").eq(item["chat_id"]),
            ScanIndexForward=False,  # Newest first
            Limit=1,
        )

        last_message = None
        last_message_time = None
        if msg_resp.get("Items"):
            last_msg = msg_resp["Items"][0]
            last_message = last_msg.get("encrypted_payload", "")[:50]  # Truncate for preview
            last_message_time = last_msg.get("created_at")

        chats.append({
            "chat_id": item["chat_id"],
            "type": item["type"],
            "participants": item["participants"],
            "chat_name": item.get("chat_name"),
            "event_id": item.get("event_id"),
            "created_at": item["created_at"],
            "last_message": last_message,
            "last_message_time": last_message_time,
        })

    # Sort by last_message_time (newest first), handling None values
    chats.sort(
        key=lambda x: x["last_message_time"] or x["created_at"],
        reverse=True,
    )

    return {"chats": chats}


@router.get("/inner-circle/{user_id}")
def get_inner_circle(user_id: str, limit: int = 10) -> dict:
    """
    Get a user's 'Inner Circle' — their most frequent direct message partners.
    Returns sorted by interaction_score (descending).

    This uses the AffinityTracker to show organic relationship strength.
    """
    # Query affinity records where this user is user_a
    resp = affinity_tracker_table.query(
        KeyConditionExpression=Key("user_a").eq(user_id),
        ScanIndexForward=False,  # Highest score first
        Limit=limit,
    )

    inner_circle = [
        {
            "user_id": item["user_b"],
            "interaction_score": item.get("interaction_score", 0),
            "last_interaction": item.get("last_interaction"),
        }
        for item in resp.get("Items", [])
    ]

    # Also query where this user is user_b (to get both directions)
    resp_reverse = affinity_tracker_table.scan(
        FilterExpression=Attr("user_b").eq(user_id),
    )

    for item in resp_reverse.get("Items", []):
        inner_circle.append(
            {
                "user_id": item["user_a"],
                "interaction_score": item.get("interaction_score", 0),
                "last_interaction": item.get("last_interaction"),
            }
        )

    # Deduplicate and sort
    seen = set()
    unique_circle = []
    for entry in sorted(
        inner_circle,
        key=lambda x: x["interaction_score"],
        reverse=True,
    ):
        if entry["user_id"] not in seen:
            unique_circle.append(entry)
            seen.add(entry["user_id"])

    return {
        "user_id": user_id,
        "inner_circle": unique_circle[:limit],
    }


@router.get("/affinity/{user_a}/{user_b}")
def get_affinity(user_a: str, user_b: str) -> dict:
    """Get affinity score between two specific users."""
    user_a_norm, user_b_norm = _normalize_user_pair(user_a, user_b)

    resp = affinity_tracker_table.get_item(
        Key={"user_a": user_a_norm, "user_b": user_b_norm}
    )

    if "Item" not in resp:
        return {
            "user_a": user_a_norm,
            "user_b": user_b_norm,
            "interaction_score": 0,
            "last_interaction": None,
        }

    item = resp["Item"]
    raw_score = item.get("interaction_score", 0)
    try:
        # DynamoDB may surface this as Decimal or str depending on serialization path.
        interaction_score = int(raw_score)
    except (TypeError, ValueError):
        try:
            interaction_score = float(raw_score)
        except (TypeError, ValueError):
            interaction_score = 0

    return {
        "user_a": item["user_a"],
        "user_b": item["user_b"],
        "interaction_score": interaction_score,
        "last_interaction": item.get("last_interaction"),
    }


@router.post("/upload-url")
def generate_upload_url(req: UploadUrlRequest) -> UploadUrlResponse:
    """
    Generate a presigned S3 URL for direct file upload from frontend/mobile app.
    
    This allows the client to:
    1. Upload heavy media files (images, voice notes, GIFs) directly to S3
    2. Avoid backend bottleneck for large files
    3. Get the final file URL to include in the chat message payload
    
    Args:
        req: UploadUrlRequest with file_name and content_type
        
    Returns:
        UploadUrlResponse with presigned upload_url and final file_url
    """
    # Generate unique key to prevent collisions
    file_key = f"chat-media/{uuid.uuid4()}/{_sanitize_filename(req.file_name)}"
    
    try:
        # Generate presigned PUT URL (valid for 1 hour)
        upload_url = s3_client.generate_presigned_url(
            'put_object',
            Params={
                'Bucket': _s3_bucket,
                'Key': file_key,
                'ContentType': req.content_type,
            },
            ExpiresIn=3600,  # 1 hour expiration
        )
        
        # Rewrite internal docker hostname so iOS simulator can reach LocalStack
        upload_url = upload_url.replace("host.docker.internal", "localhost")

        # Construct the final publicly accessible file URL using the public base URL
        media_public_base = os.getenv("MEDIA_PUBLIC_BASE_URL", "").rstrip("/")
        if media_public_base:
            file_url = f"{media_public_base}/{_s3_bucket}/{file_key}"
        else:
            s3_domain = os.getenv("S3_DOMAIN", f"s3.{_region}.amazonaws.com")
            file_url = f"https://{s3_domain}/{_s3_bucket}/{file_key}"

        logger.info(f"[S3] Generated presigned URL for {file_key} (expires in 1 hour)")
        
        return UploadUrlResponse(
            upload_url=upload_url,
            file_url=file_url,
        )
    except Exception as e:
        logger.error(f"[S3] Failed to generate presigned URL: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate upload URL: {str(e)}"
        )


# =====================================================
# FastAPI App
# =====================================================

app = FastAPI(title="Chat Service")
app.add_middleware(LatencyMiddleware, service_name="chat")
app.include_router(router)


@app.get("/")
def root():
    return {"service": "chat", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/metrics")
def metrics():
    return metrics_response()
