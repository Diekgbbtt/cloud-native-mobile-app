# Global Events Search By Provider Geometry — Design

**Date:** 2026-05-05
**Status:** Drafted for user review
**Owners:** Backend + Infra

---

## 1. Goals

Add a backend-only global event search capability where:

1. The client continues sending a selected Geoapify `place_id` from the existing discover flow.
2. The backend resolves that `place_id` into provider-owned geometry when available.
3. Only **global** events are searched.
4. Events are returned when their stored coordinates fall within the selected provider geometry.
5. If the provider exposes only a point for the selected location, events are matched by a very small coordinate tolerance bucket around that point.

This design intentionally avoids introducing a backend distinction between "area search" and "place search". A city, district, venue, or single building all use the same search primitive: provider geometry when available, point fallback otherwise.

---

## 2. Non-Goals

- No frontend contract changes.
- No new UX for selecting "city" versus "building".
- No local heuristics that invent a synthetic radius as source of truth.
- No generalized geospatial indexing stack such as PostGIS, OpenSearch geo, H3, S2, or dedicated vector databases.
- No retroactive migration of non-global events into this search path.

---

## 3. Current State

### 3.1 Location service

[microservices/location/main.py](/Users/diekgbbtt/ase_social_media/microservices/location/main.py) exposes:
- `GET /location/autocomplete`
- `GET /location/resolve`

[microservices/location/geoapify_client.py](/Users/diekgbbtt/ase_social_media/microservices/location/geoapify_client.py) currently supports:
- autocomplete through Geoapify geocoding autocomplete
- place resolution through Geoapify place details
- in-process `lru_cache` only

The resolved payload currently returns only:
- `place_id`
- `name`
- `formatted_address`
- `city`
- `country`
- `lat`
- `lon`

No geometry metadata is normalized yet.

### 3.2 Event service

[microservices/event/main.py](/Users/diekgbbtt/ase_social_media/microservices/event/main.py) persists:
- structured `place`
- top-level `location_lat`
- top-level `location_lon`
- `geohash5`
- `is_global`

This is sufficient input for geometry containment checks. No event schema change is required for the first version of global events search.

### 3.3 Feed/global discovery behavior

[microservices/feed/main.py](/Users/diekgbbtt/ase_social_media/microservices/feed/main.py) currently:
- queries global events from `GlobalEventsTimeIndex`
- filters them by point-to-point distance using Haversine
- relies on a radius associated with the querying user profile

This is the current behavioral gap. The service can search around a point, but it cannot search inside a provider-defined geographic footprint.

---

## 4. External Provider Viability

Geoapify is technically viable for this feature, but not with a single endpoint alone.

### 4.1 What Geoapify can provide

From the official docs:
- `Place Details API` can return place geometry, including `details.full_geometry`.
- `Boundaries API` can return administrative and related boundary polygons through `part-of` and `consists-of`.
- Polygon responses cost more than point responses.

This implies:
- single buildings and venues are more plausibly served by `Place Details` geometry
- cities, districts, and larger administrative units are more plausibly served by `Boundaries`
- neither endpoint alone should be treated as universally sufficient

### 4.2 Practical conclusion

The viable model is:
1. try to resolve selected place geometry directly from provider place details
2. normalize and cache it for search
3. only use provider point geometry fallback when polygon geometry is unavailable

The first version does **not** need to integrate the Boundaries API if `Place Details` already returns usable geometry for the selected place types encountered in the current product. Boundaries remains the expansion path if city-level coverage proves insufficient.

### 4.3 Source references

- Geoapify Place Details docs: https://apidocs.geoapify.com/docs/place-details
- Geoapify Boundaries docs: https://apidocs.geoapify.com/docs/boundaries/
- Geoapify pricing docs: https://www.geoapify.com/pricing/

---

## 5. Functional Requirements

### 5.1 Inputs

The search request must remain compatible with the current frontend behavior:
- selected location represented by `place_id`

No additional frontend-provided shape metadata is required.

### 5.2 Matching rule

For a selected location:

1. If provider polygon or multipolygon geometry exists:
   - return global events whose `location_lat` and `location_lon` fall inside that geometry.
2. If provider returns only point geometry:
   - return global events whose coordinates fall within a very small tolerance bucket around that point.

### 5.3 Scope rule

- Search applies only to events marked as global.
- Non-global events are excluded regardless of coordinates.

### 5.4 Delivery semantics

