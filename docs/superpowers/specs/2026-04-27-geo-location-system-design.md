# Geo-Location System — Design

**Date:** 2026-04-27
**Status:** Approved for implementation planning
**Owners:** FE + BE + Infra

---

## 1. Goals

Add a real-place geo-location capability to events:

1. Users search real places by name when posting an event; suggestions stream as they type (Geoapify autocomplete).
2. Each event stores a structured place (name, formatted address, city, country, lat, lon, source) instead of a free-form `location_radius`.
3. Event preview and detail pages display `<place_name>, <city>, <country>`. Tapping the address opens a system map (Apple/Google Maps app, falling back to web).
4. Feed and ping dispatch honour the **user's discovery radius**:
   - **Close friends** are pinged for `SPONTANEOUS` events only when within their own radius; always shown in feed.
   - **Non-close friends** see `SPONTANEOUS` events in feed only if within their radius; never pinged.
   - `LONG_PLAN` events are shown to all friends regardless of distance.
5. Users' most-recent coordinates are kept fresh in `Users` via a dedicated REST endpoint (no WS protocol changes).

Out of scope: in-app radius slider UI; H3 indexing; background-location entitlement.

---

## 2. Architecture overview

```
Expo App
  ├─ LocationContext        → PATCH /user/location (foreground / 5min / significant-change)
  ├─ PlaceAutocomplete cmp  → GET /location/autocomplete
  ├─ MapLauncher cmp        → Linking.canOpenURL → ActionSheet → fallback to web
  └─ Event create / detail screens

API Gateway
  ├─ /location/* (Cognito-protected) ─────────► location service (FastAPI, port 3006)
  │                                                ├─ in-process LRU cache
  │                                                └─ Geoapify (apiKey via env)
  ├─ /user/location (PATCH, Cognito-protected) ──► user service
  ├─ /event/* (extended schema) ──────────────────► event service
  └─ /feed/* (radius-filtered) ────────────────────► feed service

Event ping dispatcher Lambda (existing) — adds distance check before ping
```

---

## 3. Data model changes

### 3.1 Events table — schema diff

**Removed:** `location_radius` (semantically obsolete).

**Added:**
```jsonc
{
  "place": {
    "name": "ETH Zurich",
    "formatted_address": "Rämistrasse 101, 8092 Zürich",
    "city": "Zürich",
    "country": "Switzerland",
    "source": "geoapify"            // "geoapify" | "manual"
  },
  "location_lat": 47.3769,           // top-level for indexing
  "location_lon": 8.5417,            // top-level
  "geohash5": "u0qj8"                // precision-5, ~5km cell
}
```

**New GSI: `EventGeohashIndex`**
- PK: `geohash5`
- SK: `start_time`
- Projection: ALL

### 3.2 Users table — schema diff

**Added (or formalised):**
- `location_lat: number` (already present, now refreshed on every PATCH)
- `location_lon: number` (idem)
- `location_updated_at: ISO8601 string` (**new**) — TTL marker; values older than 24h are treated as missing.
- `event_discovery_radius_km: number` — already present; default `20` (preserved from existing seed).

### 3.3 Migration

Wipe-and-reseed (dev only). All existing mock events and users are re-created via `seed.tf` with the new schema. No production migration path needed.

---

## 4. Backend services

### 4.1 New `location` microservice (port 3006)

Replicates the existing 5-service skeleton (`main.py` + `dynamo.py`, FastAPI, ECS Fargate task, API Gateway integration). Does **not** use DynamoDB — the `dynamo.py` slot becomes `geoapify_client.py`.

**Routes:**

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/location/autocomplete?text=&lat=&lon=` | Cognito | Streams up to 5 suggestions; biased by caller's last-known coords if provided. Min 3 chars enforced server-side. |
| GET | `/location/resolve?place_id=` | Cognito | Fetch full structured place by Geoapify `place_id` after user taps a suggestion. |

**Response shape (normalised, used by both routes):**
```ts
type ResolvedPlace = {
  place_id: string;            // Geoapify id
  name: string;
  formatted_address: string;
  city: string | null;
  country: string | null;
  lat: number;
  lon: number;
};
```

**Caching:** in-process `functools.lru_cache(maxsize=1024)` keyed on `(text.lower().strip(), lat_bucket, lon_bucket)` with bucket = round to 0.1°. TTL not strictly enforced (process restart clears it).

**Env vars:**
- `GEOAPIFY_API_KEY` — required, sourced from Terraform variable `geoapify_api_key`. Dev key committed in `terraform/environments/dev/terraform.tfvars` (acceptable per user direction).
- `AWS_REGION`, etc. (standard).

**Error handling:**
- Geoapify 4xx → 400 with normalized `{"error": "..."}`.
- Geoapify 5xx / timeout (>3 s) → 502 with `{"error": "geoapify_unavailable"}`. FE surfaces "Try again" + the manual-coords expand option.

### 4.2 `user` service — `PATCH /user/location`

```
PATCH /user/location
Authorization: Bearer <IdToken>
Body: { lat: number, lon: number, captured_at: ISO8601 }
→ 204 No Content
```

Updates `Users.location_lat`, `Users.location_lon`, `Users.location_updated_at` for `USER#{caller_user_id}#PROFILE`. Idempotent; no validation beyond range checks (-90 ≤ lat ≤ 90, -180 ≤ lon ≤ 180).

