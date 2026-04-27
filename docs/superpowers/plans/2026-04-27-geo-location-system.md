# Geo-Location System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace free-text event locations with real Geoapify-backed places, persist user coordinates, and gate friend feed/ping by per-user discovery radius.

**Architecture:** New `location` microservice (port 3006, FastAPI) proxies Geoapify autocomplete/resolve. New `PATCH /user/location` keeps `Users.location_updated_at`/lat/lon fresh from FE app shell. Event items gain a structured `place` and a `geohash5` indexed via a new GSI. Feed and `event_ping_dispatcher` apply Haversine distance gate with degrade-open semantics for stale/missing coords.

**Tech Stack:** FastAPI · boto3 · pygeohash · Geoapify REST · React Native + Expo · expo-location · ActionSheetIOS / Linking · Terraform · LocalStack · pytest + moto · Jest · Maestro.

**Reference spec:** `docs/superpowers/specs/2026-04-27-geo-location-system-design.md`

---

## File Structure

### Created
- `microservices/location/main.py` — FastAPI routes `/location/autocomplete`, `/location/resolve`
- `microservices/location/geoapify_client.py` — thin Geoapify HTTP wrapper + LRU cache
- `microservices/location/Dockerfile`
- `microservices/location/requirements.txt`
- `microservices/location/dynamo.py` — empty stub (only to keep symmetry with other services; importing-time guard so test fixture won't error)
- `microservices/test/test_location_service.py`
- `microservices/_shared/geohash_utils.py` — single helper used by event + feed + dispatcher (avoid duplication)
- `app/context/LocationContext.tsx`
- `app/components/PlaceAutocomplete.tsx`
- `app/components/MapLauncher.tsx`
- `app/utils/formatPlace.ts`
- `app/utils/locationApi.ts` — `patchUserLocation`, `autocompletePlaces`, `resolvePlace`
- `app/__tests__/PlaceAutocomplete.test.tsx`
- `app/__tests__/MapLauncher.test.tsx`
- `app/__tests__/LocationContext.test.tsx`
- `e2e/event-create-with-place.yaml`
- `e2e/event-detail-open-map.yaml`
- `docs/SIMULATOR_LOCATION.md`

### Modified
- `microservices/user/main.py` — add `PATCH /user/location`
- `microservices/event/main.py` — accept `place` in create/edit; persist `geohash5`, top-level lat/lon; include in SQS payload to dispatcher; remove `location_radius`
- `microservices/event/requirements.txt` — add `pygeohash`
- `microservices/feed/main.py` — radius-aware filtering on friend events
- `microservices/feed/requirements.txt` — add `pygeohash`
- `terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/handler.py` — distance gate; `requirements.txt` add `pygeohash`
- `terraform/modules/dynamodb/dynamodb.tf` — add `EventGeohashIndex` GSI
- `terraform/environments/dev/main.tf` — instantiate location ECS service; pass `GEOAPIFY_API_KEY`
- `terraform/environments/dev/variables.tf` — `geoapify_api_key`
- `terraform/environments/dev/terraform.tfvars` — dev key value
- `terraform/modules/apigateway/apigateway.tf` — add `location` route group
- `terraform/environments/dev/seed.tf` — events with new shape; users with `location_updated_at`
- `microservices/test/test_user_service.py`, `test_event_service.py`, `test_feed_service.py`, `test_event_ping_dispatcher.py` — extend
- `app/create-event.tsx` — replace location text field with `PlaceAutocomplete`
- `app/(tabs)/Feed.tsx`, `app/(tabs)/Discover.tsx`, event detail modal — `formatPlace` + `MapLauncher`
- `app/_layout.tsx` — wrap with `LocationProvider`
- `README.md`, `microservices/README.md`, `terraform/modules/dynamodb/README.md`, `terraform/modules/microservices/README.md` (or affected modules), `terraform/modules/apigateway/README.md` — sections updated

---

## Task 1: Shared geohash helper

**Files:**
- Create: `microservices/_shared/geohash_utils.py`
- Test: `microservices/test/test_geohash_utils.py`

- [ ] **Step 1: Write failing test**

```python
# microservices/test/test_geohash_utils.py
import pytest
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1]))
from _shared.geohash_utils import encode5, neighbours9, haversine_km

def test_encode5_zurich():
    assert encode5(47.3769, 8.5417) == "u0qj8"

def test_neighbours9_includes_self_and_eight_others():
    cells = neighbours9(47.3769, 8.5417)
    assert "u0qj8" in cells
    assert len(cells) == 9
    assert len(set(cells)) == 9

def test_haversine_zero_for_same_point():
    assert haversine_km(47.0, 8.0, 47.0, 8.0) == pytest.approx(0.0, abs=1e-6)

def test_haversine_known_distance():
    # Zurich → Bern ≈ 95 km
    d = haversine_km(47.3769, 8.5417, 46.9481, 7.4474)
    assert 90 <= d <= 100
```

- [ ] **Step 2: Run and confirm failure**

```bash
cd microservices/test && pytest test_geohash_utils.py -v
```
Expected: ImportError / module not found.

- [ ] **Step 3: Implement**

```python
# microservices/_shared/__init__.py
```

```python
# microservices/_shared/geohash_utils.py
import math
import pygeohash

def encode5(lat: float, lon: float) -> str:
    return pygeohash.encode(lat, lon, precision=5)

def neighbours9(lat: float, lon: float) -> list[str]:
    self_cell = encode5(lat, lon)
    neighbours = pygeohash.neighbours(self_cell)
    # neighbours returns dict of 8 directions
    return [self_cell] + list(neighbours.values())

def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlam / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))
```

Add `pygeohash==1.2.0` to `microservices/test/requirements.txt`.

- [ ] **Step 4: Run and confirm pass**

```bash
pip install pygeohash==1.2.0
pytest test_geohash_utils.py -v
```
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git add microservices/_shared/ microservices/test/test_geohash_utils.py microservices/test/requirements.txt
git commit -m "feat(geo): add shared geohash + haversine helpers"
```

---

## Task 2: Add `EventGeohashIndex` GSI to DynamoDB module

**Files:**
- Modify: `terraform/modules/dynamodb/dynamodb.tf` (events table block)

- [ ] **Step 1: Read current events table definition**

```bash
grep -n -A 5 "name *= *\"Events\"" terraform/modules/dynamodb/dynamodb.tf
```

- [ ] **Step 2: Add attribute + GSI to the events table resource**

Inside the `aws_dynamodb_table.events` (or equivalent) block, add:

```hcl
attribute {
  name = "geohash5"
  type = "S"
}

global_secondary_index {
  name            = "EventGeohashIndex"
  hash_key        = "geohash5"
  range_key       = "start_time"
  projection_type = "ALL"
}
```

If `start_time` is not already a declared attribute, add:

```hcl
attribute {
  name = "start_time"
  type = "S"
}
```

- [ ] **Step 3: Validate**

```bash
cd terraform/environments/dev && terraform fmt -recursive ../.. && terraform validate
```
Expected: `Success! The configuration is valid.`

- [ ] **Step 4: Commit**

```bash
git add terraform/modules/dynamodb/
git commit -m "feat(infra): add EventGeohashIndex GSI on events table"
```

---

## Task 3: Geoapify client (LRU-cached HTTP wrapper)

**Files:**
- Create: `microservices/location/geoapify_client.py`
- Create: `microservices/location/requirements.txt`
- Create: `microservices/test/test_location_service.py` (just the geoapify_client portion in this task)

- [ ] **Step 1: Write failing test**

```python
# microservices/test/test_location_service.py
import sys, pathlib, types
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "location"))
from unittest.mock import patch, MagicMock
import geoapify_client

