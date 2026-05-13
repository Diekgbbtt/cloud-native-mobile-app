import base64
import json

from fastapi import Header, HTTPException


def sub_from_bearer(authorization: str) -> str | None:
    try:
        if not authorization.startswith("Bearer "):
            return None
        payload_b64 = authorization[7:].split(".")[1]
        padding = (4 - len(payload_b64) % 4) % 4
        payload = json.loads(base64.urlsafe_b64decode(payload_b64 + "=" * padding))
        return payload.get("sub")
    except Exception:
        return None


def get_caller_id(authorization: str = Header(..., alias="Authorization")) -> str:
    sub = sub_from_bearer(authorization)
    if not sub:
        raise HTTPException(status_code=401, detail="Invalid or missing authorization token")
    return sub
