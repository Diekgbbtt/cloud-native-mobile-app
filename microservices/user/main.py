from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from urllib.parse import quote

from botocore.exceptions import ClientError
from boto3.dynamodb.conditions import Attr
from fastapi import FastAPI, APIRouter, HTTPException, Request
from pydantic import BaseModel
from dynamo import (
    users_table,
    s3,
    user_media_bucket,
    media_public_base_url,
)


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class RegisterRequest(BaseModel):
    user_id: str
    username: str
    email: str
    location_lat: float
    location_lon: float
    event_discovery_radius_km: int
    account_type: str
    profile_picture_url: str
    created_at: str | None = None
    first_name: str = ""
    last_name: str = ""


class ProfileMediaUploadUrlRequest(BaseModel):
    user_id: str
    file_name: str
    content_type: str = "image/jpeg"


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/user")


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


def _parse_query_value(value: str):
    lowered = value.lower()
    if lowered in {"true", "false"}:
        return lowered == "true"

    try:
        return Decimal(value)
    except (InvalidOperation, ValueError):
        return value


@router.post("/register")
def register(req: RegisterRequest):
    """
    Register a user profile.
    PK = USER#<user_id>
    SK = PROFILE
    """
    existing = users_table.get_item(
        Key={"PK": f"USER#{req.user_id}", "SK": "PROFILE"}
    ).get("Item")
    if existing:
        raise HTTPException(status_code=409, detail="User profile already exists")

    created_at = req.created_at or datetime.now(timezone.utc).isoformat()

    item = {
        "PK": f"USER#{req.user_id}",
        "SK": "PROFILE",
        "username": req.username,
        "email": req.email,
        "location_lat": Decimal(str(req.location_lat)),
        "location_lon": Decimal(str(req.location_lon)),
        "event_discovery_radius_km": req.event_discovery_radius_km,
        "account_type": req.account_type,
        "profile_picture_url": _normalize_media_url(req.profile_picture_url),
        "created_at": created_at,
        "first_name": req.first_name,
        "last_name": req.last_name,
    }

    users_table.put_item(Item=item)
    return item


@router.get("/profile")
def profile(user_id: str):
    """
    Fetch a user's profile.
    """
    resp = users_table.get_item(
        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
    )
    item = resp.get("Item")
    if not item:
        raise HTTPException(status_code=404, detail="User profile not found")
    if "profile_picture_url" in item:
        item["profile_picture_url"] = _normalize_media_url(item["profile_picture_url"])
    return item


@router.post("/media/profile-upload-url")
def profile_upload_url(req: ProfileMediaUploadUrlRequest):
    object_key = f"{req.user_id}/{req.file_name}"

    upload_url = s3.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": user_media_bucket,
            "Key": object_key,
            "ContentType": req.content_type,
        },
        ExpiresIn=900,
    )

    return {
        "bucket": user_media_bucket,
        "object_key": object_key,
        "upload_url": upload_url,
        "public_url": _public_media_url(user_media_bucket, object_key),
        "expires_in_seconds": 900,
    }


@router.get("/search")
def search_users(request: Request, limit: int = 50):
    """
    Search users by any combination of profile attributes.
    Example: /user/search?username=alice&account_type=USER
    """
    query_items = [
        (key, value)
        for key, value in request.query_params.items()
        if key != "limit"
    ]

    if not query_items:
        raise HTTPException(
            status_code=400,
            detail="Provide at least one search parameter",
        )

    filter_expr = Attr("SK").eq("PROFILE")
    for key, raw_value in query_items:
        if key == "user_id":
            filter_expr = filter_expr & Attr("PK").eq(f"USER#{raw_value}")
            continue

        filter_expr = filter_expr & Attr(key).eq(_parse_query_value(raw_value))

    items = []
    scan_kwargs = {"FilterExpression": filter_expr}

    while len(items) < limit:
        resp = users_table.scan(**scan_kwargs)
        items.extend(resp.get("Items", []))

        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        scan_kwargs["ExclusiveStartKey"] = last_key

    for item in items[:limit]:
        if "profile_picture_url" in item:
            item["profile_picture_url"] = _normalize_media_url(item["profile_picture_url"])

    return {"count": min(len(items), limit), "items": items[:limit]}



# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="User Service")
app.include_router(router)


@app.get("/")
def root():
    return {"service": "user", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}