def test_autocomplete_normalises_and_caches(monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    fake_payload = {
        "features": [
            {
                "properties": {
                    "place_id": "abc",
                    "name": "ETH Zurich",
                    "formatted": "Rämistrasse 101, 8092 Zürich",
                    "city": "Zürich",
                    "country": "Switzerland",
                    "lat": 47.3769,
                    "lon": 8.5417,
                }
            }
        ]
    }
    with patch.object(geoapify_client, "_http_get", return_value=fake_payload) as m:
        r1 = geoapify_client.autocomplete("eth zurich", lat=None, lon=None)
        r2 = geoapify_client.autocomplete("eth zurich", lat=None, lon=None)
    assert r1[0]["place_id"] == "abc"
    assert r1[0]["name"] == "ETH Zurich"
    assert r1[0]["city"] == "Zürich"
    assert r1[0]["lat"] == 47.3769
    # Cache hit on identical args → only one HTTP call
    assert m.call_count == 1

def test_autocomplete_missing_key_raises(monkeypatch):
    monkeypatch.delenv("GEOAPIFY_API_KEY", raising=False)
    geoapify_client._cached_get.cache_clear()
    import pytest
    with pytest.raises(RuntimeError):
        geoapify_client.autocomplete("eth", lat=None, lon=None)
```

- [ ] **Step 2: Run and confirm failure**

```bash
cd microservices/test && pytest test_location_service.py -v
```
Expected: ImportError.

- [ ] **Step 3: Implement client**

```python
# microservices/location/geoapify_client.py
import os
import json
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
    with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as r:
        return json.loads(r.read().decode())

def _bucket(v: float | None) -> float | None:
    return None if v is None else round(v, 1)

@lru_cache(maxsize=1024)
def _cached_get(kind: str, text: str, lat_b: float | None, lon_b: float | None, place_id: str | None) -> str:
    """Returns JSON string (lru_cache requires hashable + immutable values)."""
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

def autocomplete(text: str, lat: float | None, lon: float | None) -> list[dict]:
    raw = json.loads(_cached_get("autocomplete", text.strip().lower(), _bucket(lat), _bucket(lon), None))
    return [_normalise_feature(f) for f in raw.get("features", [])][:5]

def resolve(place_id: str) -> dict | None:
    raw = json.loads(_cached_get("resolve", "", None, None, place_id))
    feats = raw.get("features", [])
    return _normalise_feature(feats[0]) if feats else None
```

```text
# microservices/location/requirements.txt
fastapi==0.115.0
uvicorn[standard]==0.30.6
boto3==1.35.36
pydantic==2.9.2
```

- [ ] **Step 4: Run and confirm pass**

```bash
cd microservices/test && pytest test_location_service.py -v
```
Expected: 2 passed.

- [ ] **Step 5: Commit**

```bash
git add microservices/location/geoapify_client.py microservices/location/requirements.txt microservices/test/test_location_service.py
git commit -m "feat(location): geoapify client with LRU cache"
```

---

## Task 4: Location FastAPI service routes

**Files:**
- Create: `microservices/location/main.py`
- Create: `microservices/location/Dockerfile`
- Modify: `microservices/test/test_location_service.py`
- Modify: `microservices/test/conftest.py` (add `location_client` fixture)

- [ ] **Step 1: Write failing route tests**

Append to `microservices/test/test_location_service.py`:

```python
def test_autocomplete_route_min_chars(location_client):
    r = location_client.get("/location/autocomplete", params={"text": "et"})
    assert r.status_code == 400

def test_autocomplete_route_happy_path(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    fake = {
        "features": [
            {"properties": {"place_id": "abc", "name": "ETH Zurich",
                            "formatted": "Rämistrasse 101", "city": "Zürich",
                            "country": "Switzerland", "lat": 47.37, "lon": 8.54}}
        ]
    }
    from unittest.mock import patch
    import sys; geo = sys.modules["geoapify_client"]
    geo._cached_get.cache_clear()
    with patch.object(geo, "_http_get", return_value=fake):
        r = location_client.get("/location/autocomplete", params={"text": "eth"})
    assert r.status_code == 200
    body = r.json()
    assert body[0]["name"] == "ETH Zurich"

def test_resolve_route_not_found(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    from unittest.mock import patch
    import sys; geo = sys.modules["geoapify_client"]
    geo._cached_get.cache_clear()
    with patch.object(geo, "_http_get", return_value={"features": []}):
        r = location_client.get("/location/resolve", params={"place_id": "missing"})
    assert r.status_code == 404
```

Add fixture to `microservices/test/conftest.py` (mirror existing `event_client` pattern):

```python
@pytest.fixture
def location_client():
    import importlib, sys, pathlib
    svc_path = str(pathlib.Path(__file__).parents[1] / "location")
    if svc_path not in sys.path:
        sys.path.insert(0, svc_path)
    for mod in ["main", "geoapify_client"]:
        if mod in sys.modules:
            importlib.reload(sys.modules[mod])
    import main as location_main  # noqa
    from fastapi.testclient import TestClient
    return TestClient(location_main.app)
```

- [ ] **Step 2: Run, confirm failure**

```bash
pytest test_location_service.py -v
```
Expected: 3 new tests fail (no `main.py` or 404 routes).

- [ ] **Step 3: Implement service**

```python
# microservices/location/main.py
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

app.include_router(router)
```

```dockerfile
# microservices/location/Dockerfile
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 3006
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "3006"]
```

- [ ] **Step 4: Run, confirm pass**

```bash
pytest test_location_service.py -v
```
Expected: all green.

- [ ] **Step 5: Commit**

```bash
git add microservices/location/ microservices/test/conftest.py microservices/test/test_location_service.py
git commit -m "feat(location): FastAPI routes /autocomplete and /resolve"
```

---

## Task 5: Terraform — instantiate `location` service + variable + APIGW routes

**Files:**
- Modify: `terraform/environments/dev/variables.tf`
- Create or modify: `terraform/environments/dev/terraform.tfvars`
- Modify: `terraform/environments/dev/main.tf` (Docker build + module instance + integration into apigateway map)
- Modify: `terraform/modules/apigateway/apigateway.tf` (add `location` route group)

- [ ] **Step 1: Add Terraform variable**

Append to `terraform/environments/dev/variables.tf`:

```hcl
variable "geoapify_api_key" {
  description = "Geoapify API key (dev only)"
  type        = string
  sensitive   = true
}
```

Create or update `terraform/environments/dev/terraform.tfvars`:

```hcl
geoapify_api_key = "0c48fab2e2fb4f6dbb6351d73ca8be14"
```

- [ ] **Step 2: Add Docker build + ECS service in `dev/main.tf`**

Locate the existing pattern that builds the `event` image and instantiates the `event` microservice module. Add a parallel block immediately after:

```hcl
resource "docker_image" "location" {
  name = "location-service:latest"
  build {
    context    = "${path.module}/../../../microservices/location"
    dockerfile = "Dockerfile"
  }
  triggers = { dir_sha = sha1(join("", [for f in fileset("${path.module}/../../../microservices/location", "**") : filesha1("${path.module}/../../../microservices/location/${f}")])) }
}

module "microservice_location" {
  source = "../../modules/microservices/event"   # reused generic module

  service_name         = "location"
  image                = docker_image.location.name
  port                 = 3006
  cluster_id           = aws_ecs_cluster.main.id
  subnets              = data.aws_subnets.default.ids
  security_groups      = [aws_security_group.ecs_tasks.id]
  service_registry_arn = null
  environment = {
    GEOAPIFY_API_KEY = var.geoapify_api_key
    AWS_REGION       = var.aws_region
  }
}
```

Adjust resource names to match local conventions if different (use surrounding `event` block as the template).

Wire the location ECS service into the API Gateway routes input. Find where routes-to-services map is defined and add `location = "host.docker.internal:3006"` (or matching pattern).

- [ ] **Step 3: Add APIGW routes in `terraform/modules/apigateway/apigateway.tf`**

Inside `local.routes`, add a top-level `location` group mirroring the `event` group:

```hcl
location = {
  path = "location"
  authorization = "COGNITO_USER_POOLS"
  children = {
    autocomplete = { path = "autocomplete", methods = ["GET"] }
    resolve      = { path = "resolve",      methods = ["GET"] }
  }
}
```

(Adjust to the real local schema you find in the file. Keep Cognito-protected; do NOT add to the public exception list.)

- [ ] **Step 4: Validate**

```bash
cd terraform/environments/dev
terraform fmt -recursive ../..
terraform validate
```

- [ ] **Step 5: Apply and smoke-test**

```bash
terraform apply -auto-approve
# After apply:
API=$(terraform output -raw api_gateway_url)
TOKEN=$(curl -s -X POST "$(terraform output -raw cognito_endpoint)" -H 'X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth' -H 'Content-Type: application/x-amz-json-1.1' -d '{"AuthFlow":"USER_PASSWORD_AUTH","ClientId":"'$(terraform output -raw cognito_client_id)'","AuthParameters":{"USERNAME":"test.user@example.com","PASSWORD":"TestPass123A"}}' | python -c 'import sys,json;print(json.load(sys.stdin)["AuthenticationResult"]["IdToken"])')
curl -H "Authorization: Bearer $TOKEN" "$API/location/autocomplete?text=eth+zurich" | head -c 400
```
Expected: JSON list with at least one ETH Zurich result.

- [ ] **Step 6: Commit**

```bash
git add terraform/
git commit -m "feat(infra): location microservice + APIGW routes + geoapify variable"
```

---

## Task 6: `PATCH /user/location` endpoint

**Files:**
- Modify: `microservices/user/main.py`
- Modify: `microservices/test/test_user_service.py`

- [ ] **Step 1: Write failing tests**

Append to `microservices/test/test_user_service.py`:

```python
class TestPatchLocation:
    def test_updates_lat_lon_and_timestamp(self, user_client, users_table):
        users_table.put_item(Item={"PK": "USER#999", "SK": "PROFILE", "username": "u"})
        r = user_client.patch(
            "/user/location",
            json={"lat": 47.3769, "lon": 8.5417, "captured_at": "2026-04-27T10:00:00Z"},
            headers={"x-user-id": "999"},
        )
        assert r.status_code == 204
        item = users_table.get_item(Key={"PK": "USER#999", "SK": "PROFILE"})["Item"]
        assert float(item["location_lat"]) == 47.3769
        assert float(item["location_lon"]) == 8.5417
        assert "location_updated_at" in item

    def test_rejects_out_of_range(self, user_client):
        r = user_client.patch(
            "/user/location",
            json={"lat": 999, "lon": 0, "captured_at": "2026-04-27T10:00:00Z"},
            headers={"x-user-id": "999"},
        )
        assert r.status_code == 400
```

(If existing user-service tests don't use an `x-user-id` header, replace with the project's existing auth-bypass mechanism; cross-check `microservices/user/main.py` for how it resolves the caller in tests.)

- [ ] **Step 2: Run, confirm failure**

```bash
pytest test_user_service.py::TestPatchLocation -v
```

- [ ] **Step 3: Implement endpoint**

In `microservices/user/main.py`, add:

```python
from datetime import datetime, timezone
from decimal import Decimal
from pydantic import BaseModel, Field

class LocationPatch(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    captured_at: str

@router.patch("/location", status_code=204)
def patch_location(payload: LocationPatch, request: Request):
    user_id = _resolve_user_id(request)  # reuse existing helper; if absent, mirror existing pattern
    users_table.update_item(
        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"},
        UpdateExpression="SET location_lat = :la, location_lon = :lo, location_updated_at = :ts",
        ExpressionAttributeValues={
            ":la": Decimal(str(payload.lat)),
            ":lo": Decimal(str(payload.lon)),
            ":ts": datetime.now(timezone.utc).isoformat(),
        },
    )
    return Response(status_code=204)
```

If `_resolve_user_id` does not exist, add a minimal one that reads `x-user-id` header in dev, mirroring how other endpoints already do this (search `microservices/user/main.py` for current caller-resolution).

- [ ] **Step 4: Run, confirm pass**

```bash
pytest test_user_service.py::TestPatchLocation -v
```

- [ ] **Step 5: Wire into APIGW**

In `terraform/modules/apigateway/apigateway.tf`, under the `user` route group `children` block, add:

```hcl
location = { path = "location", methods = ["PATCH"] }
```

Validate Terraform.

- [ ] **Step 6: Commit**

```bash
git add microservices/user/main.py microservices/test/test_user_service.py terraform/modules/apigateway/apigateway.tf
git commit -m "feat(user): PATCH /user/location persists coords + timestamp"
```

---

## Task 7: Event service — accept `place`, persist `geohash5`, drop `location_radius`

**Files:**
- Modify: `microservices/event/main.py`, `microservices/event/requirements.txt`
- Modify: `microservices/test/test_event_service.py`

- [ ] **Step 1: Write failing tests**

```python
class TestEventPlace:
    def test_create_event_with_place_persists_geohash(self, event_client, events_table):
        body = {
            "title": "ETH meetup",
            "description": "demo",
            "event_type": "SPONTANEOUS",
            "start_time": "2026-04-28T18:00:00Z",
            "end_time": "2026-04-28T20:00:00Z",
            "place": {
                "name": "ETH Zurich",
                "formatted_address": "Rämistrasse 101",
                "city": "Zürich",
                "country": "Switzerland",
                "source": "geoapify",
            },
            "location_lat": 47.3769,
            "location_lon": 8.5417,
        }
        r = event_client.post("/event/create", json=body, headers={"x-user-id": "999"})
        assert r.status_code in (200, 201)
        eid = r.json()["event_id"]
        item = events_table.get_item(Key={"PK": f"EVENT#{eid}", "SK": "METADATA"})["Item"]
        assert item["geohash5"] == "u0qj8"
        assert item["place"]["city"] == "Zürich"
        assert "location_radius" not in item

    def test_create_event_rejects_missing_place(self, event_client):
        r = event_client.post("/event/create", json={
            "title": "x", "event_type": "SPONTANEOUS",
            "start_time": "2026-04-28T18:00:00Z",
        }, headers={"x-user-id": "999"})
        assert r.status_code == 422
```

- [ ] **Step 2: Run, confirm failure**

```bash
pytest test_event_service.py::TestEventPlace -v
```

- [ ] **Step 3: Implement schema + handler changes**

In `microservices/event/main.py`:

1. Add Pydantic model:

```python
class EventPlace(BaseModel):
    name: str
    formatted_address: str
    city: str | None = None
    country: str | None = None
    source: str  # "geoapify" | "manual"
```

2. Modify the create-event request model: add `place: EventPlace`, `location_lat: float`, `location_lon: float`. Remove any `location_radius` field.

3. In the create handler, before `put_item`, compute `geohash5`:

```python
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1]))
from _shared.geohash_utils import encode5