- The endpoint returns a snapshot of currently queryable global events at request time.
- Matching is best-effort against the latest provider geometry cached by the backend.
- The system is read-after-cache, not read-after-provider on every request.
- Search results are deterministic for a given cached geometry version and current event dataset.

---

## 6. Recommended Architecture

### 6.1 Search primitive

The backend search primitive is:

```ts
type SearchFootprint =
  | {
      mode: "polygon";
      place_id: string;
      geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon;
      bbox: [minLon: number, minLat: number, maxLon: number, maxLat: number];
      centroid: { lat: number; lon: number };
      geometry_source: "place_details_full_geometry" | "boundaries";
      provider_updated_at?: string | null;
      cached_at: string;
    }
  | {
      mode: "point";
      place_id: string;
      point: { lat: number; lon: number };
      tolerance_deg: number;
      geometry_source: "place_details_point";
      provider_updated_at?: string | null;
      cached_at: string;
    };
```

This primitive is sufficient for the approved scope and avoids introducing synthetic radii.

### 6.2 Service responsibilities

`location` service:
- resolve `place_id` to provider geometry metadata
- normalize geometry into an internal search footprint
- cache normalized footprints
- expose footprint retrieval to the event search path

`event` service:
- query candidate global events
- prune candidates using footprint bbox or point bucket
- run final geometry containment
- return matched events

### 6.3 Endpoint placement

Recommended first version:
- add a dedicated endpoint under the event service:
  - `GET /event/global-search?place_id=...`

Recommendation: place the endpoint in the `event` service because:
- event search over global events is event-domain ownership
- it already owns the event schema and event-store query logic
- it preserves clean separation where the location service only proxies Geoapify requests and normalizes provider responses

The location service remains a geometry-resolution dependency and provider-boundary adapter, not the owner of event retrieval.

---

## 7. Query Plan

### 7.1 Geometry resolution phase

1. Receive `place_id`.
2. Ask location service for cached or freshly resolved footprint.
3. If provider polygon exists:
   - normalize polygon or multipolygon coordinates
   - compute bbox once
4. Else:
   - normalize provider point
   - derive fixed tolerance bucket

### 7.2 Event candidate phase

The current implementation in [microservices/feed/main.py](/Users/diekgbbtt/ase_social_media/microservices/feed/main.py) already demonstrates one way to query future global events from `GlobalEventsTimeIndex`. Reuse the same base index strategy inside the event service for version 1, rather than routing this search through feed.

Candidate query:
- `IndexName="GlobalEventsTimeIndex"`
- `is_global = "true"`
- `start_time > now`

Candidate pruning:
- polygon mode: discard events outside the cached bbox before running point-in-polygon
- point mode: discard events outside a tight lat/lon tolerance window

### 7.3 Final match phase

Polygon mode:
- event point is inside polygon or multipolygon

Point mode:
- event point falls within tolerance bucket around provider point

### 7.4 Ordering

Keep existing global feed ordering rules unless product requirements later demand area-specific ranking. The first version should not re-rank solely because the search primitive changed.

---

## 8. Caching Algorithm

### 8.1 Why caching is required

Without caching, every selected location search would:
- call Geoapify
- deserialize provider geometry
- recompute bbox
- potentially incur avoidable cost and latency

This is unnecessary because the selected `place_id` is stable and the provider geometry for that place is relatively static.

### 8.2 Cache levels

Level 1: in-process LRU in the location service
- lowest implementation cost
- fastest path
- already matches current service style

Level 2: optional durable cache in DynamoDB
- not required for the first version
- useful if process restarts or horizontal scaling make in-memory hit rate too weak

### 8.3 First-version algorithm

Use in-process LRU plus soft TTL.

Cache key:
- `place_id`

Cache value:
- normalized `SearchFootprint`

Algorithm:

1. `get_footprint(place_id)`
2. Check LRU entry.
3. If hit and `now - cached_at < FOOTPRINT_TTL_HOURS`, return cached footprint.
4. Else call Geoapify Place Details with geometry feature enabled.
5. Normalize result:
   - if polygon/multipolygon exists, compute bbox and centroid
   - else if point exists, store point mode with fixed tolerance
   - else fail with provider-geometry-unavailable
6. Store normalized footprint in LRU.
7. Return normalized footprint.

Recommended TTL:
- `26820h` default, approximately one year

Rationale:
- footprints change rarely
- long TTL reduces provider cost sharply
- staleness risk is acceptable for this feature

### 8.4 Cache refresh semantics

- Lazy refresh on access after TTL expiry
- No background refresh job in version 1
- Provider errors during refresh must not evict the last known good cache entry

