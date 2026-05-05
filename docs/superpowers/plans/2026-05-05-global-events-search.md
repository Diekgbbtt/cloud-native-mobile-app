# Global Events Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build backend-only global event search by `place_id`, using Geoapify-backed provider geometry through the location service and executing global-event containment in the event service.

**Architecture:** The location service remains the sole Geoapify integration boundary and exposes a normalized footprint endpoint with defensive parsing and long-lived in-memory caching. The event service owns `GET /event/global-search`, fetches normalized footprints from the location service, queries global events from DynamoDB, prunes candidates by bbox or point tolerance, and runs final containment in dedicated geometry helpers.

**Tech Stack:** FastAPI, boto3 DynamoDB, httpx, Python standard library geometry helpers, pytest, moto, Terraform API Gateway route wiring.

---

### Task 1: Add Geoapify footprint resolution and cache to location service

**Files:**
- Create: `microservices/location/footprint_cache.py`
- Modify: `microservices/location/geoapify_client.py`
- Modify: `microservices/location/main.py`
- Test: `microservices/test/test_location_service.py`

- [ ] **Step 1: Write failing location-service tests for footprint normalization and route behavior**

```python
def test_get_footprint_polygon_cached(monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    geoapify_client.reset_footprint_cache()
    payload = {
        "features": [
            {
                "properties": {
                    "place_id": "poly-1",
                    "lat": 47.3769,
                    "lon": 8.5417,
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[[8.53, 47.37], [8.55, 47.37], [8.55, 47.38], [8.53, 47.38], [8.53, 47.37]]],
                },
            }
        ]
    }
    with patch.object(geoapify_client, "_http_get", return_value=payload) as mocked:
        first = geoapify_client.get_footprint("poly-1")
        second = geoapify_client.get_footprint("poly-1")
    assert first["mode"] == "polygon"
    assert first["bbox"] == [8.53, 47.37, 8.55, 47.38]
    assert second == first
    assert mocked.call_count == 1


def test_get_footprint_returns_point_when_geometry_missing(monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    geoapify_client.reset_footprint_cache()
    payload = {"features": [{"properties": {"place_id": "pt-1", "lat": 47.3769, "lon": 8.5417}}]}
    with patch.object(geoapify_client, "_http_get", return_value=payload):
        result = geoapify_client.get_footprint("pt-1")
    assert result["mode"] == "point"
    assert result["point"] == {"lat": 47.3769, "lon": 8.5417}


def test_get_footprint_uses_stale_cache_when_refresh_fails(monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    geoapify_client.reset_footprint_cache()
    payload = {"features": [{"properties": {"place_id": "poly-2", "lat": 47.3769, "lon": 8.5417}}]}
    with patch.object(geoapify_client, "_http_get", return_value=payload):
        first = geoapify_client.get_footprint("poly-2")
    geoapify_client._footprint_cache["poly-2"]["cached_at"] = "2000-01-01T00:00:00+00:00"
    with patch.object(geoapify_client, "_http_get", side_effect=OSError("upstream down")):
        second = geoapify_client.get_footprint("poly-2")
    assert second == first


def test_footprint_route_returns_422_when_provider_has_no_usable_coordinates(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys
    geo = sys.modules["geoapify_client"]
    geo.reset_footprint_cache()
    with patch.object(geo, "_http_get", return_value={"features": [{"properties": {"place_id": "bad"}}]}):
        r = location_client.get("/location/footprint", params={"place_id": "bad"})
    assert r.status_code == 422
```

- [ ] **Step 2: Run the location tests and verify the new cases fail**

Run: `pytest microservices/test/test_location_service.py -q`
Expected: FAIL with missing `get_footprint`, missing `reset_footprint_cache`, and missing `/location/footprint`.

- [ ] **Step 3: Implement minimal footprint cache module**

```python
from collections import OrderedDict


class FootprintCache:
    def __init__(self, maxsize: int = 512):
        self.maxsize = maxsize
        self._data = OrderedDict()

    def get(self, key: str):
        value = self._data.get(key)
        if value is None:
            return None
        self._data.move_to_end(key)
        return value

    def set(self, key: str, value: dict):
        self._data[key] = value
        self._data.move_to_end(key)
        while len(self._data) > self.maxsize:
            self._data.popitem(last=False)

    def clear(self):
        self._data.clear()
```