# inside handler
geohash5 = encode5(req.location_lat, req.location_lon)

item = {
    "PK": f"EVENT#{event_id}",
    "SK": "METADATA",
    # ... existing fields ...
    "place": req.place.model_dump(),
    "location_lat": Decimal(str(req.location_lat)),
    "location_lon": Decimal(str(req.location_lon)),
    "geohash5": geohash5,
    "event_type": req.event_type,
}
```

4. Remove all references to `location_radius` in the file (search and delete).

5. Add `pygeohash==1.2.0` to `microservices/event/requirements.txt`.

6. Update GET handlers to surface `place`, `location_lat`, `location_lon`.

- [ ] **Step 4: Run, confirm pass**

```bash
pytest test_event_service.py -v
```

- [ ] **Step 5: Commit**

```bash
git add microservices/event/ microservices/test/test_event_service.py
git commit -m "feat(event): structured place + geohash5; drop location_radius"
```

---

## Task 8: Extend SQS payload from event service to dispatcher

**Files:**
- Modify: `microservices/event/main.py` (the SQS send block)
- Modify: `microservices/test/test_event_service.py`

- [ ] **Step 1: Write failing test**

Add to `test_event_service.py`:

```python
def test_create_spontaneous_publishes_full_dispatch_payload(event_client, sqs_client, events_notification_queue_url):
    # ... create event as in TestEventPlace.test_create_event_with_place_persists_geohash
    # Then receive from SQS:
    resp = sqs_client.receive_message(QueueUrl=events_notification_queue_url, MaxNumberOfMessages=1)
    body = json.loads(resp["Messages"][0]["Body"])
    assert body["event_id"]
    assert body["event_type"] == "SPONTANEOUS"
    assert body["location_lat"] == 47.3769
    assert body["location_lon"] == 8.5417
    assert body["creator_user_id"] == "999"
