from datetime import datetime, timezone

from fastapi import FastAPI, APIRouter
from pydantic import BaseModel
from boto3.dynamodb.conditions import Key
from dynamo import users_table, chat_table


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class ChatMessage(BaseModel):
    chat_id: str
    sender: str
    text: str


# ---------------------------------------------------------
# Router 
# ---------------------------------------------------------

router = APIRouter(prefix="/chat")


@router.post("/send")
def send_message(msg: ChatMessage):
    """
    Send a message in a chat.
    PK = CHAT#<chat_id>
    SK = MSG#<timestamp>#<sender>   (unique per message, sorts chronologically)
    """
    timestamp = datetime.now(timezone.utc).isoformat()
    item = {
        "PK": f"CHAT#{msg.chat_id}",
        "SK": f"MSG#{timestamp}#{msg.sender}",
        "sender": msg.sender,
        "text": msg.text,
        "sent_at": timestamp,
    }

    chat_table.put_item(Item=item)
    return item


@router.get("/history")
def chat_history(chat_id: str):
    """
    Fetch all messages in a chat.
    PK = CHAT#<chat_id>
    """
    resp = chat_table.query(
        KeyConditionExpression=Key("PK").eq(f"CHAT#{chat_id}")
    )
    return resp.get("Items", [])


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="Chat Service")
app.include_router(router)


@app.get("/")
def root():
    return {"service": "chat", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}
