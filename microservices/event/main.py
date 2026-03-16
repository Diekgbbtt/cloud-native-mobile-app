from fastapi import FastAPI, APIRouter
from pydantic import BaseModel
from dynamo import users_table, social_graph_table, events_table


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class EventCreateRequest(BaseModel):
    event_id: str
    scope: str
    start_time: str


# ---------------------------------------------------------
# Router 
# ---------------------------------------------------------

router = APIRouter(prefix="/event")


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
    return resp.get("Item")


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
