import os
import httpx
from fastapi import FastAPI, APIRouter
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from boto3.dynamodb.conditions import Key
from dynamo import users_table, content_table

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
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/feed")


@router.get("/main")
def main_feed(user_id: str):
    """
    Fetch all content posted by this user.
    Equivalent to: PK = USER#<user_id>
    """
    resp = content_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}")
    )
    return resp.get("Items", [])


@router.get("/daily-posts")
async def daily_posts(user_id: str):
    """
    Fetch delivered daily posts for this user by calling the dailypost service.
    """
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.get(f"{DAILYPOST_SERVICE_URL}/dailypost/feed?user_id={user_id}")
        resp.raise_for_status()
        return resp.json()


@router.get("/search")
def search(username: str):
    """
    Fetch a user profile by username.
    PK = USER#<username>, SK = PROFILE
    """
    resp = users_table.get_item(
        Key={"PK": f"USER#{username}", "SK": "PROFILE"}
    )
    return resp.get("Item")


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
