import json
import os
import urllib.parse
import urllib.request
from functools import lru_cache

GEOAPIFY_BASE = "https://api.geoapify.com"
TIMEOUT_SECONDS = 3.0


def _api_key() -> str:
    key = os.environ.get("GEOAPIFY_API_KEY")
    if not key:
        raise RuntimeError("GEOAPIFY_API_KEY not set")
    return key


def _http_get(url: str) -> dict:
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as r:  # nosec B310
        return json.loads(r.read().decode())


def _bucket(v):
    if v is None:
        return None
    return round(float(v), 1)


@lru_cache(maxsize=1024)
def _cached_get(kind: str, text: str, lat_b, lon_b, place_id):
    if kind == "autocomplete":
        params = {"text": text, "limit": 5, "apiKey": _api_key()}
        if lat_b is not None and lon_b is not None:
            params["bias"] = f"proximity:{lon_b},{lat_b}"
        url = f"{GEOAPIFY_BASE}/v1/geocode/autocomplete?{urllib.parse.urlencode(params)}"
    elif kind == "resolve":
        params = {"id": place_id, "apiKey": _api_key()}
        url = f"{GEOAPIFY_BASE}/v2/place-details?{urllib.parse.urlencode(params)}"
    else:
        raise ValueError(kind)
    return json.dumps(_http_get(url))


def _normalise_feature(feat: dict) -> dict:
    p = feat.get("properties", feat)
    return {
        "place_id": p.get("place_id") or p.get("id") or "",
        "name": p.get("name") or p.get("address_line1") or p.get("formatted", ""),
        "formatted_address": p.get("formatted", ""),
        "city": p.get("city"),
        "country": p.get("country"),
        "lat": p.get("lat"),
        "lon": p.get("lon"),
    }


def autocomplete(text: str, lat=None, lon=None) -> list[dict]:
    raw = json.loads(_cached_get("autocomplete", text.strip().lower(), _bucket(lat), _bucket(lon), None))
    return [_normalise_feature(f) for f in raw.get("features", [])][:5]


def resolve(place_id: str):
    raw = json.loads(_cached_get("resolve", "", None, None, place_id))
    feats = raw.get("features", [])
    return _normalise_feature(feats[0]) if feats else None
