from urllib.parse import quote

from fastapi import FastAPI, APIRouter
from pydantic import BaseModel
from dynamo import (
    users_table,
    social_graph_table,
    events_table,
    s3,
    event_media_bucket,
    media_public_base_url,
)


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class EventCreateRequest(BaseModel):
    event_id: str
    scope: str
    start_time: str
    cover_image_url: str | None = None


class EventMediaUploadUrlRequest(BaseModel):
    event_id: str
    file_name: str
    content_type: str = "image/jpeg"


# ---------------------------------------------------------
# Router 
# ---------------------------------------------------------

router = APIRouter(prefix="/event")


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


@router.post("/create")
def create_event(req: EventCreateRequest):
    """
    Create an event with basic metadata.
    PK = EVENT#<event_id>
    SK = METADATA
    """
    item = {
        "PK": f"EVENT#{req.event_id}",
        "SK": "METADATA",
        "event_scope": req.scope,
        "start_time": req.start_time,
        "cover_image_url": _normalize_media_url(req.cover_image_url),
    }

    events_table.put_item(Item=item)
    return item


@router.get("/details")
def event_details(event_id: str):
    """
    Fetch event details.
    PK = EVENT#<event_id>
    SK = METADATA
    """
    resp = events_table.get_item(
        Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
    )
    item = resp.get("Item")
    if item and "cover_image_url" in item:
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
app.include_router(router)


@app.get("/")
def root():
    return {"service": "event", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}