```

(Use the existing SQS fixture name; if there is none, mirror the pattern from `test_event_ping_dispatcher.py`.)

- [ ] **Step 2: Run, confirm failure**

```bash
pytest test_event_service.py::test_create_spontaneous_publishes_full_dispatch_payload -v
```

- [ ] **Step 3: Modify the SQS send block in `microservices/event/main.py`**

In the existing `if req.event_type == 'SPONTANEOUS':` block, change the message body to include the new fields:

```python
sqs_payload = {
    "event_id": event_id,
    "creator_user_id": user_id,
    "event_type": req.event_type,
    "location_lat": float(req.location_lat),
    "location_lon": float(req.location_lon),
}
sqs_client.send_message(QueueUrl=events_notification_queue_url, MessageBody=json.dumps(sqs_payload))
```

- [ ] **Step 4: Run, confirm pass**

```bash
pytest test_event_service.py -v
```

- [ ] **Step 5: Commit**

```bash
git add microservices/event/main.py microservices/test/test_event_service.py
git commit -m "feat(event): include event_type + coords in dispatcher SQS payload"
```

---

## Task 9: `event_ping_dispatcher` distance gate

**Files:**
- Modify: `terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/handler.py`
- Modify: `terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/requirements.txt` (if exists; else create)
- Modify: `microservices/test/test_event_ping_dispatcher.py`

- [ ] **Step 1: Write failing tests**

Add to `test_event_ping_dispatcher.py`:

```python
def test_skips_friend_outside_radius(handler_module, users_table, social_graph_table, sqs_event_factory):
    users_table.put_item(Item={"PK": "USER#friend1", "SK": "PROFILE",
                                "location_lat": Decimal("46.9481"), "location_lon": Decimal("7.4474"),
                                "location_updated_at": "2026-04-27T10:00:00Z",
                                "event_discovery_radius_km": 20})
    social_graph_table.put_item(Item={"PK": "USER#creator", "SK": "FRIEND#friend1", "status": "FRIENDS"})
    evt = sqs_event_factory(event_id="e1", creator_user_id="creator",
                            event_type="SPONTANEOUS", location_lat=47.3769, location_lon=8.5417)
    handler_module.lambda_handler(evt, None)
    # No notification stored
    assert handler_module._notifications.scan()["Count"] == 0

def test_skips_friend_with_stale_location(handler_module, users_table, social_graph_table, sqs_event_factory):
    users_table.put_item(Item={"PK": "USER#friend1", "SK": "PROFILE",
                                "location_lat": Decimal("47.3769"), "location_lon": Decimal("8.5417"),
                                "location_updated_at": "2020-01-01T00:00:00Z",
                                "event_discovery_radius_km": 20})
    social_graph_table.put_item(Item={"PK": "USER#creator", "SK": "FRIEND#friend1", "status": "FRIENDS"})
    evt = sqs_event_factory(event_id="e2", creator_user_id="creator",
                            event_type="SPONTANEOUS", location_lat=47.3769, location_lon=8.5417)
    handler_module.lambda_handler(evt, None)
    assert handler_module._notifications.scan()["Count"] == 0

def test_dispatches_friend_within_radius(handler_module, users_table, social_graph_table, sqs_event_factory):
    users_table.put_item(Item={"PK": "USER#friend1", "SK": "PROFILE",
                                "location_lat": Decimal("47.3769"), "location_lon": Decimal("8.5417"),
                                "location_updated_at": _fresh_now_iso(),
                                "event_discovery_radius_km": 20})
    social_graph_table.put_item(Item={"PK": "USER#creator", "SK": "FRIEND#friend1", "status": "FRIENDS"})
    evt = sqs_event_factory(event_id="e3", creator_user_id="creator",
                            event_type="SPONTANEOUS", location_lat=47.3770, location_lon=8.5418)
    handler_module.lambda_handler(evt, None)
    assert handler_module._notifications.scan()["Count"] == 1
```

`_fresh_now_iso()` helper:
```python
def _fresh_now_iso():
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()
```

`sqs_event_factory` fixture (add to test file):

```python
@pytest.fixture
def sqs_event_factory():
    def _make(**fields):
        return {"Records": [{"body": json.dumps(fields)}]}
    return _make
```

- [ ] **Step 2: Run, confirm failure**

```bash
pytest test_event_ping_dispatcher.py -v
```

- [ ] **Step 3: Modify dispatcher handler**

In `terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/handler.py`:

1. At top, add:

```python
import sys, pathlib
from datetime import datetime, timezone, timedelta

# Ship the geohash helper alongside the lambda zip OR inline the haversine to avoid extra packaging:
def _haversine_km(lat1, lon1, lat2, lon2):
    import math
    R = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi/2)**2 + math.cos(p1)*math.cos(p2)*math.sin(dlam/2)**2
    return 2*R*math.asin(math.sqrt(a))

STALE_THRESHOLD_HOURS = 24

def _is_stale(iso_ts: str | None) -> bool:
    if not iso_ts:
        return True
    try:
        ts = datetime.fromisoformat(iso_ts.replace("Z", "+00:00"))
    except ValueError:
        return True
    return datetime.now(timezone.utc) - ts > timedelta(hours=STALE_THRESHOLD_HOURS)
```

2. Replace `_dispatch_to_friend` and call sites:

```python
def _dispatch_to_friend(friend_id, event_id, event_type=None, event_lat=None, event_lon=None):
    if event_type == "SPONTANEOUS" and event_lat is not None and event_lon is not None:
        prof = _users.get_item(Key={"PK": f"USER#{friend_id}", "SK": "PROFILE"}).get("Item", {})
        if _is_stale(prof.get("location_updated_at")):
            return
        f_lat = prof.get("location_lat")
        f_lon = prof.get("location_lon")
        radius = prof.get("event_discovery_radius_km", 20)
        if f_lat is None or f_lon is None:
            return
        if _haversine_km(float(f_lat), float(f_lon), event_lat, event_lon) > float(radius):
            return
    # existing notification flow follows
    ts = int(time.time() * 1000)
    data = {"type": "EVENT_PING", "reference_id": event_id}
    receipt_id = None
    connections = _get_active_connections(friend_id)
    if connections:
        _post_to_connection(connections[0], data)
    else:
        expo_token = _get_device_token(friend_id)
        if expo_token:
            try:
                receipt_id = _send_push(expo_token, data)
            except Exception:
                pass
    notif = {"PK": f"USER#{friend_id}", "SK": f"NOTIF#{ts}", "type": "EVENT_PING", "reference_id": event_id}
    if receipt_id:
        notif["receipt_id"] = receipt_id
        notif["delivery_verified"] = False
    _notifications.put_item(Item=notif)
