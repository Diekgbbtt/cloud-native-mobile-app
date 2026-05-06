from fastapi import FastAPI, APIRouter, HTTPException, Query

import geoapify_client

app = FastAPI()
router = APIRouter(prefix="/location")


@router.get("/autocomplete")
def autocomplete(
    text: str = Query(..., min_length=1),
    lat: float | None = None,
    lon: float | None = None,
):
    if len(text.strip()) < 3:
        raise HTTPException(status_code=400, detail="text must be >= 3 chars")
    try:
        return geoapify_client.autocomplete(text, lat, lon)
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))
    except Exception:
        raise HTTPException(status_code=502, detail="geoapify_unavailable")


@router.get("/resolve")
def resolve(place_id: str = Query(...)):
    try:
        place = geoapify_client.resolve(place_id)
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))
    except Exception:
        raise HTTPException(status_code=502, detail="geoapify_unavailable")
    if not place:
        raise HTTPException(status_code=404, detail="place not found")
    return place


@router.get("/footprint")
def footprint(place_id: str = Query(...)):
    try:
        return geoapify_client.get_footprint(place_id)
    except ValueError as e:
        detail = str(e)
        if detail == "place not found":
            raise HTTPException(status_code=404, detail=detail)
        if detail == "unsupported_provider_geometry":
            raise HTTPException(status_code=422, detail=detail)
        raise HTTPException(status_code=422, detail="provider_geometry_unavailable")
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))
    except Exception:
        raise HTTPException(status_code=502, detail="geoapify_unavailable")


app.include_router(router)
