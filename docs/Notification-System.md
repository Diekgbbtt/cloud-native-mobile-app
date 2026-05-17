# Notification System

Bubble delivers real-time notifications via WebSocket (when the app is open) and push notifications via Expo (when the app is backgrounded or closed). Both channels share the same Lambda dispatcher infrastructure.

---

## Architecture

```
Triggering event                      Delivery path
─────────────────                     ─────────────
Friend sends request     ─→           Social Service
                                         └─ API call to WS Management API
                                              (or Expo push if offline)

Event created            ─→           Event Service
                                         └─ Enqueue to SQS
                                              └─ Event Ping Dispatcher Lambda
                                                   ├─ For each friend:
                                                   │   ├─ Active WS? → WS delivery
                                                   │   └─ No WS → Expo push
                                                   └─ Write to Notifications table

8:30 AM UTC              ─→           EventBridge cron
                                         └─ Newsletter Scheduler Lambda
                                              └─ SQS fan-out
                                                   └─ Newsletter Dispatcher Lambda
                                                        ├─ Compile snapshot
                                                        ├─ Write to Newsletters table
                                                        └─ Expo push

Chat message sent        ─→           Chat Service
                                         └─ Enqueue to SQS
                                              └─ Chat Notification Lambda
                                                   ├─ WS delivery if online
                                                   └─ Expo push if offline
```

---

## Notification Types

| Type | Trigger | Toast action |
|---|---|---|
| `EVENT_PING` | Friend created an event | Fetch event details, open `EventDetailModal` |
| `EVENT_UPDATED` | Creator edited the event | Same — refresh modal |
| `EVENT_CANCELLED` | Creator deleted the event | Dismiss event |
| `EVENT_RSVP` | Someone RSVPd to your event | Open event detail |
| `NEWSLETTER` | Daily newsletter compiled | Navigate to Newsletter tab, load snapshot |
| `CHAT_MESSAGE` | New chat message | Navigate to chat (suppressed if already in that chat) |
| `FRIEND_REQUEST` | Someone sent you a request | Navigate to notifications screen |
| `FRIEND_ACCEPTED` | Someone accepted your request | Navigate to that user's profile |

---

## Lambda Functions

### `event_ping_dispatcher`

- **Trigger:** SQS (`event-notification-queue`)
- **What it does:** For each recipient in the event's friend list:
  1. Queries `Connections` GSI for an active WebSocket session ID.
  2. If found: sends the notification payload via API Gateway Management API.
  3. If not found: fetches the Expo push token from `Users` table, sends via Expo push service.
  4. Writes a notification record to `Notifications` table.

### `newsletter_scheduler`

- **Trigger:** EventBridge cron `cron(25 8 * * ? *)` (8:25 AM UTC daily)
- **What it does:** Enqueues one compilation job per active user to SQS.

### `newsletter_dispatcher`

- **Trigger:** EventBridge cron `cron(30 8 * * ? *)` (8:30 AM UTC daily) + SQS
- **What it does:** For each user:
  1. Reads daily posts delivered in the previous window.
  2. Reads events RSVPd, created, or received.
  3. Builds and writes the newsletter snapshot to `Newsletters`.
  4. Sends a `NEWSLETTER` push notification with the `snapshot_id` as `reference_id`.

### `push_receipt_checker`

- **Trigger:** EventBridge every 5 minutes
- **What it does:** Checks Expo push receipts for previously sent push notifications. Handles `DeviceNotRegistered` by cleaning up stale device tokens.

### `ws_connect` / `ws_disconnect` / `ws_default`

- **Trigger:** API Gateway WebSocket lifecycle events
- **`$connect`:** Creates a `PENDING` connection record in `Connections`. The client must send `{ action: "connect", token }` within a few seconds to activate it.
- **`$disconnect`:** Marks the connection record as `DISCONNECTED`.
- **`$default`:** Handles heartbeat pings. Returns `{ action: "pong" }` to keep the connection alive.

### `device_token_handler`

- **Trigger:** `POST /user/device-token` via API Gateway
- **What it does:** Stores the Expo push token in the `Users` table under `DEVICE_TOKEN#<platform>`.

---

## Frontend: `NotificationContext`

`app/context/NotificationContext.tsx` is mounted inside `AuthProvider` once the user is authenticated.

**On mount:**
1. Calls `GET /bff/load` to retrieve `ws_url`, `session_token`, and the initial `notifications` array.
2. Passes `ws_url` and `session_token` to `useWebSocket`.
3. Returns `notifications`, `latestWsMessage`, and the latest push notification payload via context.

---

## Frontend: `useWebSocket`

`app/_hooks/useWebSocket.ts`

- Connects to the WebSocket URL from `NotificationContext`.
- Immediately sends `{ action: "connect", token: session_token }` on open to activate the session.
- Parses inbound JSON messages and exposes `latestMessage`.
- Reconnects automatically on disconnect with exponential backoff.

---

## Frontend: `usePushNotifications`

`app/_hooks/usePushNotifications.ts`

- Requests notification permissions on first run.
- Obtains the Expo push token (`ExponentPushToken[...]`).
- Registers the token with `POST /user/device-token`.
- Permission denial is handled gracefully — no crash, null token returned.
- Requires a **physical device** for a real Expo push token. Simulators always return null.

---

## Frontend: Toast Layer

`app/context/ToastContext.tsx` renders notification toasts over all screens.

`NotificationBridge` (inside `app/(tabs)/_layout.tsx`) maps notification types to navigation actions:

- `NEWSLETTER` → navigate to Newsletter tab with `{ newsletterId, refreshNonce }`.
- `EVENT_PING` / `EVENT_UPDATED` / `EVENT_RSVP` → fetch event details, open `EventDetailModal` as a native modal.
- `CHAT_MESSAGE` → suppressed if user is already in that chat; otherwise navigates to the chat.
- All others → non-tappable info toast.

---

## DynamoDB Tables Used

| Table | Purpose |
|---|---|
| `Connections` | WebSocket session state (`PK: CONNECTION#<id>`, `SK: USER#<id>`, `status: PENDING/ACTIVE/DISCONNECTED`) |
| `Notifications` | Persistent notification inbox per user |
| `Users` | Device token lookup (`SK: DEVICE_TOKEN#<platform>`) |
| `Newsletters` | Newsletter snapshot storage |

### Connections table GSI

`UserConnectionsIndex` — GSI on `SK` (which stores `USER#<id>`) — allows querying all active connections for a user efficiently. The dispatcher checks this before attempting WebSocket delivery.

---

## Environment Variables (Lambda functions)

| Variable | Purpose |
|---|---|
| `WS_EXECUTE_API_ENDPOINT` | API Gateway Management API endpoint for WebSocket push |
| `EXPO_PUSH_URL` | `https://exp.host/--/api/v2/push/send` |
| `CONNECTIONS_TABLE` | DynamoDB connections table name |
| `NOTIFICATIONS_TABLE` | DynamoDB notifications table name |
| `USERS_TABLE` | DynamoDB users table name |
| `NEWSLETTERS_TABLE` | DynamoDB newsletters table name |
| `EVENT_NOTIFICATION_QUEUE_URL` | SQS queue for event notifications |
| `CHAT_NOTIFICATION_QUEUE_URL` | SQS queue for chat notifications |