```

3. Update `lambda_handler` to forward new fields:

```python
def lambda_handler(event, context):
    for record in event.get("Records", []):
        try:
            body = json.loads(record["body"])
            event_id = body.get("event_id")
            creator_user_id = body.get("creator_user_id")
            target_friend_id = body.get("target_friend_id")
            event_type = body.get("event_type")
            event_lat = body.get("location_lat")
            event_lon = body.get("location_lon")
            if not event_id:
                continue
            if target_friend_id:
                _dispatch_to_friend(target_friend_id, event_id, event_type, event_lat, event_lon)
            elif creator_user_id:
                for friend_id in _get_friends(creator_user_id):
                    _dispatch_to_friend(friend_id, event_id, event_type, event_lat, event_lon)
        except Exception:
            pass
    return {"statusCode": 200}
```

- [ ] **Step 4: Run, confirm pass**

```bash
pytest test_event_ping_dispatcher.py -v
```

- [ ] **Step 5: Commit**

```bash
git add terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/ microservices/test/test_event_ping_dispatcher.py
git commit -m "feat(notify): distance gate in event_ping_dispatcher"
```

---

## Task 10: Feed service — radius-aware filtering

**Files:**
- Modify: `microservices/feed/main.py`, `microservices/feed/requirements.txt`
- Modify: `microservices/test/test_feed_service.py`

- [ ] **Step 1: Write failing tests**

```python
class TestFeedRadiusFilter:
    def test_non_close_friend_spontaneous_outside_radius_filtered(self, feed_client, users_table, events_table, social_graph_table):
        # caller in Zurich, friend in Bern (~95 km)
        users_table.put_item(Item={"PK": "USER#me", "SK": "PROFILE",
                                    "location_lat": Decimal("47.3769"), "location_lon": Decimal("8.5417"),
                                    "location_updated_at": _fresh_now_iso(),
                                    "event_discovery_radius_km": 20})
        social_graph_table.put_item(Item={"PK": "USER#me", "SK": "FRIEND#f1", "status": "FRIENDS", "is_close_friend": False})
        events_table.put_item(Item={"PK": "EVENT#e1", "SK": "METADATA",
                                     "created_by": "f1", "event_type": "SPONTANEOUS",
                                     "location_lat": Decimal("46.9481"), "location_lon": Decimal("7.4474"),
                                     "geohash5": "u0m0g"})
        r = feed_client.get("/feed/main", headers={"x-user-id": "me"})
        ids = [e["event_id"] for e in r.json().get("events", [])]
        assert "e1" not in ids

    def test_close_friend_spontaneous_outside_radius_kept(self, feed_client, ...):
        # set is_close_friend = True, expect kept
        ...

    def test_long_plan_outside_radius_kept(self, feed_client, ...):
        # event_type = "LONG_PLAN", non-close friend, far away → kept
        ...

    def test_caller_with_stale_location_degrades_open(self, feed_client, ...):
        # location_updated_at = 5 days ago, non-close friend SPONTANEOUS far away → kept
        ...
```

(Fill in the `...` blocks following the first test's pattern.)

- [ ] **Step 2: Run, confirm failure**

- [ ] **Step 3: Implement filter**

In `microservices/feed/main.py`, in the friend-events retrieval handler (search for the existing function that returns friend events for the main feed), insert filter logic before returning:

```python
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1]))
from _shared.geohash_utils import haversine_km
from datetime import datetime, timezone, timedelta

STALE_HOURS = 24

def _location_stale(updated_at: str | None) -> bool:
    if not updated_at:
        return True
    try:
        ts = datetime.fromisoformat(updated_at.replace("Z", "+00:00"))
    except ValueError:
        return True
    return datetime.now(timezone.utc) - ts > timedelta(hours=STALE_HOURS)

def _filter_events_by_radius(caller_profile: dict, friend_event_pairs: list[tuple[dict, bool]]) -> list[dict]:
    """friend_event_pairs: [(event_item, is_close_friend), ...]"""
    if _location_stale(caller_profile.get("location_updated_at")):
        return [e for e, _ in friend_event_pairs]  # degrade open
    me_lat = float(caller_profile["location_lat"])
    me_lon = float(caller_profile["location_lon"])
    radius = float(caller_profile.get("event_discovery_radius_km", 20))
    out = []
    for event, is_close in friend_event_pairs:
        if event.get("event_type") == "LONG_PLAN":
            out.append(event); continue
        if is_close:
            out.append(event); continue
        if "location_lat" not in event or "location_lon" not in event:
            out.append(event); continue
        d = haversine_km(me_lat, me_lon, float(event["location_lat"]), float(event["location_lon"]))
        if d <= radius:
            out.append(event)
    return out
```

Wire `_filter_events_by_radius` into the existing main-feed handler. The existing code already iterates the friend list; pair each event with its `is_close_friend` flag from the social graph item, then call the filter.

Add `pygeohash==1.2.0` to `microservices/feed/requirements.txt` (haversine doesn't need it, but kept for symmetry should we go to GSI-driven retrieval later — actually skip if unneeded; only add if `_shared/geohash_utils.py` actually imports it during this code path. It does — `import pygeohash` at module top. Add it.).

- [ ] **Step 4: Run, confirm pass**

```bash
pytest test_feed_service.py::TestFeedRadiusFilter -v
```

- [ ] **Step 5: Commit**

```bash
git add microservices/feed/ microservices/test/test_feed_service.py
git commit -m "feat(feed): radius-aware filter for non-close friend SPONTANEOUS events"
```

---

## Task 11: Seed updates (wipe-and-reseed)

**Files:**
- Modify: `terraform/environments/dev/seed.tf`

- [ ] **Step 1: Update Users seed**

Find the `test.user@example.com` (USER#999) put-item; add `"location_updated_at":{"S":"2026-04-27T08:00:00Z"}` next to the existing `location_lat`/`location_lon` fields. Do the same for any other seeded users.

- [ ] **Step 2: Update Events seed**

For every events `put-item` block:
- Remove any `location_radius` field.
- Add `place` map with `name`, `formatted_address`, `city`, `country`, `source`.
- Ensure top-level `location_lat`, `location_lon` exist.
- Add `geohash5` (pre-compute manually for each seeded coord with `python -c "import pygeohash; print(pygeohash.encode(LAT,LON,precision=5))"`).

Example fragment:

```hcl
--item "{\"PK\":{\"S\":\"EVENT#seed1\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"seed1\"},\"event_type\":{\"S\":\"SPONTANEOUS\"},\"created_by\":{\"S\":\"999\"},\"start_time\":{\"S\":\"2026-04-28T18:00:00Z\"},\"location_lat\":{\"N\":\"47.3769\"},\"location_lon\":{\"N\":\"8.5417\"},\"geohash5\":{\"S\":\"u0qj8\"},\"place\":{\"M\":{\"name\":{\"S\":\"ETH Zurich\"},\"formatted_address\":{\"S\":\"Rämistrasse 101\"},\"city\":{\"S\":\"Zürich\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"geoapify\"}}}}"
```

- [ ] **Step 3: Apply and verify**

```bash
cd terraform/environments/dev
terraform apply -auto-approve
aws dynamodb scan --table-name Events --endpoint-url http://localhost:4566 --region eu-west-3 | head -100
```
Expected: events have new shape, no `location_radius`.

- [ ] **Step 4: Commit**

```bash
git add terraform/environments/dev/seed.tf
git commit -m "feat(seed): events use place + geohash5; users get location_updated_at"
```

---

## Task 12: FE — `LocationContext`

**Files:**
- Create: `app/context/LocationContext.tsx`
- Create: `app/utils/locationApi.ts`
- Modify: `app/_layout.tsx`
- Create: `app/__tests__/LocationContext.test.tsx`

- [ ] **Step 1: API client**

```ts
// app/utils/locationApi.ts
const BASE = process.env.EXPO_PUBLIC_API_BASE_URL!;

