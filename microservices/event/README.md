# Event Service

Creates, updates, and manages events (called "Pings"). Handles RSVP, media uploads, and automatically provisions a group chat for each event. Runs on port **3004**.

---

## Responsibilities

- Create events with type (SPONTANEOUS/LONG_PLAN), visibility (FRIEND_CIRCLE/CLOSE_CIRCLE/GLOBAL_BUBBLE), location, and time window.
- Edit and delete events (restricted to the event creator).
- RSVP handling: ATTEND adds the user to the event's group chat; DECLINE removes them.
- Presigned S3 URL generation for event media (images, banners).
- Spatial search for discovery (`GET /event/global-search`).
- Enforce daily event quotas: 5/window for NORMAL, 10/window for INFLUENCER/BUSINESS.
- Dispatch `EVENT_PING` push notifications to friends on creation (via SQS).

---

## API Endpoints

All routes require a valid Cognito `IdToken` in `Authorization: Bearer <token>`.

| Method | Path | Description |
|---|---|---|
| `POST` | `/event/create` | Create a new event |
| `GET` | `/event/details` | Fetch full event details |
| `PATCH` | `/event/edit` | Edit an existing event |
| `DELETE` | `/event/delete` | Delete an event |
| `POST` | `/event/rsvp` | RSVP to an event (ATTEND or DECLINE) |
| `POST` | `/event/media/upload-url` | Get presigned S3 URL for event media |
| `GET` | `/event/global-search` | Spatial + visibility-filtered event search |
| `GET` | `/metrics` | Prometheus metrics |

### `POST /event/create`

```json
{
  "creator_id": "string",
  "title": "string",
  "description": "string",
  "event_type": "SPONTANEOUS | LONG_PLAN",
  "visibility": "FRIEND_CIRCLE | CLOSE_CIRCLE | GLOBAL_BUBBLE",
  "start_time": "2026-05-20T18:00:00Z",
  "end_time": "2026-05-20T21:00:00Z",
  "place": {
    "name": "string",
    "formatted_address": "string",
    "city": "string",
    "country": "string",
    "lat": 47.3769,
    "lon": 8.5417
  },
  "media_url": "string (optional)"
}
```

Response includes `event_id` and the auto-provisioned `chat_id`.

### `POST /event/rsvp`

```json
{
  "event_id": "string",
  "user_id": "string",
  "response": "ATTEND | DECLINE"
}
```

`ATTEND` adds the user to the event's group chat participants. A `CHAT_GROUP_JOIN` notification is returned for the frontend to surface the "View Group Chat" toast.

### `GET /event/global-search`

Query params: `lat`, `lon`, `radius_km`, `visibility` (optional filter), `limit`.

Returns events matching the spatial query, filtered by the caller's Cedar ABAC visibility permissions.

---

## Event Lifecycle

```
CREATE  →  ACTIVE  →  EXPIRED (automatic, based on end_time or window end)
                 ↘  CANCELLED (via DELETE)
```

SPONTANEOUS events are visible until the daily window closes (8:30 AM UTC next day). LONG_PLAN events are visible until `start_time` passes.

---

## Daily Quota

Quotas are enforced by counting events in DynamoDB for the caller's `user_id` within the current window. If the quota is exceeded, the endpoint returns `HTTP 429 Too Many Requests`.

| Account type | Events per window |
|---|---|
| NORMAL | 5 |
| INFLUENCER | 10 |
| BUSINESS | 10 |

---

## Group Chat Provisioning

On `POST /event/create`, the service creates a `CHAT` record in the `Chats` table with `type = GROUP` and `event_id` linked. The creator is automatically added as the first participant. This `chat_id` is stored on the event record and returned to the frontend.

On RSVP with `ATTEND`, the user is added to the `Chats` participants list in a single DynamoDB update expression.

---

## DynamoDB Tables

| Table | Access Pattern |
|---|---|
| `Events` | PK `EVENT#<id>`, SK `METADATA` — full event record |
| `Events` | GSI `CreatorIndex` — query by `creator_id` for quota check |
| `Events` | GSI `GeohashIndex` — spatial queries by geohash prefix |
| `Chats` | Write — create group chat on event creation; update participants on RSVP |

---

## S3 Buckets

| Bucket env var | Purpose |
|---|---|
| `EVENT_MEDIA_BUCKET` | Event banners and media attachments |

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `EVENTS_TABLE` | `Events` | DynamoDB events table |
| `CHATS_TABLE` | `Chats` | DynamoDB chats table (for group chat provisioning) |
| `USERS_TABLE` | `Users` | DynamoDB users table (quota + account type check) |
| `EVENT_MEDIA_BUCKET` | `app-event-media-dev` | S3 bucket for event images |
| `EVENT_NOTIFICATION_QUEUE_URL` | — | SQS queue URL for EVENT\_PING dispatch |
| `DYNAMODB_ENDPOINT` | — | DynamoDB endpoint |
| `S3_ENDPOINT` | — | S3 endpoint |
| `SQS_ENDPOINT` | — | SQS endpoint |
| `AWS_REGION` | `eu-west-3` | AWS region |

---

## Running Locally

```bash
cd microservices/event
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 3004 --reload
```

OpenAPI docs at `http://localhost:3004/docs`.