### 8.5 Negative caching

If provider returns no usable geometry:
- cache a negative result for a short TTL, for example `6h`

Reason:
- avoids repeated expensive misses for the same place
- still allows eventual recovery if provider data changes

---

## 9. Geometry Normalization Rules

### 9.1 Accepted provider shapes

Accepted:
- `Polygon`
- `MultiPolygon`
- `Point`

Rejected in version 1:
- `LineString`
- `MultiLineString`
- `GeometryCollection` without a reducible polygon or point

### 9.2 Polygon normalization

For polygon/multipolygon:
- preserve provider coordinate ordering exactly
- compute bbox from all rings
- compute centroid only as metadata, not as match primitive

### 9.3 Point fallback semantics

Point mode is not semantic radius search.

It means:
- the provider did not supply an area geometry
- the selected location is represented only by a point
- matching is constrained to a very small bucket around that point to catch stored-coordinate noise

Recommended tolerance:
- `0.0001` degrees for both lat and lon

This is intentionally tight and should be treated as an implementation tolerance, not a user-visible search radius.

### 9.4 Polygon containment algorithm

Use a standard point-in-polygon implementation over GeoJSON coordinates.

Requirements:
- include boundary points as matches
- support holes correctly
- support multipolygon iteration

Because the repo does not currently include a geometry library, a small, focused dependency is acceptable if it reduces correctness risk. If avoiding a dependency, the implementation must be unit-tested with:
- point inside outer ring
- point on edge
- point outside
- point inside excluded hole
- multipolygon with match in second polygon

---

## 10. Failure Modes

### 10.1 Provider timeout

Condition:
- Geoapify timeout during footprint fetch or refresh

Behavior:
- if cached footprint exists, serve using stale cached footprint
- if no cached footprint exists, return `502 geoapify_unavailable`

### 10.2 Provider returns no geometry

Condition:
- place details return neither usable polygon nor point

Behavior:
- return `422 provider_geometry_unavailable`
- cache negative result briefly

### 10.3 Unsupported geometry type

Condition:
- provider returns geometry outside accepted set

Behavior:
- normalize to point only if provider point is separately available
- otherwise `422 unsupported_provider_geometry`

### 10.4 Excessive candidate set

Condition:
- future global event count grows large enough that full candidate scan from `GlobalEventsTimeIndex` becomes expensive

Behavior in version 1:
- acceptable within current scale assumptions

Mitigation path:
- add secondary coarse spatial prefilter using existing `geohash5`
- or persist footprint-to-geohash-cell expansions for polygon searches

### 10.5 Coordinate schema drift

Condition:
- events table contains malformed or missing `location_lat` / `location_lon`

Behavior:
- skip invalid events from result set
- log structured warning with `event_id`

### 10.6 Cache corruption

Condition:
- cached geometry value cannot be deserialized or validated

Behavior:
- discard cache entry
- refetch from provider
- if refetch fails and no older valid entry exists, return provider error

---

## 11. Common-Case Performance

### 11.1 Expected happy path

1. Client sends `place_id`.
2. Event service requests footprint from location service.
3. Location service returns LRU-cached normalized footprint.
4. Event service queries future global events from `GlobalEventsTimeIndex`.
5. Event service prunes by bbox or point bucket.
6. Event service runs final containment.
7. Event service returns matches.

Only step 4 scales with global event volume in version 1.

### 11.2 Optimization sweet spot

This version deliberately sits at the current sweet spot:
- source truth remains external provider geometry
- implementation complexity stays moderate
- runtime cost is dominated by one existing events query plus cheap in-memory geometry checks

It avoids:
- per-request provider fetches
- inferred radii
- operational overhead of a new geo database

---

## 12. Scale Limits And Expansion Path

### 12.1 Version 1 assumptions

- number of future global events is modest enough that one global-events query plus in-memory filtering is acceptable
- most selected places repeat often enough that `place_id` cache hit rate is meaningful
- provider geometry payload size is manageable under in-process caching

### 12.2 Trigger points for redesign

Revisit the design if any of these become true:
- future global event query regularly returns thousands of rows
- P95 search latency is dominated by candidate filtering
- Geoapify geometry coverage is insufficient for city searches
- memory pressure from cached geometries becomes visible

### 12.3 Next optimization steps

In order:

1. Durable footprint cache in DynamoDB
2. Geohash-based coarse prefilter before final containment
3. Boundaries API fallback for poor city-level geometry coverage
4. Dedicated geospatial datastore only if event volume justifies it

