import json
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from functools import lru_cache

from footprint_cache import FootprintCache

GEOAPIFY_BASE = "https://api.geoapify.com"
TIMEOUT_SECONDS = 3.0
FOOTPRINT_TTL_HOURS = 26820
NEGATIVE_FOOTPRINT_TTL_HOURS = 6
POINT_TOLERANCE_DEG = 0.0001

_footprint_cache = FootprintCache(maxsize=512)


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


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_iso(ts: str | None) -> datetime | None:
    if not ts:
        return None
    try:
        parsed = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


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


def _extract_coordinates(feature: dict) -> tuple[float, float]:
    props = feature.get("properties", {})
    lat = props.get("lat")
    lon = props.get("lon")
    if lat is None or lon is None:
        geometry = feature.get("geometry", {})
        if geometry.get("type") == "Point":
            coords = geometry.get("coordinates") or []
            if len(coords) >= 2:
                lon = coords[0]
                lat = coords[1]
    if lat is None or lon is None:
        raise ValueError("provider_geometry_unavailable")
    return float(lat), float(lon)


def _geometry_from_feature(feature: dict) -> dict | None:
    geometry = feature.get("geometry")
    if not isinstance(geometry, dict):
        return None
    geometry_type = geometry.get("type")
    if geometry_type in {"Polygon", "MultiPolygon"}:
        return {"type": geometry_type, "coordinates": geometry.get("coordinates") or []}
    if geometry_type == "Point":
        return None
    raise ValueError("unsupported_provider_geometry")


def _walk_points(node):
    if isinstance(node, (list, tuple)):
        if len(node) >= 2 and all(isinstance(v, (int, float)) for v in node[:2]):
            yield float(node[0]), float(node[1])
        else:
            for child in node:
                yield from _walk_points(child)


def _compute_bbox(geometry: dict) -> list[float]:
    points = list(_walk_points(geometry.get("coordinates") or []))
    if not points:
        raise ValueError("provider_geometry_unavailable")
    lons = [lon for lon, _lat in points]
    lats = [lat for _lon, lat in points]
    return [min(lons), min(lats), max(lons), max(lats)]


def _normalize_footprint(place_id: str, raw: dict) -> dict:
    features = raw.get("features", [])
    if not features:
        raise ValueError("place not found")
    feature = features[0]
    lat, lon = _extract_coordinates(feature)
    geometry = _geometry_from_feature(feature)
    cached_at = _now_iso()
    if geometry:
        return {
            "mode": "polygon",
            "place_id": place_id,
            "geometry": geometry,
            "bbox": _compute_bbox(geometry),
            "centroid": {"lat": lat, "lon": lon},
            "geometry_source": "place_details_full_geometry",
            "provider_updated_at": None,
            "cached_at": cached_at,
        }
    return {
        "mode": "point",
        "place_id": place_id,
        "point": {"lat": lat, "lon": lon},
        "tolerance_deg": POINT_TOLERANCE_DEG,
        "geometry_source": "place_details_point",
        "provider_updated_at": None,
        "cached_at": cached_at,
    }


def _is_cache_fresh(entry: dict | None) -> bool:
    if not entry:
        return False
    cached_at = _parse_iso(entry.get("cached_at"))
    if cached_at is None:
        return False
    ttl_hours = NEGATIVE_FOOTPRINT_TTL_HOURS if entry.get("negative") else FOOTPRINT_TTL_HOURS
    return datetime.now(timezone.utc) - cached_at < timedelta(hours=ttl_hours)


def _positive_cache_entry(value: dict) -> dict:
    return {"negative": False, "value": value, "cached_at": value["cached_at"]}


def _negative_cache_entry(detail: str) -> dict:
    return {"negative": True, "detail": detail, "cached_at": _now_iso()}


def reset_footprint_cache() -> None:
    _footprint_cache.clear()


def _fetch_footprint(place_id: str) -> dict:
    params = {
        "id": place_id,
        "features": "details",
        "details": "full_geometry",
        "apiKey": _api_key(),
    }
    url = f"{GEOAPIFY_BASE}/v2/place-details?{urllib.parse.urlencode(params)}"
    return _http_get(url)


def get_footprint(place_id: str) -> dict:
    cached = _footprint_cache.get(place_id)
    if _is_cache_fresh(cached):
        if cached.get("negative"):
            raise ValueError(cached.get("detail", "provider_geometry_unavailable"))
        return cached["value"]
    try:
        footprint = _normalize_footprint(place_id, _fetch_footprint(place_id))
    except ValueError as exc:
        detail = str(exc)
        _footprint_cache.set(place_id, _negative_cache_entry(detail))
        raise
    except Exception:
        if cached and not cached.get("negative"):
            return cached["value"]
        raise
    _footprint_cache.set(place_id, _positive_cache_entry(footprint))
    return footprint


def autocomplete(text: str, lat=None, lon=None) -> list[dict]:
    raw = json.loads(_cached_get("autocomplete", text.strip().lower(), _bucket(lat), _bucket(lon), None))
    return [_normalise_feature(f) for f in raw.get("features", [])][:5]


def resolve(place_id: str):
    raw = json.loads(_cached_get("resolve", "", None, None, place_id))
    feats = raw.get("features", [])
    return _normalise_feature(feats[0]) if feats else None