- [ ] **Step 4: Implement defensive Geoapify footprint normalization and stale-on-error cache behavior**

```python
FOOTPRINT_TTL_HOURS = 26820
NEGATIVE_FOOTPRINT_TTL_HOURS = 6
POINT_TOLERANCE_DEG = 0.0001


def get_footprint(place_id: str) -> dict:
    cached = _footprint_cache.get(place_id)
    if _is_cache_fresh(cached):
        if cached.get("negative"):
            raise ValueError("provider_geometry_unavailable")
        return cached["value"]
    try:
        footprint = _fetch_and_normalize_footprint(place_id)
    except ValueError:
        _footprint_cache.set(place_id, _negative_cache_entry())
        raise
    except Exception:
        if cached and not cached.get("negative"):
            return cached["value"]
        raise
    _footprint_cache.set(place_id, _positive_cache_entry(footprint))
    return footprint
```

- [ ] **Step 5: Expose the new route from location service**

```python
@router.get("/footprint")
def footprint(place_id: str = Query(...)):
    try:
        return geoapify_client.get_footprint(place_id)
    except ValueError as e:
        detail = str(e)
        if detail == "provider_geometry_unavailable":
            raise HTTPException(status_code=422, detail=detail)
        if detail == "place not found":
            raise HTTPException(status_code=404, detail=detail)
        raise HTTPException(status_code=422, detail="unsupported_provider_geometry")
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))
    except Exception:
        raise HTTPException(status_code=502, detail="geoapify_unavailable")
```

- [ ] **Step 6: Run the location tests and verify they pass**

Run: `pytest microservices/test/test_location_service.py -q`
Expected: PASS

- [ ] **Step 7: Commit the location-service footprint work**

```bash
git add microservices/location/footprint_cache.py microservices/location/geoapify_client.py microservices/location/main.py microservices/test/test_location_service.py
git commit -m "feat(location): add provider footprint resolution"
```

### Task 2: Add event-owned global search endpoint and geometry matching

**Files:**
- Create: `microservices/event/geo_search.py`
- Create: `microservices/event/location_service_client.py`
- Modify: `microservices/event/main.py`
- Modify: `microservices/test/conftest.py`
- Test: `microservices/test/test_event_service.py`

- [ ] **Step 1: Write failing event-service tests for polygon and point search**

```python
def test_global_search_returns_events_inside_polygon(event_client, monkeypatch):
    import main as event_main
    monkeypatch.setattr(
        event_main,
        "_get_location_footprint",
        lambda place_id: {
            "mode": "polygon",
            "place_id": place_id,
            "geometry": {
                "type": "Polygon",
                "coordinates": [[[8.53, 47.37], [8.55, 47.37], [8.55, 47.38], [8.53, 47.38], [8.53, 47.37]]],
            },
            "bbox": [8.53, 47.37, 8.55, 47.38],
            "centroid": {"lat": 47.375, "lon": 8.54},
            "geometry_source": "place_details_full_geometry",
            "cached_at": "2026-05-05T00:00:00+00:00",
        },
    )
    _seed_global_event("in-poly", 47.3769, 8.5417)
    _seed_global_event("out-poly", 48.8566, 2.3522)
    r = event_client.get("/event/global-search", params={"place_id": "zurich"})
    assert r.status_code == 200
    assert [item["event_id"] for item in r.json()["items"]] == ["in-poly"]


def test_global_search_returns_events_at_provider_point(event_client, monkeypatch):
    import main as event_main
    monkeypatch.setattr(
        event_main,
        "_get_location_footprint",
        lambda place_id: {
            "mode": "point",
            "place_id": place_id,
            "point": {"lat": 47.3769, "lon": 8.5417},
            "tolerance_deg": 0.0001,
            "geometry_source": "place_details_point",
            "cached_at": "2026-05-05T00:00:00+00:00",
        },
    )
    _seed_global_event("same-point", 47.37691, 8.54169)
    _seed_global_event("other-point", 47.39, 8.60)
    r = event_client.get("/event/global-search", params={"place_id": "opera"})
    assert r.status_code == 200
    assert [item["event_id"] for item in r.json()["items"]] == ["same-point"]


def test_global_search_maps_location_service_geometry_error_to_422(event_client, monkeypatch):
    import main as event_main
    monkeypatch.setattr(event_main, "_get_location_footprint", lambda _place_id: (_ for _ in ()).throw(HTTPException(status_code=422, detail="provider_geometry_unavailable")))
    r = event_client.get("/event/global-search", params={"place_id": "bad"})
    assert r.status_code == 422
```

