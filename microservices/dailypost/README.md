# Daily Post Service

Manages the daily posting window: one post per user per window (resets at 8:30 AM UTC). Handles post creation, media uploads, sharing, and feed delivery. Runs on port **3006**.

---

## Responsibilities

- Enforce the one-post-per-daily-window rule.
- Create posts with optional media (image or video).
- Presigned S3 URL generation for post media.
- Deliver posts to the feed of selected friends (share model).
- Return the feed of posts delivered to the caller.

---

## Daily Window

The daily window opens at **8:30 AM UTC** and closes the following day at the same time. A user who posts at 09:00 UTC cannot post again until 08:30 UTC the next day.

The window boundary is enforced server-side by querying for any post by the caller created after the most recent 8:30 AM UTC boundary.

---

## API Endpoints

All routes require a valid Cognito `IdToken` in `Authorization: Bearer <token>`.

| Method | Path | Description |
|---|---|---|
| `POST` | `/dailypost/create` | Create a new daily post |
| `GET` | `/dailypost/feed` | Fetch posts delivered to the caller |
| `POST` | `/dailypost/share` | Share the post to a list of friends |
| `POST` | `/dailypost/media/upload-url` | Get presigned S3 URL for post media |
| `GET` | `/metrics` | Prometheus metrics |

### `POST /dailypost/create`

```json
{
  "user_id": "string",
  "caption": "string (optional, max 300)",
  "media_url": "string (optional)",
  "media_type": "image | video | none"
}
```

Returns `{ "post_id": "...", "created_at": "..." }`.

Fails with `HTTP 429` if the caller already has a post in the current window.

### `POST /dailypost/share`

```json
{
  "post_id": "string",
  "user_id": "string",
  "recipient_ids": ["friend_id_1", "friend_id_2"]
}
```

Creates delivery records in DynamoDB for each recipient. The share modal on the frontend calls this after `POST /dailypost/create`.

### `GET /dailypost/feed`

Query params: `user_id`, `limit` (default 20), `before` (ISO timestamp).

Returns posts delivered to the caller within the current window. The Feed tab uses this to populate the friends' post section.

### `POST /dailypost/media/upload-url`

```json
{
  "user_id": "string",
  "file_name": "photo.jpg",
  "content_type": "image/jpeg",
  "file_size_bytes": 512000
}
```

Returns `{ "upload_url": "...", "public_url": "..." }`. The client uploads directly to S3 using the presigned URL, then includes the `public_url` in `POST /dailypost/create`.

---

## Post Lifecycle

```
CREATE post → SHARE (select friends) → DELIVERED to recipients' feeds
                                           ↓ (same day)
                                     Newsletter Lambda reads delivered posts
                                     to compile the daily summary
```

Posts are visible in the feed for the duration of the current window. After window reset, they no longer appear in `/dailypost/feed` but are preserved in DynamoDB for the newsletter compiler.

---

## DynamoDB Tables

| Table | Access Pattern |
|---|---|
| `DailyPosts` | PK `POST#<id>`, SK `METADATA` — post content and metadata |
| `DailyPosts` | GSI `CreatorIndex` — query by `creator_id` + `created_at` for quota check |
| `DailyPosts` | PK `DELIVERY#<recipient_id>`, SK `POST#<post_id>` — delivery records |

---

## S3 Buckets

| Bucket env var | Purpose |
|---|---|
| `DAILY_POST_MEDIA_BUCKET` | Post images and videos |

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `DAILY_POSTS_TABLE` | `DailyPosts` | DynamoDB daily posts table |
| `USERS_TABLE` | `Users` | DynamoDB users table |
| `DAILY_POST_MEDIA_BUCKET` | `app-dailypost-media-dev` | S3 bucket for post media |
| `MEDIA_PUBLIC_BASE_URL` | — | Public base URL for S3 objects |
| `DYNAMODB_ENDPOINT` | — | DynamoDB endpoint |
| `S3_ENDPOINT` | — | S3 endpoint |
| `AWS_REGION` | `eu-west-3` | AWS region |

---

## Running Locally

```bash
cd microservices/dailypost
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 3006 --reload
```

OpenAPI docs at `http://localhost:3006/docs`.
