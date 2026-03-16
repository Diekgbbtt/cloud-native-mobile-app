from fastapi import FastAPI, APIRouter
from pydantic import BaseModel
from boto3.dynamodb.conditions import Key
from dynamo import users_table, content_table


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


@router.post("/like")
def like(req: LikeRequest):
    """
    Like content.
    PK = CONTENT#<content_id>
    SK = LIKE#<user_id>
    """
    item = {
        "PK": f"CONTENT#{req.content_id}",
        "SK": f"LIKE#{req.user_id}",
    }
    content_table.put_item(Item=item)
    return item


@router.post("/comment")
def comment(req: CommentRequest):
    """
    Comment on content.
    PK = CONTENT#<content_id>
    SK = COMMENT#<user_id>
    """
    item = {
        "PK": f"CONTENT#{req.content_id}",
        "SK": f"COMMENT#{req.user_id}",
        "text": req.text,
    }
    content_table.put_item(Item=item)
    return item


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="Feed Service")
app.include_router(router)


@app.get("/")
def root():
    return {"service": "feed", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}