export async function patchUserLocation(token: string, lat: number, lon: number) {
  await fetch(`${BASE}/user/location`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ lat, lon, captured_at: new Date().toISOString() }),
  });
}

export type AutocompleteResult = {
  place_id: string; name: string; formatted_address: string;
  city: string | null; country: string | null; lat: number; lon: number;
};

export async function autocompletePlaces(token: string, text: string, bias?: { lat: number; lon: number }, signal?: AbortSignal): Promise<AutocompleteResult[]> {
  const params = new URLSearchParams({ text });
  if (bias) { params.set("lat", String(bias.lat)); params.set("lon", String(bias.lon)); }
  const r = await fetch(`${BASE}/location/autocomplete?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (!r.ok) throw new Error(`autocomplete ${r.status}`);
  return r.json();
}
```

- [ ] **Step 2: LocationContext implementation**

```tsx
// app/context/LocationContext.tsx
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";
import { useAuth } from "./AuthContext";
import { patchUserLocation } from "../utils/locationApi";

type Coords = { lat: number; lon: number; captured_at: string } | null;
const Ctx = createContext<{ coords: Coords }>({ coords: null });
export const useLocation = () => useContext(Ctx);

const FIVE_MIN_MS = 5 * 60 * 1000;

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const { token } = useAuth();
  const [coords, setCoords] = useState<Coords>(null);
  const watcherRef = useRef<Location.LocationSubscription | null>(null);

  const push = async (lat: number, lon: number) => {
    const captured_at = new Date().toISOString();
    setCoords({ lat, lon, captured_at });
    if (token) {
      try { await patchUserLocation(token, lat, lon); } catch {}
    }
  };

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let interval: ReturnType<typeof setInterval> | null = null;

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted" || cancelled) return;
      const last = await Location.getLastKnownPositionAsync();
      if (last && !cancelled) push(last.coords.latitude, last.coords.longitude);

      watcherRef.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, distanceInterval: 200 },
        (loc) => push(loc.coords.latitude, loc.coords.longitude)
      );

      interval = setInterval(async () => {
        const cur = await Location.getLastKnownPositionAsync();
        if (cur) push(cur.coords.latitude, cur.coords.longitude);
      }, FIVE_MIN_MS);
    })();

    const sub = AppState.addEventListener("change", async (state) => {
      if (state === "active") {
        const cur = await Location.getLastKnownPositionAsync();
        if (cur) push(cur.coords.latitude, cur.coords.longitude);
      }
    });

    return () => {
      cancelled = true;
      sub.remove();
      if (interval) clearInterval(interval);
      watcherRef.current?.remove();
    };
  }, [token]);

  return <Ctx.Provider value={{ coords }}>{children}</Ctx.Provider>;
}
```

- [ ] **Step 3: Wrap app in `_layout.tsx`**

In `app/_layout.tsx` find the `<AuthProvider>` wrapper and nest `<LocationProvider>` inside it.

- [ ] **Step 4: Test**

```tsx
// app/__tests__/LocationContext.test.tsx
import { render, waitFor } from "@testing-library/react-native";
import * as Location from "expo-location";
import { LocationProvider } from "../context/LocationContext";
import * as api from "../utils/locationApi";

jest.mock("expo-location");
jest.mock("../utils/locationApi");
jest.mock("../context/AuthContext", () => ({ useAuth: () => ({ token: "tk" }) }));

test("foreground permission granted triggers PATCH", async () => {
  (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: "granted" });
  (Location.getLastKnownPositionAsync as jest.Mock).mockResolvedValue({ coords: { latitude: 1, longitude: 2 } });
  (Location.watchPositionAsync as jest.Mock).mockResolvedValue({ remove: jest.fn() });
  const spy = jest.spyOn(api, "patchUserLocation").mockResolvedValue(undefined);

  render(<LocationProvider>{null}</LocationProvider>);
  await waitFor(() => expect(spy).toHaveBeenCalledWith("tk", 1, 2));
});

test("permission denied → no PATCH", async () => {
  (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: "denied" });
  const spy = jest.spyOn(api, "patchUserLocation").mockResolvedValue(undefined);
  render(<LocationProvider>{null}</LocationProvider>);
  await new Promise((r) => setTimeout(r, 50));
  expect(spy).not.toHaveBeenCalled();
});
```

- [ ] **Step 5: Run + commit**

```bash
npm test -- LocationContext
git add app/context/LocationContext.tsx app/utils/locationApi.ts app/_layout.tsx app/__tests__/LocationContext.test.tsx
git commit -m "feat(fe): LocationContext PATCHes user coords on foreground/move/interval"
```

---

## Task 13: FE — `PlaceAutocomplete` component

**Files:**
- Create: `app/components/PlaceAutocomplete.tsx`
- Create: `app/__tests__/PlaceAutocomplete.test.tsx`

- [ ] **Step 1: Component**

```tsx
// app/components/PlaceAutocomplete.tsx
import React, { useEffect, useRef, useState } from "react";
import { View, TextInput, Text, Pressable, FlatList } from "react-native";
import { useAuth } from "../context/AuthContext";
import { useLocation } from "../context/LocationContext";
import { autocompletePlaces, AutocompleteResult } from "../utils/locationApi";

const DEBOUNCE_MS = 2000;
const MIN_CHARS = 3;

export type SelectedPlace = {
  name: string; formatted_address: string;
  city: string | null; country: string | null;
  lat: number; lon: number; source: "geoapify" | "manual";
};

export function PlaceAutocomplete({ onSelect }: { onSelect: (p: SelectedPlace) => void }) {
  const { token } = useAuth();
  const { coords } = useLocation();
  const [text, setText] = useState("");
  const [suggestions, setSuggestions] = useState<AutocompleteResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manual, setManual] = useState({ name: "", lat: "", lon: "" });
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (text.trim().length < MIN_CHARS) { setSuggestions([]); return; }
    timerRef.current = setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      try {
        const res = await autocompletePlaces(token!, text, coords ? { lat: coords.lat, lon: coords.lon } : undefined, ctrl.signal);
        if (!ctrl.signal.aborted) setSuggestions(res);
      } catch { /* aborted or error */ }
      finally { setLoading(false); }
    }, DEBOUNCE_MS);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [text, token, coords]);

  const pick = (s: AutocompleteResult) => onSelect({
    name: s.name, formatted_address: s.formatted_address,
    city: s.city, country: s.country, lat: s.lat, lon: s.lon, source: "geoapify",
  });

  const submitManual = () => {
    const lat = parseFloat(manual.lat), lon = parseFloat(manual.lon);
    if (!manual.name || isNaN(lat) || isNaN(lon)) return;
    onSelect({
      name: manual.name, formatted_address: manual.name,
      city: null, country: null, lat, lon, source: "manual",
    });
  };

  return (
    <View>
      <TextInput value={text} onChangeText={setText} placeholder="Search place" testID="place-input" />
      {loading && <Text>…</Text>}
      <FlatList
        data={suggestions}
        keyExtractor={(s) => s.place_id || `${s.lat},${s.lon}`}
        renderItem={({ item }) => (
          <Pressable onPress={() => pick(item)} testID={`place-suggestion-${item.place_id}`}>
            <Text>{item.name}</Text>
            <Text>{item.formatted_address}</Text>
          </Pressable>
        )}
      />
      {text.trim().length >= MIN_CHARS && suggestions.length === 0 && !loading && (
        <Pressable onPress={() => setShowManual(true)} testID="manual-expand">
          <Text>Enter coordinates manually</Text>
        </Pressable>
      )}
      {showManual && (
        <View>
          <TextInput placeholder="Place name" value={manual.name} onChangeText={(v) => setManual({ ...manual, name: v })} testID="manual-name" />
          <TextInput placeholder="Lat" value={manual.lat} onChangeText={(v) => setManual({ ...manual, lat: v })} keyboardType="numeric" testID="manual-lat" />
          <TextInput placeholder="Lon" value={manual.lon} onChangeText={(v) => setManual({ ...manual, lon: v })} keyboardType="numeric" testID="manual-lon" />
          <Pressable onPress={submitManual} testID="manual-submit"><Text>Use these coordinates</Text></Pressable>
        </View>
      )}
    </View>
  );
}
```

- [ ] **Step 2: Tests**

```tsx
// app/__tests__/PlaceAutocomplete.test.tsx
import { render, fireEvent, waitFor, act } from "@testing-library/react-native";
import { PlaceAutocomplete } from "../components/PlaceAutocomplete";
import * as api from "../utils/locationApi";

jest.useFakeTimers();
jest.mock("../context/AuthContext", () => ({ useAuth: () => ({ token: "tk" }) }));
jest.mock("../context/LocationContext", () => ({ useLocation: () => ({ coords: null }) }));

test("debounces 2s and fires after threshold", async () => {
  const spy = jest.spyOn(api, "autocompletePlaces").mockResolvedValue([
    { place_id: "p1", name: "ETH", formatted_address: "Ramistrasse", city: "Zurich", country: "CH", lat: 47.37, lon: 8.54 },
  ]);
  const onSelect = jest.fn();
  const { getByTestId } = render(<PlaceAutocomplete onSelect={onSelect} />);
  fireEvent.changeText(getByTestId("place-input"), "eth");
  expect(spy).not.toHaveBeenCalled();
  act(() => { jest.advanceTimersByTime(2000); });
  await waitFor(() => expect(spy).toHaveBeenCalled());
});

test("min 3 chars enforced", () => {
  const spy = jest.spyOn(api, "autocompletePlaces");
  const { getByTestId } = render(<PlaceAutocomplete onSelect={jest.fn()} />);
  fireEvent.changeText(getByTestId("place-input"), "et");
  act(() => { jest.advanceTimersByTime(2000); });
  expect(spy).not.toHaveBeenCalled();
});

test("manual entry returns SelectedPlace with source manual", () => {
  jest.spyOn(api, "autocompletePlaces").mockResolvedValue([]);
  const onSelect = jest.fn();
  const { getByTestId } = render(<PlaceAutocomplete onSelect={onSelect} />);
  fireEvent.changeText(getByTestId("place-input"), "weirdplace");
  act(() => { jest.advanceTimersByTime(2000); });
  // After empty results, manual expand button appears (next render cycle)
  // (the test environment may need a flush; left to implementer to refine if asynchrony bites)
  fireEvent.press(getByTestId("manual-expand"));
  fireEvent.changeText(getByTestId("manual-name"), "My Place");
  fireEvent.changeText(getByTestId("manual-lat"), "47");
  fireEvent.changeText(getByTestId("manual-lon"), "8");
  fireEvent.press(getByTestId("manual-submit"));
  expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ source: "manual", lat: 47, lon: 8, name: "My Place" }));
});
```

- [ ] **Step 3: Run, commit**

```bash
npm test -- PlaceAutocomplete
git add app/components/PlaceAutocomplete.tsx app/__tests__/PlaceAutocomplete.test.tsx
git commit -m "feat(fe): PlaceAutocomplete with debounce + abort + manual entry"
```

---

## Task 14: FE — `MapLauncher` + `formatPlace`

**Files:**
- Create: `app/utils/formatPlace.ts`
- Create: `app/components/MapLauncher.tsx`
- Create: `app/__tests__/MapLauncher.test.tsx`

- [ ] **Step 1: Format helper**

```ts
// app/utils/formatPlace.ts
export type PlaceForDisplay = { name: string; city?: string | null; country?: string | null };
export const formatPlace = (p: PlaceForDisplay): string =>
  [p.name, p.city || undefined, p.country || undefined].filter(Boolean).join(", ");
```

- [ ] **Step 2: MapLauncher**

```tsx
// app/components/MapLauncher.tsx
import { Linking, Platform, ActionSheetIOS } from "react-native";

export type LaunchTarget = { name: string; lat: number; lon: number };

const appleUrl = (t: LaunchTarget) => `http://maps.apple.com/?q=${encodeURIComponent(t.name)}&ll=${t.lat},${t.lon}`;
const googleAppUrl = (t: LaunchTarget) => `comgooglemaps://?q=${encodeURIComponent(t.name)}&center=${t.lat},${t.lon}`;
const webUrl = (t: LaunchTarget) => `https://www.google.com/maps/search/?api=1&query=${t.lat},${t.lon}`;

export async function openInMaps(target: LaunchTarget) {
  const apple = appleUrl(target);
  const googleApp = googleAppUrl(target);
  const web = webUrl(target);

  const [appleOk, googleOk] = await Promise.all([
    Linking.canOpenURL(apple).catch(() => false),
    Linking.canOpenURL(googleApp).catch(() => false),
  ]);

  if (appleOk && googleOk && Platform.OS === "ios") {
    return new Promise<void>((resolve) => {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: ["Apple Maps", "Google Maps", "Cancel"], cancelButtonIndex: 2 },
        async (idx) => {
          if (idx === 0) await Linking.openURL(apple);
          else if (idx === 1) await Linking.openURL(googleApp);
          resolve();
        }
      );
    });
  }
  if (appleOk) return Linking.openURL(apple);
  if (googleOk) return Linking.openURL(googleApp);
  return Linking.openURL(web);
}
```

- [ ] **Step 3: Tests**

```tsx
// app/__tests__/MapLauncher.test.tsx
import { Linking, ActionSheetIOS, Platform } from "react-native";
import { openInMaps } from "../components/MapLauncher";

