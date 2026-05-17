# Social Service

Manages the friendship graph: sending/accepting/rejecting friend requests, listing friends, checking friendship status, and toggling the close-friend (inner-circle) relationship. Runs on port **3007**.

---

## Responsibilities

- Friend request lifecycle: send → accept/reject.
- Bidirectional friendship storage in DynamoDB (`SocialGraph` table).
- Close-friend toggle — used to control `CLOSE_CIRCLE` event and feed visibility.
- Friendship status check (used by profile screens to show the correct action button).
- Real-time notification dispatch for `FRIEND_REQUEST` and `FRIEND_ACCEPTED` events via WebSocket and Expo Push.

---

## API Endpoints

All routes require a valid Cognito `IdToken` in `Authorization: Bearer <token>`.

| Method | Path | Description |
|---|---|---|
| `POST` | `/social/send-request` | Send a friend request |
| `POST` | `/social/accept-request` | Accept a pending request |
| `POST` | `/social/reject-request` | Reject a pending request |
| `DELETE` | `/social/unfriend` | Remove an existing friendship |
| `GET` | `/social/friends` | List all friends for a user |
| `GET` | `/social/friendship-status` | Check status between two users |
| `PATCH` | `/social/close-friendship` | Toggle close-friend (inner-circle) status |
| `GET` | `/metrics` | Prometheus metrics |

### `POST /social/send-request`

```json
{ "sender_id": "string", "receiver_id": "string" }
```

Creates a `PENDING` friendship record and dispatches a `FRIEND_REQUEST` notification to the receiver (WebSocket if online, push otherwise).

### `POST /social/accept-request`

```json
{ "user_id": "string", "friend_id": "string" }
```

Transitions the friendship to `ACCEPTED` (bidirectional write). Dispatches a `FRIEND_ACCEPTED` notification to the original requester.

### `POST /social/reject-request`

```json
{ "user_id": "string", "friend_id": "string" }
```

Deletes the pending friendship record. No notification is sent.

### `DELETE /social/unfriend`

```json
{ "user_id": "string", "friend_id": "string" }
```

Removes both directional records from `SocialGraph`.

### `GET /social/friends`

Query params: `user_id=<id>`

Returns a list of friend profiles. Only returns `ACCEPTED` friendships.

### `GET /social/friendship-status`

Query params: `user_id=<id>&friend_id=<id>`

Returns one of: `NONE`, `PENDING_SENT`, `PENDING_RECEIVED`, `ACCEPTED`.

### `PATCH /social/close-friendship`

```json
{ "user_id": "string", "friend_id": "string", "is_close": true }
```

Sets the `is_close_friend` flag on the directional edge in `SocialGraph`. Only updates the requester's side — close-friend status is not automatically mirrored.

---

## DynamoDB Tables

| Table | Access Pattern |
|---|---|
| `SocialGraph` | PK `USER#<a>`, SK `FRIEND#<b>` — one item per directional edge; `status` attribute (`PENDING`/`ACCEPTED`), `is_close_friend` bool |
| `Users` | Read-only — fetch profile data to include in friends list response |
| `Connections` | Read-only — query `UserConnectionsIndex` to find active WebSocket connection ID for real-time delivery |
| `Notifications` | Write — persist notification record for inbox |

### SocialGraph edge schema

```
PK: USER#alice
SK: FRIEND#bob
status: ACCEPTED
is_close_friend: false
created_at: 2026-03-01T12:00:00Z
```

Accepting a request writes the reverse edge (`USER#bob / FRIEND#alice`) in the same transaction.

---

## Notification Dispatch

On `send-request` and `accept-request`, the service:

1. Queries `Connections` for an active WebSocket session for the recipient.
2. If found: sends a message via API Gateway Management API (`WS_EXECUTE_API_ENDPOINT`).
3. If not found: fetches the recipient's Expo push token from `Users` and sends a push notification via the Expo push service.

---

## Access Control

Cedar ABAC (Verified Permissions) is used to verify:

- A user can only send a request on their own behalf.
- A user can only accept/reject requests directed at them.
- Unfriend and close-friend toggle require the caller to be one of the two parties.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `SOCIAL_GRAPH_TABLE` | `SocialGraph` | DynamoDB friendship table |
| `USERS_TABLE` | `Users` | DynamoDB users table |
| `CONNECTIONS_TABLE` | `Connections` | WebSocket sessions table |
| `NOTIFICATIONS_TABLE` | `Notifications` | Notifications inbox table |
| `USER_SERVICE_URL` | `http://localhost:3001` | URL for cross-service user profile fetch |
| `WS_EXECUTE_API_ENDPOINT` | — | API Gateway Management API endpoint for WebSocket push |
| `DYNAMODB_ENDPOINT` | — | DynamoDB endpoint |
| `AWS_REGION` | `eu-west-3` | AWS region |

---

## Running Locally

```bash
cd microservices/social
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 3007 --reload
```

OpenAPI docs at `http://localhost:3007/docs`.
