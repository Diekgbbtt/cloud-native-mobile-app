# API Reference

**Base URL (local):** `http://localhost:4566/_aws/execute-api/<id>/api`

All endpoints except those marked **Public** require:
```
Authorization: Bearer <Cognito IdToken>
```

Tokens expire after 1 hour. The frontend silently refreshes using the stored `RefreshToken`.

---

## Auth

### `POST /auth/google` — Public

Exchange a Google `idToken` for Cognito tokens and a user profile.

**Request:**
```json
{ "idToken": "string" }
```

**Response:**
```json
{
  "user_id": "string",
  "email": "string",
  "first_name": "string",
  "last_name": "string",
  "profile_picture_url": "string",
  "IdToken": "string",
  "AccessToken": "string",
  "RefreshToken": "string",
  "is_new_user": true
}
```

---

## User Service (`/user`)

### `POST /user/complete-registration`

Register a new user profile after Cognito sign-up.

**Request:**
```json
{
  "user_id": "string",
  "username": "string",
  "email": "string",
  "location_lat": 47.3769,
  "location_lon": 8.5417,
  "event_discovery_radius_km": 20,
  "account_type": "NORMAL | INFLUENCER | BUSINESS",
  "profile_picture_url": "string",
  "first_name": "string",
  "last_name": "string",
  "is_public": true
}
```

**Response:** `201 Created` `{ "user_id": "string" }`

---

### `GET /user/profile`

Fetch a user's profile.

**Query params:** `user_id=<id>`

**Response:**
```json
{
  "user_id": "string",
  "username": "string",
  "email": "string",
  "first_name": "string",
  "last_name": "string",
  "bio": "string",
  "profile_picture_url": "string",
  "account_type": "NORMAL | INFLUENCER | BUSINESS",
  "is_public": true,
  "event_discovery_radius_km": 20,
  "location_lat": 47.3769,
  "location_lon": 8.5417
}
```

---

### `PATCH /user/edit-profile`

Update profile fields. All fields are optional.

**Request:**
```json
{
  "username": "string",
  "first_name": "string",
  "last_name": "string",
  "bio": "string",
  "profile_picture_url": "string",
  "event_discovery_radius_km": 20,
  "account_type": "NORMAL | INFLUENCER | BUSINESS",
  "is_public": true
}
```

---

### `PATCH /user/location`

Update the caller's stored lat/lon and geohash.

**Request:**
```json
{ "user_id": "string", "lat": 47.3769, "lon": 8.5417 }
```

---

### `POST /user/search`

Search users by username prefix.

**Request:** `{ "query": "string", "limit": 10 }`

**Response:** `{ "users": [ { ...profile } ] }`

---

### `POST /user/media/profile-upload-url`

Get a presigned S3 URL for profile picture upload.

**Request:**
```json
{
  "user_id": "string",
  "file_name": "avatar.jpg",
  "content_type": "image/jpeg",
  "file_size_bytes": 204800
}
```

**Response:** `{ "upload_url": "string", "public_url": "string" }`

---

### `POST /user/device-token`

Register an Expo push token for this user.

**Request:** `{ "user_id": "string", "token": "ExponentPushToken[...]", "platform": "ios | android" }`

---

### `POST /user/send-verification-code` — Public

Resend an email verification code.

**Request:** `{ "username": "string" }`

---

### `POST /user/verify-code` — Public

Verify an email code.

**Request:** `{ "username": "string", "code": "string" }`

**Response:** `{ "success": true }`

---

## Feed Service (`/feed`)

### `GET /feed/main`

Main feed: friends' daily posts + active events.

**Query params:** `user_id`, `limit` (default 20), `before` (ISO timestamp)

**Response:**
```json
{
  "items": [
    {
      "type": "post | event",
      "data": { ... },
      "created_at": "ISO timestamp"
    }
  ],
  "has_more": true
}
```

---

### `GET /feed/inner-circle`

