# Newsletter Service

Serves read-only newsletter snapshots compiled daily at 8:30 AM UTC by the newsletter Lambda. This service does not write newsletter data — it only reads compiled snapshots from DynamoDB. Runs on port **3003**.

---

## Responsibilities

- Return the latest newsletter snapshot for the authenticated user.
- Return a specific snapshot by ID (used when the user taps a newsletter push notification).

---

## Newsletter Compilation (Lambda, not this service)

At 8:30 AM UTC, an EventBridge-triggered Lambda (`newsletter_dispatcher`) compiles each user's snapshot:

1. Reads delivered daily posts for the previous window from `DailyPosts`.
2. Reads events the user RSVPd to, created, or was pinged about in the previous window.
3. Reads upcoming events from friends for the next window.
4. Formats the snapshot and writes it to the `Newsletters` DynamoDB table.
5. Dispatches a `NEWSLETTER` push notification to each user with the snapshot ID.

This service simply reads what the Lambda wrote.

---

## API Endpoints

All routes require a valid Cognito `IdToken` in `Authorization: Bearer <token>`.

| Method | Path | Description |
|---|---|---|
| `GET` | `/newsletter/latest` | Fetch the most recent snapshot for the caller |
| `GET` | `/newsletter/fetch` | Fetch a specific snapshot by ID |
| `GET` | `/metrics` | Prometheus metrics |

### `GET /newsletter/latest`

Query params: `user_id`

Returns the most recent newsletter snapshot. If no snapshot exists for today, returns the most recent one from any previous day.

```json
{
  "snapshot_id": "string",
  "compiled_at": "2026-05-17T08:30:00Z",
  "friends_posts": [...],
  "upcoming_events": [...],
  "rsvpd_events": [...],
  "friend_activity": [...]
}
```

### `GET /newsletter/fetch`

Query params: `user_id`, `snapshot_id`

Used by the frontend when the user taps a `NEWSLETTER` push notification that includes a specific `reference_id`. Returns that exact snapshot regardless of recency.

---

## Newsletter Snapshot Schema

```json
{
  "PK": "USER#<user_id>",
  "SK": "NEWSLETTER#<snapshot_id>",
  "compiled_at": "ISO timestamp",
  "friends_posts": [
    {
      "post_id": "string",
      "creator_id": "string",
      "creator_username": "string",
      "creator_avatar": "string (URL)",
      "caption": "string",
      "media_url": "string (optional)"
    }
  ],
  "upcoming_events": [...],
  "rsvpd_events": [...]
}
```

---

## DynamoDB Tables

| Table | Access Pattern |
|---|---|
| `Newsletters` | PK `USER#<id>`, SK `NEWSLETTER#<snapshot_id>` — single snapshot per user per day |
| `Newsletters` | GSI `UserNewsletterIndex` — query by user, sorted by `compiled_at` descending |

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `NEWSLETTERS_TABLE` | `Newsletters` | DynamoDB newsletters table |
| `DYNAMODB_ENDPOINT` | — | DynamoDB endpoint |
| `AWS_REGION` | `eu-west-3` | AWS region |

---

## Running Locally

```bash
cd microservices/newsletter
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 3003 --reload
```

OpenAPI docs at `http://localhost:3003/docs`.

Note: newsletter data is only available after the newsletter Lambda has run (8:30 AM UTC, or triggered manually via EventBridge). Seed data includes pre-compiled snapshots for testing.
