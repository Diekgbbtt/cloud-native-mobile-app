from fastapi import FastAPI, APIRouter
from pydantic import BaseModel
from boto3.dynamodb.conditions import Key
from dynamo import users_table, social_graph_table


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class NewsletterSelection(BaseModel):
    user_id: str
    friend_ids: list[str]


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/newsletter")


@router.get("/daily")
def daily(user_id: str):
    """
    Return the user's profile + their social graph (friends).
    """
    profile_resp = users_table.get_item(
        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
    )
    profile = profile_resp.get("Item")

    friends_resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}")
    )
    friends = friends_resp.get("Items", [])

    return {"profile": profile, "friends": friends}


@router.post("/select-friends")
def select_friends(req: NewsletterSelection):
    """
    Store selected friends for newsletter preferences.
    """
    item = {
        "PK": f"USER#{req.user_id}",
        "SK": "NEWSLETTER_SELECTION",
        "friends": req.friend_ids,
    }

    users_table.put_item(Item=item)
    return item


@router.get("/settings")
def settings(user_id: str):
    """
    Fetch stored newsletter friend selection.
    """
    resp = users_table.get_item(
        Key={"PK": f"USER#{user_id}", "SK": "NEWSLETTER_SELECTION"}
    )
    return resp.get("Item")


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="Newsletter Service")
app.include_router(router)


@app.get("/")
def root():
    return {"service": "newsletter", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}
