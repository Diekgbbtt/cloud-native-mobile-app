import os

import httpx
from fastapi import HTTPException

LOCATION_SERVICE_URL = os.getenv("LOCATION_SERVICE_URL", "http://location:3006")
TIMEOUT_SECONDS = 5.0


def fetch_location_footprint(place_id: str) -> dict:
    try:
        with httpx.Client() as client:
            response = client.get(
                f"{LOCATION_SERVICE_URL}/location/footprint",
                params={"place_id": place_id},
                timeout=TIMEOUT_SECONDS,
            )
    except Exception:
        raise HTTPException(status_code=502, detail="location_service_unavailable")

    if response.status_code in (404, 422):
        try:
            detail = response.json().get("detail")
        except Exception:
            detail = None
        raise HTTPException(status_code=response.status_code, detail=detail or response.text)
    if response.status_code >= 500:
        raise HTTPException(status_code=502, detail="geoapify_unavailable")
    response.raise_for_status()
    return response.json()
