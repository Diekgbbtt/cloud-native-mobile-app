import os
from functools import lru_cache

import httpx
from fastapi import Header, HTTPException
from jose import JWTError, jwt


@lru_cache(maxsize=1)
def _jwks() -> dict:
    url = os.environ["COGNITO_JWKS_URL"]
    resp = httpx.get(url, timeout=5)
    resp.raise_for_status()
    return resp.json()


def get_caller_id(authorization: str = Header(..., alias="Authorization")) -> str:
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Invalid or missing authorization token")
    token = authorization[7:]
    try:
        payload = jwt.decode(token, _jwks(), algorithms=["RS256"])
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or missing authorization token")
    sub = payload.get("sub")
    if not sub:
        raise HTTPException(status_code=401, detail="Token missing sub claim")
    return sub
