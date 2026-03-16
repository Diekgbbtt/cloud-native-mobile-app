from fastapi import FastAPI, APIRouter, HTTPException
from pydantic import BaseModel
from dynamo import users_table


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class RegisterRequest(BaseModel):
    user_id: str
    location: str


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/user")


@router.post("/register")
def register(req: RegisterRequest):
    """
    Register a user with a location.
    PK = USER#<user_id>
    SK = PROFILE
    """
    item = {
        "PK": f"USER#{req.user_id}",
        "SK": "PROFILE",
        "location": req.location,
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
    return item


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