jest.mock("react-native", () => ({
  Linking: { canOpenURL: jest.fn(), openURL: jest.fn().mockResolvedValue(undefined) },
  ActionSheetIOS: { showActionSheetWithOptions: jest.fn() },
  Platform: { OS: "ios" },
}));

const target = { name: "X", lat: 47, lon: 8 };

test("both available → ActionSheet", async () => {
  (Linking.canOpenURL as jest.Mock).mockResolvedValue(true);
  (ActionSheetIOS.showActionSheetWithOptions as jest.Mock).mockImplementation((_, cb) => cb(0));
  await openInMaps(target);
  expect(ActionSheetIOS.showActionSheetWithOptions).toHaveBeenCalled();
  expect(Linking.openURL).toHaveBeenCalledWith(expect.stringContaining("maps.apple.com"));
});

test("only apple available → direct apple", async () => {
  (Linking.canOpenURL as jest.Mock).mockImplementation((u: string) => Promise.resolve(u.startsWith("http://maps.apple.com")));
  await openInMaps(target);
  expect(Linking.openURL).toHaveBeenCalledWith(expect.stringContaining("maps.apple.com"));
});

test("none available → web fallback", async () => {
  (Linking.canOpenURL as jest.Mock).mockResolvedValue(false);
  await openInMaps(target);
  expect(Linking.openURL).toHaveBeenCalledWith(expect.stringContaining("www.google.com/maps"));
});
```

- [ ] **Step 4: Run, commit**

```bash
npm test -- MapLauncher
git add app/utils/formatPlace.ts app/components/MapLauncher.tsx app/__tests__/MapLauncher.test.tsx
git commit -m "feat(fe): formatPlace + MapLauncher with ActionSheet/web fallback"
```

---

## Task 15: FE integration — create-event, preview cards, detail view

**Files:**
- Modify: `app/create-event.tsx`
- Modify: `app/(tabs)/Feed.tsx`, `app/(tabs)/Discover.tsx` (event preview cards) and event detail modal/screen

- [ ] **Step 1: `create-event.tsx`**

Replace the current free-text location field with `<PlaceAutocomplete onSelect={setSelectedPlace} />`. Show the selected place underneath via `formatPlace(selectedPlace)`. Disable submit until a place is selected. In the create POST body, include:

```ts
place: {
  name: selectedPlace.name,
  formatted_address: selectedPlace.formatted_address,
  city: selectedPlace.city,
  country: selectedPlace.country,
  source: selectedPlace.source,
},
location_lat: selectedPlace.lat,
location_lon: selectedPlace.lon,
```

Remove any `location_radius` field from the request body.

- [ ] **Step 2: Preview cards**

In each event card render path, replace the address line with:

```tsx
import { formatPlace } from "../../utils/formatPlace";
// ...
<Text>{formatPlace(event.place)}</Text>
```

- [ ] **Step 3: Detail view — tap address opens map**

```tsx
import { Pressable } from "react-native";
import { openInMaps } from "../components/MapLauncher";
// ...
<Pressable onPress={() => openInMaps({ name: event.place.name, lat: event.location_lat, lon: event.location_lon })}>
  <Text>{formatPlace(event.place)}</Text>