- [ ] **Step 2: Run targeted event tests and verify they fail**

Run: `pytest microservices/test/test_event_service.py -q`
Expected: FAIL with missing `/event/global-search` and missing `_get_location_footprint`.

- [ ] **Step 3: Implement isolated geometry helpers and location-service client**

```python
def point_in_polygon(lat: float, lon: float, geometry: dict) -> bool:
    geometry_type = geometry.get("type")
    if geometry_type == "Polygon":
        return _point_in_polygon_rings(lat, lon, geometry["coordinates"])
    if geometry_type == "MultiPolygon":
        return any(_point_in_polygon_rings(lat, lon, polygon) for polygon in geometry["coordinates"])
    return False


def fetch_location_footprint(place_id: str) -> dict:
    with httpx.Client() as client:
        response = client.get(
            f"{LOCATION_SERVICE_URL}/location/footprint",
            params={"place_id": place_id},
            timeout=5.0,
        )
    if response.status_code == 422:
        raise HTTPException(status_code=422, detail=response.json().get("detail", "provider_geometry_unavailable"))
    response.raise_for_status()
    return response.json()
```

- [ ] **Step 4: Implement event-service global search route and candidate filtering**

```python
@router.get("/global-search")
def global_search(place_id: str, offset: int = 0, limit: int = 50):
    footprint = _get_location_footprint(place_id)
    candidates = _query_future_global_events()
    matched = _match_events_to_footprint(candidates, footprint)
    page = matched[offset:offset + limit]
    return {"count": len(page), "total": len(matched), "items": page}
```

- [ ] **Step 5: Extend the moto Events table with the global-events GSI**

```python
        dynamodb.create_table(
            TableName="Events",
            KeySchema=[...],
            AttributeDefinitions=[
                ...,
                {"AttributeName": "is_global", "AttributeType": "S"},
            ],
            GlobalSecondaryIndexes=[
                ...,
                {
                    "IndexName": "GlobalEventsTimeIndex",
                    "KeySchema": [
                        {"AttributeName": "is_global", "KeyType": "HASH"},
                        {"AttributeName": "start_time", "KeyType": "RANGE"},
                    ],
                    "Projection": {"ProjectionType": "ALL"},
                },
            ],
            BillingMode="PAY_PER_REQUEST",
        )
```

- [ ] **Step 6: Run event tests and verify the new cases pass**

Run: `pytest microservices/test/test_event_service.py -q`
Expected: PASS

- [ ] **Step 7: Commit the event-service search work**

```bash
git add microservices/event/geo_search.py microservices/event/location_service_client.py microservices/event/main.py microservices/test/conftest.py microservices/test/test_event_service.py
git commit -m "feat(event): add provider-footprint global search"
```

### Task 3: Wire the route and run focused verification

**Files:**
- Modify: `terraform/modules/apigateway/apigateway.tf`
- Test: `microservices/test/test_location_service.py`
- Test: `microservices/test/test_event_service.py`

- [ ] **Step 1: Add API Gateway wiring for the new event endpoint**

```hcl
        global_search = {
          path    = "global-search"
          methods = ["GET"]
        }
```

- [ ] **Step 2: Run focused backend verification**

Run: `pytest microservices/test/test_location_service.py microservices/test/test_event_service.py -q`
Expected: PASS

- [ ] **Step 3: Run a final diff check**

Run: `git diff --stat HEAD~2..HEAD`
Expected: Shows location service, event service, tests, and API Gateway changes only.

- [ ] **Step 4: Commit the route wiring**

```bash
git add terraform/modules/apigateway/apigateway.tf
git commit -m "feat(api): expose event global search route"
```

---

## Self-Review

- Spec coverage: footprint resolution, long-lived cache, stale-on-error behavior, normalized provider boundary, event-owned search endpoint, bbox pruning, polygon containment, point fallback, API Gateway exposure, and focused tests are all covered by Tasks 1-3.
- Placeholder scan: no `TODO`, `TBD`, or unresolved file references remain.
- Type consistency: `place_id`, `SearchFootprint` modes, `/location/footprint`, and `/event/global-search` names are consistent across tasks.