Close-friends' daily posts + CLOSE_CIRCLE events.

**Query params:** `user_id`, `limit`, `before`

---

### `GET /feed/friend-circle`

Upcoming FRIEND_CIRCLE events from all friends.

**Query params:** `user_id`, `limit`

---

### `GET /feed/around`

Events within the user's discovery radius.

**Query params:** `user_id`, `lat` (optional), `lon` (optional)

Uses geohash prefix expansion. Falls back to stored location if lat/lon not provided.

---

### `GET /feed/beyond`

GLOBAL_BUBBLE events outside the user's discovery radius.

**Query params:** `user_id`, `lat` (optional), `lon` (optional)

---

### `GET /feed/search`

Search posts and events.

**Query params:** `q`, `user_id`, `limit`

---

### `POST /feed/like`

Like a daily post.

**Request:** `{ "user_id": "string", "post_id": "string" }`

---

### `POST /feed/comment`

Comment on a daily post.

**Request:**
```json
{ "user_id": "string", "post_id": "string", "content": "string" }
```

---

## Event Service (`/event`)

### `POST /event/create`

Create a new event. Automatically provisions a group chat.

**Request:**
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
  "media_url": "string"
}
```

**Response:** `{ "event_id": "string", "chat_id": "string" }`

---

### `GET /event/details`

Fetch full event details.

**Query params:** `event_id`

---

### `PATCH /event/edit`

Edit an existing event. Restricted to the creator.

**Request:** Any subset of `POST /event/create` fields.

---

### `DELETE /event/delete`

Delete an event. Restricted to the creator.

**Query params:** `event_id`, `user_id`

---

### `POST /event/rsvp`

RSVP to an event. `ATTEND` adds user to the group chat.

**Request:**
```json
{ "event_id": "string", "user_id": "string", "response": "ATTEND | DECLINE" }
```

---

### `POST /event/media/upload-url`

Get presigned S3 URL for event media.

**Request:**
```json
{ "event_id": "string", "file_name": "banner.jpg", "content_type": "image/jpeg" }
```

**Response:** `{ "upload_url": "string", "public_url": "string" }`

---

### `GET /event/global-search`

Spatial + visibility-filtered event search.

**Query params:** `lat`, `lon`, `radius_km`, `visibility` (optional), `limit`

---

## Chat Service (`/chat`)

### `POST /chat/send`

Send an encrypted message.

**Request:**
```json
{
  "chat_id": "string",
  "sender_id": "string",
  "encrypted_payload": "string",
  "recipient_ids": ["string"]
}
```

`encrypted_payload` is an opaque JSON string. The server stores it without inspection.

**Response:** `{ "message_id": "string", "created_at": "string" }`

---

### `GET /chat/history`

Fetch paginated message history.

**Query params:** `chat_id`, `limit` (default 50), `before` (ISO timestamp)

**Response:**
```json
{
  "messages": [
    {
      "message_id": "string",
      "sender_id": "string",
      "encrypted_payload": "string",
      "created_at": "string"
    }
  ],
  "has_more": true
}
```

---

### `POST /chat/media/upload-url`

Get presigned S3 URL for encrypted media upload.

**Request:**
```json
{ "chat_id": "string", "file_name": "voice.m4a", "content_type": "audio/m4a" }
```

**Response:** `{ "upload_url": "string", "public_url": "string" }`

---

## Social Service (`/social`)

### `POST /social/send-request`

Send a friend request.

**Request:** `{ "sender_id": "string", "receiver_id": "string" }`

---

### `POST /social/accept-request`

Accept a pending friend request.

**Request:** `{ "user_id": "string", "friend_id": "string" }`

---

### `POST /social/reject-request`

Reject a pending friend request.

**Request:** `{ "user_id": "string", "friend_id": "string" }`

---

### `DELETE /social/unfriend`

Remove an existing friendship.

**Request:** `{ "user_id": "string", "friend_id": "string" }`

---

### `GET /social/friends`

List all accepted friends.

**Query params:** `user_id`

**Response:** `{ "friends": [ { ...profile, "is_close_friend": bool } ] }`

---

### `GET /social/friendship-status`

Check friendship status between two users.

**Query params:** `user_id`, `friend_id`

**Response:** `{ "status": "NONE | PENDING_SENT | PENDING_RECEIVED | ACCEPTED" }`

---

### `PATCH /social/close-friendship`

Toggle close-friend status.

**Request:** `{ "user_id": "string", "friend_id": "string", "is_close": true }`

---

## Daily Post Service (`/dailypost`)

### `POST /dailypost/create`

Create a daily post. One per window (8:30 AM UTC reset). Returns `HTTP 429` if limit reached.

**Request:**
```json
{
  "user_id": "string",
  "caption": "string",
  "media_url": "string",
  "media_type": "image | video | none"
}
```

**Response:** `{ "post_id": "string", "created_at": "string" }`

---

### `GET /dailypost/feed`

Fetch posts delivered to the caller in the current window.

**Query params:** `user_id`, `limit`, `before`

---

### `POST /dailypost/share`

Share a post to specific friends.

**Request:**
```json
{ "post_id": "string", "user_id": "string", "recipient_ids": ["string"] }
```

---

### `POST /dailypost/media/upload-url`

Get presigned S3 URL for post media.

**Request:**
```json
{ "user_id": "string", "file_name": "photo.jpg", "content_type": "image/jpeg", "file_size_bytes": 512000 }
```

**Response:** `{ "upload_url": "string", "public_url": "string" }`

---

## Newsletter Service (`/newsletter`)

### `GET /newsletter/latest`

Fetch the most recent newsletter snapshot.

**Query params:** `user_id`

---

### `GET /newsletter/fetch`

Fetch a specific snapshot by ID.

**Query params:** `user_id`, `snapshot_id`

---

## Location Service (`/location`)

### `GET /location/autocomplete`

Place autocomplete (Geoapify proxy).

**Query params:** `q`, `lat` (optional), `lon` (optional), `limit` (default 5)

**Response:**
```json
{
  "results": [
    {
      "name": "string",
      "formatted_address": "string",
      "city": "string",
      "country": "string",
      "lat": 47.3769,
      "lon": 8.5417,
      "source": "geoapify"
    }
  ]
}
```

---

## BFF / Notifications

### `GET /bff/load`

Load WebSocket URL, session token, and initial notifications. Called on app launch.

**Response:**
```json
{
  "ws_url": "string",
  "session_token": "string",
  "notifications": [ { "type": "string", "reference_id": "string", "created_at": "string" } ]
}
```

### `GET /notification/list`

Fetch the notification inbox.

**Query params:** `user_id`, `limit`

---

## WebSocket API

**URL:** `ws://localhost:4510/_aws/execute-api/<id>/ws`

### Connect

After connection, immediately send:
```json
{ "action": "connect", "token": "<session_token>" }
```

This promotes the session from `PENDING` to `ACTIVE` in DynamoDB.

### Inbound message format

```json
{
  "type": "EVENT_PING | NEWSLETTER | CHAT_MESSAGE | FRIEND_REQUEST | FRIEND_ACCEPTED | EVENT_UPDATED | EVENT_CANCELLED | EVENT_RSVP",
  "reference_id": "string",
  "payload": { ... }
}
```

### Disconnect

Closing the WebSocket connection automatically marks the session as `DISCONNECTED` via the `$disconnect` Lambda.

---

## Error Responses

All services use standard HTTP status codes:

| Code | Meaning |
|---|---|
| `400` | Bad request / validation error |
| `401` | Missing or expired JWT |
| `403` | Authorisation denied (Cedar policy) |
| `404` | Resource not found |
| `429` | Rate limit exceeded (daily quota) |
| `500` | Internal server error |

Error body: `{ "detail": "human-readable message" }`