### 4.3 `event` service — schema-aware routes

- `POST /event/create`: accepts new `place`, `location_lat`, `location_lon` fields. Computes `geohash5` server-side via `pygeohash.encode(lat, lon, precision=5)` before put.
- `GET /event/{id}`: returns the new shape verbatim.
- `GET` list endpoints used by feed/discover: include `geohash5` and lat/lon in projection.

### 4.4 `feed` service — radius-aware retrieval

Feed retrieval currently fetches friend events without geo-filtering. New flow:

1. Resolve caller's `Users.PROFILE`. Read `location_lat`, `location_lon`, `location_updated_at`, `event_discovery_radius_km`.
2. If `location_updated_at` missing or older than 24 h → **degrade open**: return all friend events regardless of distance (preserves current behaviour for users without location).
3. Else compute caller's `geohash5` and the 8 neighbouring cells (`pygeohash.neighbours()`).
4. For each friend event candidate (already retrieved by current logic), apply rules:
   - `event_type == "LONG_PLAN"` → keep.
   - `event_type == "SPONTANEOUS"` and friend is **close** → keep (close friends always see).
   - `event_type == "SPONTANEOUS"` and friend is **not close** → keep iff Haversine(caller, event) ≤ `event_discovery_radius_km`.
5. Return filtered list.

**Note on geohash GSI usage:** for the feed read path, current friend-graph traversal already narrows the candidate set; geohash filter is applied as post-query Haversine on the small result set. The `EventGeohashIndex` GSI is still added for future "discover events near me" queries that don't go through the friend graph.

### 4.5 `event_ping_dispatcher` Lambda — distance gate

In `terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/handler.py`, modify `_dispatch_to_friend(friend_id, event_id, event_meta)`:

1. Lookup `Users.PROFILE` for `friend_id` → `(friend_lat, friend_lon, location_updated_at, friend_radius)`.
2. If `location_updated_at` missing/stale (>24 h) → **skip ping** (degraded silence; user still sees the event in feed via the open-degrade path).
3. If event is `SPONTANEOUS` and Haversine(friend, event) > `friend_radius` → skip.
4. `LONG_PLAN` events bypass the distance gate (and per existing logic do not produce push pings anyway; only feed-side visibility applies).
5. Otherwise dispatch as today.

Caller (event service producer) must enrich the SQS payload with `event_type`, `location_lat`, `location_lon`. Currently the body has only `event_id`/`creator_user_id`/`target_friend_id`; we extend it.

---

## 5. Frontend

### 5.1 `LocationContext` (new)

`app/context/LocationContext.tsx`:
- On mount: requests `Location.requestForegroundPermissionsAsync()`.
- On `AppState` `active`: fires `getLastKnownPositionAsync()` then PATCH.
- On 5-min `setInterval` while foreground: PATCH again.
- `Location.watchPositionAsync({ accuracy: Balanced, distanceInterval: 200 })`: PATCH on each emission.
- Caches latest `{ lat, lon, captured_at }` in memory; exposes `useLocation()` for FE consumers (e.g. autocomplete bias).
- If permission denied: no-op; downstream features degrade gracefully.

### 5.2 `PlaceAutocomplete` component

Used in `app/create-event.tsx`:
- Debounce: 2000 ms after last keystroke (per user direction).
- Min 3 chars before firing.
- AbortController-based in-flight cancellation: each new query aborts the previous fetch promise.
- Suggestions list (max 5) with `name` + `formatted_address`.
- Empty/no-match state shows **"Enter coordinates manually"** expand option:
  - Form with `name` (text) + `lat` (number) + `lon` (number).
  - On submit, builds `place` with `source: "manual"`, `city: null`, `country: null`, `formatted_address: name`.

### 5.3 Display formatter

`utils/formatPlace.ts`:
```ts
export const formatPlace = (place: Place): string =>
  [place.name, place.city, place.country].filter(Boolean).join(", ");
```

Used in event preview cards and the detail page.

### 5.4 `MapLauncher` component

On address tap:
1. Build candidate URLs:
   - Apple Maps: `http://maps.apple.com/?q=<name>&ll=<lat>,<lon>`
   - Google Maps app: `comgooglemaps://?q=<name>&center=<lat>,<lon>`
   - Web fallback: `https://www.google.com/maps/search/?api=1&query=<lat>,<lon>`
2. Run `Linking.canOpenURL` for each native scheme.
3. If both native apps available → `ActionSheetIOS.showActionSheetWithOptions` with [Apple Maps, Google Maps, Cancel].
4. If exactly one native app available → open it directly.
5. If none → open web URL in `Linking.openURL`.
6. Android note: same logic; falls back to `geo:` intent then web.

### 5.5 Event create / detail screens

