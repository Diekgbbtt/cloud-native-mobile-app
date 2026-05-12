import base64
import json

from fastapi import Header, HTTPException


def _sub_from_bearer(authorization: str) -> str | None:
    try:
        token = authorization.removeprefix("Bearer ").strip()
        payload_b64 = token.split(".")[1]
        padding = 4 - len(payload_b64) % 4
        if padding != 4:
            payload_b64 += "=" * padding
        payload = json.loads(base64.urlsafe_b64decode(payload_b64))
        return payload.get("sub")
    except Exception:
        return None


def get_caller_id(authorization: str = Header(..., alias="Authorization")) -> str:
    sub = _sub_from_bearer(authorization)
    if not sub:
        raise HTTPException(status_code=401, detail="Invalid or missing authorization token")
    return sub
