# Feed Service

Aggregates content from multiple sources into personalised feed views. Handles likes, comments, and spatial event discovery. Runs on port **3002**.

---

## Responsibilities

- **Main feed**: friends' daily posts + friend-circle events + RSVP'd events.
- **Inner-circle feed**: close-friends' daily posts + CLOSE_CIRCLE events.
- **Friend-circle feed**: upcoming FRIEND_CIRCLE events.
- **Spatial feeds**: events within (`/around`) and outside (`/beyond`) the user's discovery radius.
- Likes and comments on daily posts.
- Search across posts and events.

---

## API Endpoints

All routes require a valid Cognito `IdToken` in `Authorization: Bearer <token>`.

| Method | Path | Description |
|---|---|---|
| `GET` | `/feed/main` | Main feed (posts + events) |
| `GET` | `/feed/inner-circle` | Inner-circle posts + CLOSE_CIRCLE events |
| `GET` | `/feed/friend-circle` | Upcoming FRIEND_CIRCLE events from friends |
| `GET` | `/feed/around` | Spatial: events within discovery radius |
| `GET` | `/feed/beyond` | Spatial: events outside discovery radius |
| `GET` | `/feed/search` | Full-text search across posts and events |
| `POST` | `/feed/like` | Like a post |
| `POST` | `/feed/comment` | Comment on a post |
| `GET` | `/metrics` | Prometheus metrics |

### `GET /feed/main`

Query params: `user_id`, `limit` (default 20), `before` (ISO timestamp for pagination).

Returns interleaved posts and events, sorted by recency. Events are filtered by:
- Visibility: `FRIEND_CIRCLE` or `CLOSE_CIRCLE` (if user is a close friend of creator).
- Type: SPONTANEOUS events only shown if within discovery radius for non-close friends.
- Time: SPONTANEOUS events expire at window end; LONG_PLAN events expire at `start_time`.

### `GET /feed/around`

Query params: `user_id`, `lat`, `lon` (optional — falls back to stored user location).

Returns events within the user's `event_discovery_radius_km`. Uses geohash prefix expansion to query the `GeohashIndex` GSI efficiently without a full-table scan.

### `GET /feed/beyond`

Same params as `/around`. Returns `GLOBAL_BUBBLE` events outside the discovery radius, used by the Discovery tab's "What's happening further away" section.

### `POST /feed/like`

```json
{ "user_id": "string", "post_id": "string" }
```

### `POST /feed/comment`

```json
{ "user_id": "string", "post_id": "string", "content": "string (max 500)" }
```

### `GET /feed/search`

Query params: `q` (search term), `user_id`, `limit`.

---

## Feed Assembly Logic

```
/feed/main pipeline:
  1. Fetch caller's friends list from SocialGraph
  2. Batch-fetch recent DailyPosts for each friend (GSI: CreatorIndex)
  3. Batch-fetch active Events for each friend filtered by visibility
  4. Filter Events by discovery radius for SPONTANEOUS type
  5. Interleave by created_at descending
  6. Attach like counts, comment previews, RSVP status
```

The service makes cross-table reads (SocialGraph + DailyPosts + Events) but does not call other microservices over HTTP — all access is direct DynamoDB.

---

## Spatial Queries

Spatial discovery uses **geohashing** (`_shared/geohash_utils.py`):

1. Encode the user's lat/lon to a geohash at precision 5 (~5 km cells).
2. Expand to the 8 neighbours of the centre cell.
3. Query the `GeohashIndex` GSI for events whose geohash starts with any of the 9 prefixes.
4. Post-filter by Haversine distance to enforce the exact radius.

This approach limits DynamoDB reads to geographically relevant items without a full-table scan.

---

## DynamoDB Tables

| Table | Access Pattern |
|---|---|
| `SocialGraph` | Query by caller `user_id` to get friends list |
| `DailyPosts` | GSI `CreatorIndex` — batch fetch posts by friend `user_id` |
| `Events` | GSI `CreatorIndex` — batch fetch events by friend `user_id` |
| `Events` | GSI `GeohashIndex` — spatial prefix query |
| `DailyPosts` | Update — increment like count, append comment |

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `SOCIAL_GRAPH_TABLE` | `SocialGraph` | Friendship table |
| `DAILY_POSTS_TABLE` | `DailyPosts` | Daily posts table |
| `EVENTS_TABLE` | `Events` | Events table |
| `USERS_TABLE` | `Users` | Users table (discovery radius lookup) |
| `DYNAMODB_ENDPOINT` | — | DynamoDB endpoint |
| `AWS_REGION` | `eu-west-3` | AWS region |

---

## Running Locally

```bash
cd microservices/feed
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 3002 --reload
```

OpenAPI docs at `http://localhost:3002/docs`.