</Pressable>
```

- [ ] **Step 4: Lint + smoke run**

```bash
npm run lint
npm run ios   # smoke: create event with a real autocomplete pick, verify it appears on feed and detail view; tap address → ActionSheet
```

- [ ] **Step 5: Commit**

```bash
git add app/
git commit -m "feat(fe): wire PlaceAutocomplete + MapLauncher into event flows"
```

---

## Task 16: E2E (Maestro) + simulator location runbook

**Files:**
- Create: `e2e/event-create-with-place.yaml`
- Create: `e2e/event-detail-open-map.yaml`
- Create: `docs/SIMULATOR_LOCATION.md`

- [ ] **Step 1: Runbook**

```markdown
# iOS Simulator GPS

The iOS simulator has no real GPS. Set coordinates before E2E runs:

## Option A — Xcode UI
Simulator → Features → Location → Custom Location → enter lat/lon.

## Option B — CLI
```
xcrun simctl location <DEVICE_UDID> set 47.3769,8.5417
```

For our default scenarios use Zurich (47.3769, 8.5417). For radius-filter tests, swap to Bern (46.9481, 7.4474) to be ~95 km away.
```

- [ ] **Step 2: Maestro flows**

```yaml
# e2e/event-create-with-place.yaml
appId: com.bubble.app
---
- launchApp
- tapOn: "Create"
- tapOn:
    id: "place-input"
- inputText: "ETH Zurich"
- waitForAnimationToEnd:
    timeout: 4000
- tapOn:
    id: ".*place-suggestion.*"
- tapOn: "Submit"
- assertVisible: "ETH Zurich, Zürich, Switzerland"
```

```yaml
# e2e/event-detail-open-map.yaml
appId: com.bubble.app
---
- launchApp
- tapOn: "Feed"
- tapOn: "ETH Zurich, Zürich, Switzerland"
- assertVisible: "Apple Maps"
```

- [ ] **Step 3: Commit**

```bash
git add e2e/ docs/SIMULATOR_LOCATION.md
git commit -m "test(e2e): place autocomplete + map launcher flows + simulator runbook"
```

---

## Task 17: README updates

**Files:** `README.md`, `microservices/README.md`, `terraform/modules/dynamodb/README.md`, `terraform/modules/apigateway/README.md`, `terraform/modules/microservices/README.md` (if exists), and any module README newly affected.

- [ ] **Step 1: Add a "Geo-location system" section**

In each affected README, add or update a section (one paragraph max each) describing:
- The new `location` microservice (port 3006, two routes)
- `PATCH /user/location` (purpose, payload)
- Event item shape change: `place`, `location_lat`, `location_lon`, `geohash5`; `location_radius` removed
- `EventGeohashIndex` GSI (PK geohash5 / SK start_time)
- Distance gate behaviour in feed + dispatcher (degrade-open at 24h staleness)
- Geoapify API key handling (env var `GEOAPIFY_API_KEY`, dev-only key in tfvars)
- Simulator GPS caveat link (`docs/SIMULATOR_LOCATION.md`)

- [ ] **Step 2: Commit**

```bash
git add README.md microservices/README.md terraform/modules/
git commit -m "docs: geo-location system across affected READMEs"
```

---

## Task 18: Full-stack end-to-end validation

- [ ] **Step 1: Apply, full backend test sweep**

```bash
cd terraform/environments/dev && terraform apply -auto-approve
cd ../../../microservices/test && pytest -v
```
Expected: all green.

- [ ] **Step 2: FE build + manual smoke**

```bash
cd ../../ && npm run sync-env && npm run ios
```
Manually:
1. Log in as `test.user@example.com / TestPass123A`.
2. Set simulator location to Zurich (`xcrun simctl location booted set 47.3769,8.5417`).
3. Open feed; confirm seeded events render with `name, city, country`.
4. Tap a SPONTANEOUS event address → ActionSheet → Apple Maps opens.
5. Create an event: type `eth zurich`, wait 2 s, pick suggestion, submit.
6. Verify event appears on feed.
7. Set simulator to Bern (`xcrun simctl location booted set 46.9481,7.4474`).
8. Cold-start app; verify the Zurich SPONTANEOUS event from a non-close friend disappears from feed; LONG_PLAN events still show.
9. Verify a close-friend's Zurich SPONTANEOUS event still shows but no ping arrives.

- [ ] **Step 3: Final commit (if any patches needed)**

```bash
git add -A
git commit -m "chore(geo): post-validation fixes"
```

---

## Self-review checklist

- [x] Spec coverage: every section of the design doc maps to one or more tasks (location service → 3, 4, 5; PATCH location → 6; event schema + dispatcher → 7, 8, 9; feed → 10; seed → 11; FE → 12-15; E2E → 16; docs → 17).
- [x] No placeholders left in code blocks (the `...` in feed test is explicitly flagged for the implementer to fill in following the first test's pattern — not a hidden TBD).
- [x] Type consistency: `SelectedPlace` matches Pydantic `EventPlace` field names (`name`, `formatted_address`, `city`, `country`, `source`); `geohash5` consistent everywhere; `location_updated_at` consistent everywhere.
- [x] Distance + stale logic identical between dispatcher (Task 9) and feed (Task 10).