- `app/create-event.tsx`: replaces free-text location with `PlaceAutocomplete`; submits new `place` payload.
- Event preview cards in `(tabs)/Discover.tsx` / `(tabs)/Feed.tsx`: render `formatPlace(event.place)`.
- Event detail modal: address row is a `Pressable` invoking `MapLauncher`.

---

## 6. Infrastructure (Terraform)

- New module `terraform/modules/microservices/location/` — clones `event` module structure, adjusts port to 3006, container image build, ECS task, service registration.
- API Gateway: extend `local.routes` in `terraform/modules/apigateway/apigateway.tf` with `/location/autocomplete` and `/location/resolve`, Cognito-protected.
- Variable: `geoapify_api_key` declared in `terraform/environments/dev/variables.tf`, value committed in `terraform/environments/dev/terraform.tfvars` (dev key only).
- DynamoDB: add `EventGeohashIndex` GSI to the events table in `terraform/modules/dynamodb/`.
- Seed: rewrite `seed.tf` events to include `place`, `location_lat`, `location_lon`, `geohash5`. Users seed gains `location_updated_at`.
- Notification SQS event payload: producer (event service) extended; consumer (`event_ping_dispatcher`) extended (see 4.5). No new queue.

---

## 7. Testing strategy

### 7.1 Backend unit tests (pytest + moto)

- `microservices/test/test_location_service.py` — new file:
  - autocomplete happy path (mock Geoapify response)
  - autocomplete < 3 chars → 400
  - Geoapify 5xx → 502
  - LRU cache hit on identical query
- `microservices/test/test_user_service.py` — extend:
  - `PATCH /user/location` writes lat/lon/updated_at
  - invalid lat/lon → 400
- `microservices/test/test_event_service.py` — extend:
  - create event with `place` produces correct `geohash5`
  - retrieval returns new shape
- `microservices/test/test_feed_service.py` — extend:
  - friend with stale location → all events returned (degrade-open)
  - non-close friend SPONTANEOUS outside radius → filtered out
  - close friend SPONTANEOUS outside radius → kept
  - LONG_PLAN outside radius → kept regardless of friendship class
- `microservices/test/test_event_ping_dispatcher.py` — extend:
  - friend outside radius → no dispatch
  - friend with stale location → no dispatch
  - LONG_PLAN event bypasses distance gate

### 7.2 Frontend tests

- `app/__tests__/PlaceAutocomplete.test.tsx`:
  - debounce timing
  - in-flight cancellation
  - manual-entry expand
- `app/__tests__/MapLauncher.test.tsx`:
  - both apps → ActionSheet
  - only Apple Maps → direct open
  - none → web fallback
- `app/__tests__/LocationContext.test.tsx`:
  - foreground triggers PATCH
  - permission denial → no PATCH

### 7.3 Terraform integration

- New `.tftest.hcl` cases for the `location` module (resource existence, env vars, route wiring).
- Geohash GSI presence assertion on the events table.

### 7.4 E2E (Maestro) — iOS Simulator caveats

- Simulator has **no real GPS**. Tests must use Xcode `Simulator → Features → Location → Custom Location` (or `xcrun simctl location`) to pre-set coordinates before launching the test. Document this in the test runbook.
- Two flow files:
  - `event-create-with-place.yaml`: type → autocomplete suggestion → submit → assert event with formatted address.
  - `event-detail-open-map.yaml`: tap address → assert ActionSheet visible (Apple Maps option present).

---

## 8. Open risks

1. **Geoapify free-tier quotas (3000 req/day).** In-process LRU mitigates dev usage; production would need a shared cache.
2. **Geohash boundary effects.** A user near a cell edge with a 2 km radius will miss events in the adjacent cell unless we always expand to the 9-cell neighbourhood — which we do.
3. **Foreground-only location.** Spontaneous events pinged while the app is backgrounded use the last cached coords; can be up to 24 h stale.
4. **Manual-entry trust.** Users typing wrong coordinates will mis-locate events. No mitigation in this PR; future work could reverse-geocode the manual entry to confirm.
5. **API key in git.** Per user direction, dev-only Geoapify key is committed to `terraform/environments/dev/terraform.tfvars`. Rotation path documented but not automated.

---

## 9. Acceptance criteria

- [ ] Creating an event from the FE shows live autocomplete suggestions after 3 chars + 2 s pause.
- [ ] Manual coordinate entry works when no suggestion matches.
- [ ] Event preview / detail render `<name>, <city>, <country>`.
- [ ] Tapping the address opens the system map flow (ActionSheet → app or web).
- [ ] User location PATCHes land on app foreground / 5-min interval / 200 m movement.
- [ ] A non-close friend's SPONTANEOUS event >radius is hidden from the feed.
- [ ] A close friend's SPONTANEOUS event >radius still appears in the feed but no ping fires.
- [ ] LONG_PLAN events appear regardless of distance.
- [ ] All unit tests green; Terraform integration tests green; Maestro flows pass on simulator with pre-set location.
- [ ] All affected READMEs updated.