---

## 13. Delivery Semantics

### 13.1 Consistency

- Results are eventually consistent with respect to provider geometry because of TTL caching.
- Results are as consistent as the underlying events read path for global events.

### 13.2 Idempotence

- Repeating the same request with the same cached footprint and same event dataset returns the same result set.

### 13.3 Availability preference

The system prefers:
- stale cached geometry over provider failure
- no result over invented geometry

This matches the product constraint that the provider must remain the geometry source of truth.

### 13.4 Partial degradation

Search remains operational when:
- provider is temporarily unavailable but a last known footprint is cached

Search fails explicitly when:
- no valid cached footprint exists
- provider offers no usable geometry

---

## 14. Impact Map

### 14.1 Direct code impact

[microservices/location/geoapify_client.py](/Users/diekgbbtt/ase_social_media/microservices/location/geoapify_client.py)
- extend resolve path to request geometry-capable provider details
- add geometry normalization
- add footprint cache semantics

[microservices/location/main.py](/Users/diekgbbtt/ase_social_media/microservices/location/main.py)
- expose a footprint-oriented provider-normalization response or internal helper surface
- normalize new error contracts

[microservices/event/main.py](/Users/diekgbbtt/ase_social_media/microservices/event/main.py)
- add global search endpoint by `place_id`
- add candidate query plus footprint-driven matching for this path
- keep existing event create and read behavior untouched

### 14.2 Infra impact

[terraform/modules/apigateway/apigateway.tf](/Users/diekgbbtt/ase_social_media/terraform/modules/apigateway/apigateway.tf)
- add route wiring for `GET /event/global-search`

Environment config:
- no new mandatory infrastructure for version 1
- existing `GEOAPIFY_API_KEY` remains sufficient if Place Details geometry is available under the current account

### 14.3 Test impact

New tests required:
- location-service normalization tests for polygon, multipolygon, point, unsupported geometry, empty geometry
- event-service search tests for polygon containment and point fallback
- failure-mode tests for stale-cache-on-provider-failure behavior

### 14.4 No-op areas

- frontend flow remains unchanged
- event write schema remains unchanged for version 1
- non-global event discovery remains unchanged

---

## 15. Assumptions

1. The current discover frontend already sends or can continue sending a selected `place_id` without API contract changes in the UI flow.
2. Global events already store valid coordinates in `location_lat` and `location_lon`.
3. The current volume of future global events is low enough that candidate filtering in memory is acceptable.
4. Geoapify Place Details can provide usable geometry for enough selected places to justify a geometry-first design.
5. If Geoapify cannot provide usable geometry for a subset of places, explicit search failure is preferable to inventing a local area.

---

## 16. Risks

### 16.1 Coverage risk

Geoapify may not consistently provide polygon geometry for all user-selected places, especially across countries and venue types.

Consequence:
- point fallback may be used more often than desired
- some searches may fail explicitly

### 16.2 Cost risk

Geometry-enabled provider requests are more expensive than plain place resolution.

Mitigation:
- long TTL
- negative caching
- stale-on-error behavior

### 16.3 Correctness risk

Polygon containment bugs can silently degrade retrieval quality.

Mitigation:
- tight unit tests over representative geometries
- explicit inclusion rules for boundary points and holes

### 16.4 Growth risk

The current candidate scan strategy will eventually hit scale limits if global events grow sharply.

Mitigation:
- preserve the design boundary between provider footprint resolution and event candidate retrieval so candidate retrieval can be optimized later without changing the frontend contract

---

## 17. Recommended Rollout

1. Implement provider-geometry footprint resolution in location service.
2. Implement a single backend event-service global-search endpoint using `place_id`.
3. Keep current `around` and `beyond` endpoints unchanged.
4. Add structured metrics:
   - provider fetch count
   - footprint cache hit rate
   - negative-cache hit rate
   - polygon mode vs point mode rate
   - search latency
   - candidate count before and after pruning

This rollout keeps the change isolated and gives immediate evidence on whether the geometry coverage and candidate query model are good enough.

---

## 18. Decision Summary

The technically viable sweet spot is:

- frontend continues passing `place_id`
- provider geometry remains the source of truth
- location service resolves and caches a normalized search footprint
- global event search queries only global events
- polygon containment is used when provider geometry exists
- point-bucket matching is used only when provider returns point geometry
- no synthetic radii are introduced

This satisfies the product requirement without overcommitting to a heavier geospatial architecture before the scale or provider-coverage data justifies it.
