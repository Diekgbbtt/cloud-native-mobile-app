# Microservices Platform (LocalStack ECS Edition)

This project runs a full microservices architecture locally using LocalStack Pro ECS Fargate. All microservices are deployed and started automatically by `terraform apply` — there is no separate Docker Compose or manual container start step.

---

## Architecture Overview

Each microservice is a FastAPI app running as its own ECS Fargate task inside LocalStack:

| Service | Port | Responsibilities |
|---|---|---|
| `user` | 3001 | Registration, profile, search, presigned S3 upload URL |
| `feed` | 3002 | Main feed, search, like, comment |
| `newsletter` | 3003 | Read-only newsletter snapshots (`/latest`, `/fetch`) |
| `event` | 3004 | Create event (FRIEND_CIRCLE / CLOSE_CIRCLE / GLOBAL_BUBBLE visibility), event details, RSVP, participant list, media upload URL |
| `chat` | 3005 | Send message, chat history |
| `dailypost` | 3006 | Create daily post, fetch feed of delivered posts, share posts, media upload URL |
| `social` | 3007 | Send/accept/reject friend requests, delete friendships, fetch friends list, friendship status |
| `location` | 3008 | Geoapify-backed place autocomplete (`/location/autocomplete`) and full-detail resolve (`/location/resolve`). Cognito-protected; uses an in-process LRU cache and reads `GEOAPIFY_API_KEY` from env. |

Each service has two source files: `main.py` (FastAPI routes with an `APIRouter(prefix="/<service>")`) and `dynamo.py` (DynamoDB/S3 client setup via environment variables).

After `terraform apply`, all services are reachable at `localhost:<port>` on the host.

---

## Deployment

Microservices are deployed entirely via Terraform. See `terraform/README.md` for full instructions.

```bash
cd terraform/environments/dev
terraform init
terraform apply
```

`terraform apply` builds Docker images for all 8 services, provisions ECS task definitions and services in LocalStack, and starts the containers. LocalStack ECS emulates Fargate by running the containers directly on the host Docker daemon (mounted via `/var/run/docker.sock`).

### Image rebuild behaviour

The build step uses content-hash triggers on source files. An `external` data source additionally checks whether each Docker image is present on the host daemon at plan time — if any image is missing (e.g. after a `docker image prune`), the build provisioner is forced to re-execute on the next `terraform apply`, even if source files have not changed.

---

## Unit Testing

Tests use `moto` to mock AWS — no LocalStack required.

```bash
cd microservices/test
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Run all tests
pytest

# Run the Google auth + user service contract tests
pytest test_google_auth_lambda.py test_user_service.py -q

# Run a single service
pytest test_user_service.py
pytest test_chat_service.py

# Run the newsletter snapshot API tests
pytest test_newsletter_service.py -v

# Run a single test
pytest test_user_service.py::TestRegister::test_register_success -v
```

### Test structure

| File | Service covered |
|---|---|
| `test_user_service.py` | user |
| `test_feed_service.py` | feed |
| `test_newsletter_service.py` | newsletter snapshot API |
| `test_event_service.py` | event |
| `test_chat_service.py` | chat |
| `test_dailypost_service.py` | dailypost |
| `test_social_service.py` | social |
| `test_google_auth_lambda.py` | Google Auth Lambda (`terraform/modules/google_auth_lambda/lambda/google_auth/handler.py`) |
| `test_ws_connect_handler.py` | WebSocket connection handler Lambda (`terraform/modules/websocket_api/lambda/ws_connect_handler/handler.py`) |
| `test_notification_query_lambda.py` | Notification query Lambda (`terraform/modules/notification_lambdas/lambda/notification_query_lambda/handler.py`) |
| `test_device_token_lambda.py` | Device token Lambda (`terraform/modules/notification_lambdas/lambda/device_token_lambda/handler.py`) |
| `test_newsletter_scheduler.py` | Newsletter scheduler Lambda (`terraform/modules/notification_lambdas/lambda/newsletter_scheduler/handler.py`) |
| `test_event_ping_dispatcher.py` | Event ping dispatcher Lambda (`terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/handler.py`) |
| `test_newsletter_dispatcher.py` | Newsletter dispatcher Lambda (`terraform/modules/notification_lambdas/lambda/newsletter_dispatcher/handler.py`) |
| `test_push_receipt_checker.py` | Push receipt checker Lambda (`terraform/modules/notification_lambdas/lambda/push_receipt_checker/handler.py`) |

`conftest.py` provides `autouse` fixtures that spin up moto mocks and create all DynamoDB tables and S3 buckets before each test. Each service fixture dynamically imports the FastAPI app into the test process by manipulating `sys.path` and force-reloading modules so moto patches take effect.

`aws_mocks` now also creates the `Newsletters` table and standardizes the Events GSI name to `CreatedByTimeIndex` (`created_by` hash key, `start_time` range key) so the newsletter snapshot and event tests use the same schema the services expect.

---

#### Newsletter snapshot API tests (`test_newsletter_service.py`)

`test_newsletter_service.py` tests the FastAPI `newsletter` service (port 3003) via an in-process `TestClient`.

Run only these tests:

```bash
pytest test_newsletter_service.py -v
```

**Behaviour contracts established by the tests:**

`GET /newsletter/latest?user_id=<id>`
- When at least one snapshot exists for the user, returns HTTP 200 with the most-recent `NewsletterPayload` (sorted descending by `SK`).
- `items` and `friends_data` are identical lists; `Decimal` values are converted to Python `int`/`float`.
- **When no snapshot exists, returns HTTP 200 with an empty payload** — `newsletter_id=""`, `items=[]`, `friends_data=[]`, `metadata` with all counts zero, `date` set to today (UTC), `generated_at_utc` and `user_local_time` set to the current server time, and `user_id` echoed from the query parameter. No 404 is raised.

`GET /newsletter/fetch?user_id=<id>&newsletter_id=<id>`
- Returns HTTP 200 with the identified snapshot when it exists and the `user_id` matches the owner encoded in `newsletter_id` (`NEWSLETTER#{owner_id}#{date}`).
- Returns HTTP 403 when `user_id` does not match the encoded owner.
- Returns HTTP 404 when the `newsletter_id` format is invalid or no matching record exists (404 behaviour is preserved for `/fetch`; only `/latest` was changed).
- Returns HTTP 404 for malformed `newsletter_id` strings that do not start with `NEWSLETTER#` or do not contain a valid date segment.

`GET /newsletter/daily` — removed; returns HTTP 404 (route does not exist).

---

#### Google Auth Lambda tests

`test_google_auth_lambda.py` tests the Lambda directly (not via FastAPI). It:
- Adds `terraform/modules/google_auth_lambda/lambda/google_auth/` to `sys.path` and reloads `handler.py` inside the moto context so module-level boto3 clients bind to the mock.
- Creates a moto-backed Cognito user pool + client per test via a `handler` fixture.
- Includes a `make_google_jwt()` helper that generates dev-bypass-compatible JWTs for edge-case scenarios. Accepts `given_name` and `family_name` kwargs (defaults: `"Test"` / `"User"`).
- Requires `joserfc` (added to `requirements.txt`) for moto's Cognito IDP mock to function.

Run only the Lambda tests:

```bash
pytest test_google_auth_lambda.py -v
```

**Behaviour contracts established by the tests:**
- `POST /auth/google` with a missing or empty `idToken` returns HTTP 400.
- `POST /auth/google` accepts `idToken` plus optional `location_lat` / `location_lon`; no Google access token is part of the contract.
- `body: null` (API Gateway passes null when no body is sent) returns HTTP 400, not 500 (bug fixed in handler).
- Tokens with an invalid issuer, expired `exp`, `email_verified: false`, or missing `email` return HTTP 401.
- Both `https://accounts.google.com` and `accounts.google.com` are valid issuers.
- On first login, a **DISABLED stub** is written to DynamoDB at `PK=USER#{google_sub}`, `SK=PROFILE`:
  - `status` is set to `"DISABLED"` (user must complete onboarding before accessing the app).
  - `ttl` is set to `int(time.time()) + 3600` (stub expires in 1 hour if onboarding is abandoned).
  - `profile_picture_url` is **not stored** in DynamoDB; it is sourced from the Google token at every sign-in and returned in the response JSON only.
  - `first_name` / `last_name` are extracted from `given_name` / `family_name` in the JWT; absent fields default to `""`.
  - `location_lat` / `location_lon` are read from the POST body (as Decimals); absent fields default to `Decimal("0")`.
- On subsequent logins with a **DISABLED** profile, the handler returns `is_new_user=True` and leaves the stub untouched (no overwrite, ttl preserved).
- On subsequent logins with an **ENABLED** profile, the handler returns `is_new_user=False`.
- On subsequent logins, the profile is not duplicated; only Cognito password is rotated.
- Success response shape: `AccessToken`, `IdToken`, `RefreshToken`, `ExpiresIn`, `TokenType`, `user_id`, `email`, `first_name`, `last_name`, `profile_picture_url`, `is_new_user`.

#### User service registration tests (`test_user_service.py` — `TestRegisterNewFields`)

`RegisterRequest` now accepts two optional fields with defaults:

| Field | Type | Default | Behaviour |
|---|---|---|---|
| `first_name` | `str` | `""` | Stored in DynamoDB and returned from `GET /user/profile` |
| `last_name` | `str` | `""` | Stored in DynamoDB and returned from `GET /user/profile` |

**Behaviour contracts established by the tests:**
- Supplying `first_name`/`last_name` on registration persists both values and returns them from `GET /user/profile`.
- Omitting `first_name`/`last_name` stores empty strings (not absent keys).
- `is_verified` is no longer part of the registration schema or response payload.
- The `phone` field is no longer part of the registration payload or response payload.
- The optional registration fields round-trip correctly.
- All existing registration tests continue to pass (backward-compatible defaults).

#### Event service ping tests (`test_event_service.py` — `TestPingCreate`)

`POST /event/global` creates an event and publishes an SQS notification after a successful DynamoDB write. SPONTANEOUS events trigger push notifications; LONG_PLAN events do not.
`POST /event/ping` is the active event creation endpoint. It generates a UUID `event_id` server-side, persists the event, and publishes a notification to SQS.

**Request body fields (`PingCreateRequest`):**

| Field | Type | Required | Notes |
|---|---|---|---|
| `event_id` | `str` | yes | Unique event identifier |
| `visibility` | `str` | no | `"FRIEND_CIRCLE"` (default), `"CLOSE_CIRCLE"`, or `"GLOBAL_BUBBLE"` |
| `user_id` | `str` | yes | ID of the user creating the event; stored as `created_by` in DynamoDB |
| `title` | `str` | yes | Maximum 50 characters |
| `description` | `str \| null` | no | Maximum 50 words |
| `location` | `str` | yes | Human-readable location string |
| `start_time` | `str` | yes | ISO 8601 timestamp |
| `event_type` | `str` | yes | `"SPONTANEOUS"` or `"LONG_PLAN"` |

**Visibility behaviour:**
- `FRIEND_CIRCLE` — visible to all friends of the creator.
- `CLOSE_CIRCLE` — intended for close friends only; currently hidden from all non-creator feeds until the close-friends feature is implemented.
- `GLOBAL_BUBBLE` — visible to friends and on the Discovery tab; restricted to Business and Influencer accounts.

**Behaviour contracts established by the tests:**
- `creator_user_id` is a required field; omitting it yields HTTP 422.
- `creator_id` is persisted on the DynamoDB item (`PK=EVENT#{event_id}`, `SK=METADATA`) and returned in the response.
- After a successful PutItem for SPONTANEOUS events, a JSON message `{"event_id": ..., "creator_user_id": ...}` is published to the SQS queue at `EVENTS_NOTIFICATION_QUEUE_URL`.
- LONG_PLAN events are stored but no SQS message is sent (no push notification).
- `user_id`, `title`, `location`, `start_time`, and `event_type` are required; omitting any yields HTTP 422.
- Title > 50 characters returns HTTP 400; description > 50 words returns HTTP 400.
- A UUID `event_id` is generated server-side and returned in the response alongside `PK=EVENT#{event_id}` and `SK=METADATA`.
- `created_by` in the DynamoDB item equals `req.user_id` (not a missing field).
- After a successful PutItem, a JSON message `{"event_id": <generated_uuid>, "creator_user_id": <req.user_id>}` is published to the SQS queue at `EVENTS_NOTIFICATION_QUEUE_URL`. The `event_id` in the SQS message matches the value returned in the HTTP response.
- SQS publish failures are caught and logged; the HTTP response is always 200 when DynamoDB write succeeds.
- No `INVITE#` records are created — invitation management has been removed.

**Bug fixed (2026-04-26):** The SQS publish previously referenced `req.event_id` and `req.creator_user_id`, which are not fields on `PingCreateRequest`. This caused a silent `AttributeError` on every call, meaning no event notifications were ever dispatched. The fix changes the message body to use the locally-generated `event_id` variable and `req.user_id`.

**conftest.py setup:**
- `aws_mocks` fixture creates the `Events` table with `CreatedByTimeIndex` GSI (hash=`created_by`, range=`start_time`) and `EventScopeStartIndex` GSI; `Users` table with `SKIndex` GSI; SQS queues `newsletter-queue` and `events-notification-queue` with their URLs injected into `EVENTS_NOTIFICATION_QUEUE_URL` and `NEWSLETTER_QUEUE_URL`.

---

#### User service complete-registration tests (`test_user_service.py` — `TestCompleteRegistration`)

`POST /user/complete-registration` transitions a DISABLED user stub (created by Google SSO on first login) to ENABLED after the user completes the onboarding flow.

**Request body fields:**

| Field | Type | Required | Notes |
|---|---|---|---|
| `user_id` | `str` | yes | Must match an existing `USER#{user_id}` / `PROFILE` item |
| `username` | `str` | yes | 3–30 chars (enforced in robust implementation) |
| `account_type` | `"NORMAL"` \| `"INFLUENCER"` \| `"BUSINESS"` | yes | |
| `visibility` | `"private"` \| `"public"` | yes | |
| `location_lat` | `float` | yes | |
| `location_lon` | `float` | yes | |
| `profile_picture_url` | `str` \| `null` | no | Stored only if provided |

**Behaviour contracts established by the tests:**
- If the DynamoDB item does not exist → HTTP 404.
- If the item exists and `status == "ENABLED"` → HTTP 409 (idempotency guard).
- If the item exists and `status == "DISABLED"` → updates `status`, `username`, `account_type`, `visibility`, `location_lat`, `location_lon`; removes `ttl`; returns the updated profile with HTTP 200.
- `profile_picture_url` is written to DynamoDB only when it is explicitly provided in the request payload; omitting it leaves the field absent (no null injection).

---

#### WebSocket connection handler Lambda tests (`test_ws_connect_handler.py`)

`test_ws_connect_handler.py` tests the Lambda at `terraform/modules/websocket_api/lambda/ws_connect_handler/handler.py` directly (not via FastAPI). It:
- Adds the handler directory to `sys.path` and reloads `handler.py` inside the moto context so module-level boto3 clients bind to the mock.
- Uses the `Connections` table already created by `conftest.py`'s `aws_mocks` fixture (PK/SK + `UserConnectionsIndex` GSI).

Run only these Lambda tests:

```bash
pytest test_ws_connect_handler.py -v
pytest test_notification_query_lambda.py -v
```

**Behaviour contracts established by the tests:**

`$connect` route (`_handle_connect`):
- Missing or empty `token` query parameter → HTTP 401 `"Missing token"`.
- Token with no matching `SESSION#<token>` record → HTTP 401 `"Invalid or expired token"`.
- Token with `status != "PENDING"` (e.g. already `"ACTIVE"`) → HTTP 401 `"Token already used"`.
- Token with `ttl` in the past → HTTP 401 `"Token expired"`.
- Valid `PENDING` token with future TTL → HTTP 200; a `CONNECTION#{connection_id}` / `{SK}` record is written with `status="ACTIVE"` and `ttl ~= now+1800`; the `SESSION#<token>` record is deleted.

`$disconnect` route (`_handle_disconnect`):
- Known connection → all `CONNECTION#<connection_id>` records deleted; HTTP 200.
- Unknown connection (no records) → HTTP 200 (idempotent, no error).

`$default` route (`_handle_heartbeat`):
- Known connection → `ttl` updated to `now+1800`; HTTP 200.

---

#### Notification query Lambda tests (`test_notification_query_lambda.py`)

`test_notification_query_lambda.py` tests the Lambda at `terraform/modules/notification_lambdas/lambda/notification_query_lambda/handler.py` directly (not via FastAPI). It handles both `GET /bff/load` and `GET /notification/list` REST routes.

Run only the Lambda tests:

```bash
pytest test_notification_query_lambda.py -v
```

**Behaviour contracts established by the tests:**

- `user_id` is extracted from `event["requestContext"]["authorizer"]["claims"]["sub"]`; missing or empty sub defaults to `""` (graceful, returns HTTP 200).
- A completely absent `requestContext` key also returns HTTP 200 (all `.get()` calls are safe).
- Each invocation writes one `SESSION#{uuid}` / `USER#{user_id}` record to the Connections table with `status="PENDING"` and `ttl = now + 60`.
- TTL is within `[now+55, now+65]` (60-second window tested).
- Each invocation generates a distinct UUID session token (no collisions between calls for the same user).
- The Notifications table is queried by `PK = USER#{user_id}`; the full items list is returned verbatim.
- If no notifications exist for the user, `notifications` is `[]`.
- Notifications for one user are never returned to a different user.
- Response shape: `{"ws_url": str, "session_token": str, "notifications": list}`.
- Response always includes `Content-Type: application/json` header.
- `WS_URL` env var is passed through as `ws_url` in the response body.

---

#### Device token Lambda tests (`test_device_token_lambda.py`)

`test_device_token_lambda.py` tests the Lambda at `terraform/modules/notification_lambdas/lambda/device_token_lambda/handler.py` directly (not via FastAPI). It stores an Expo push token for a user/platform pair in the Users DynamoDB table.

Run only the Lambda tests:

```bash
pytest test_device_token_lambda.py -v
```

**Behaviour contracts established by the tests:**

- `user_id` is extracted from `event["requestContext"]["authorizer"]["claims"]["sub"]`.
- Both `expo_token` and `platform` are required; omitting either returns HTTP 400.
- `platform` must be exactly `"ios"` or `"android"`; any other value (e.g. `"web"`) returns HTTP 400 with `"platform must be ios or android"` in the error message.
- A malformed JSON body returns HTTP 400 `"Invalid JSON"` (not a 500).
- A `null`/`None` body is treated the same as an empty body and returns HTTP 400 (missing required fields).
- Successful registration writes `PK=USER#{user_id}`, `SK=DEVICE_TOKEN#{platform}`, `expo_token`, and `registered_at` (ISO 8601 UTC, ending in `Z`) to the Users table and returns HTTP 200 `{"ok": true}`.
- A second registration for the same user/platform pair overwrites the existing record (upsert via `put_item`).

---

#### Event ping dispatcher Lambda tests (`test_event_ping_dispatcher.py`)

`test_event_ping_dispatcher.py` tests the Lambda at `terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/handler.py` directly (not via FastAPI). It is SQS-triggered and fans out EVENT_PING notifications to a creator's friends via WebSocket or Expo push.

Run only the Lambda tests:

```bash
pytest test_event_ping_dispatcher.py -v
```

**Behaviour contracts established by the tests:**

- An empty `Records` list returns `{"statusCode": 200}` immediately (no-op).
- Each SQS record body must be valid JSON with at least `event_id`; malformed JSON or missing `event_id` is silently skipped — the handler never crashes.
- If `target_friend_id` is present in the body, dispatch goes only to that user (social-graph query is bypassed entirely).
- If only `creator_user_id` is present, the SocialGraph table is queried (`PK=USER#{creator_user_id}`, `FilterExpression status=FRIENDS`); only items with `status="FRIENDS"` are included — `PENDING` or other statuses are excluded.
- Per-friend dispatch: first checks the Connections table via `UserConnectionsIndex` GSI (`SK=USER#{friend_id}`, `status=ACTIVE`). If an active connection exists, `PostToConnection` is called (first connection ID used). A `GoneException` (410) from API Gateway Management is silently swallowed.
- If no active WebSocket connection exists, the Users table is checked for `PK=USER#{friend_id}`, `SK=DEVICE_TOKEN#ios`. If an Expo token is found, a push is sent via `https://exp.host/--/api/v2/push/send`; the returned `data.id` is stored as `receipt_id`.
- A Notification record is always written regardless of delivery path: `PK=USER#{friend_id}`, `SK=NOTIF#{ts_ms}`, `type=EVENT_PING`, `reference_id=event_id`. `receipt_id` and `delivery_verified=False` are added only when a push ticket was obtained.
- If no WebSocket connection and no device token are found, the notification record is still written (without `receipt_id`).
- A per-friend exception (e.g. Expo API down) must not abort fan-out for remaining friends — each friend dispatch is independently wrapped in try/except.
- The handler always returns `{"statusCode": 200}`.
- `_creds_kw` must not contain `endpoint_url` — `_post_to_connection` passes `endpoint_url=_WS_EXECUTE_API_ENDPOINT` as a named arg; a duplicate kwarg would silently drop all NOTIF# writes (regression guard: `test_creds_kw_excludes_endpoint_url`).

---

#### Newsletter dispatcher Lambda tests (`test_newsletter_dispatcher.py`)

`test_newsletter_dispatcher.py` tests the Lambda at `terraform/modules/notification_lambdas/lambda/newsletter_dispatcher/handler.py` directly (not via FastAPI). It is triggered by EventBridge at 8:30am UTC daily and drains the newsletter SQS queue.

Run only the Lambda tests:

```bash
pytest test_newsletter_dispatcher.py -v
```

**Behaviour contracts established by the tests:**

- An empty queue returns `{"statusCode": 200}` immediately (no-op).
- The queue is fully drained in a loop: `receive_message` is called repeatedly until `Messages` is `[]`.
- For each message, the body is parsed as JSON. `user_id` and `newsletter_id` are expected fields.
- **WebSocket delivery**: `Connections` table is queried via `UserConnectionsIndex` GSI (`SK=USER#{user_id}`, `FilterExpression status=ACTIVE`). If at least one active connection exists, `_post_to_connection` is called with the first connection ID.
- **Expo push fallback**: If no active WebSocket connection is found, the `Users` table is checked for `PK=USER#{user_id}`, `SK=DEVICE_TOKEN#ios`. If an Expo token is found, a push is sent; the returned ticket ID is stored as `receipt_id`.
- A `GoneException` (410) from `_post_to_connection` is swallowed gracefully — does not abort dispatch.
- If `_send_push` raises any exception, the error is silently caught; the notification is still written without `receipt_id`.
- A Notification record is always written regardless of delivery outcome: `PK=USER#{user_id}`, `SK=NOTIF#{ts_ms}`, `type=NEWSLETTER`, `reference_id=newsletter_id`. `receipt_id` and `delivery_verified=False` are added only when a push ticket was obtained.
- A malformed JSON body is silently skipped but the message is still deleted from the queue.
- A message with a missing `user_id` key is silently skipped; remaining messages in the same batch continue to be processed.
- Missing `newsletter_id` or `user_id` values are skipped safely and still deleted from the queue.
- Per-message exceptions must not abort processing of subsequent messages in the batch.
- The handler always returns `{"statusCode": 200}`.

---

#### Push receipt checker Lambda tests (`test_push_receipt_checker.py`)

`test_push_receipt_checker.py` tests the Lambda at `terraform/modules/notification_lambdas/lambda/push_receipt_checker/handler.py` directly (not via FastAPI). It is triggered by EventBridge on a 5-minute schedule and verifies Expo push delivery receipts.

Run only the Lambda tests:

```bash
pytest test_push_receipt_checker.py -v
```

**Behaviour contracts established by the tests:**

- If the Notifications table has no items with `receipt_id` set or all items already have `delivery_verified=True`, the handler returns `{"statusCode": 200}` immediately without calling the Expo API.
- Items where `delivery_verified=True` are excluded from the pending scan — the Expo API is never called for already-verified receipts.
- For `"ok"` receipts returned by Expo: the corresponding Notifications item is updated with `delivery_verified=True`.
- For `"error"` receipts returned by Expo: a re-enqueue message `{"event_id": item.reference_id, "target_friend_id": <user_id>}` is sent to `EVENTS_QUEUE_URL`; the user_id is the `PK` with the `USER#` prefix stripped.
- Receipt IDs returned by Expo that do not correspond to any pending item are silently skipped — no crash, returns `{"statusCode": 200}`.
- If the Expo HTTP call raises any exception (network error, timeout, etc.), the handler returns `{"statusCode": 500}`.
- Mixed batches (some `"ok"`, some `"error"`) are handled correctly: ok receipts are marked verified and error receipts are re-enqueued in the same invocation.
- `EVENTS_QUEUE_URL` env var controls the SQS queue used for re-enqueueing failures (mapped to `events-notification-queue` in the test environment).

---

#### Newsletter scheduler Lambda tests (`test_newsletter_scheduler.py`)

`test_newsletter_scheduler.py` tests the Lambda at `terraform/modules/notification_lambdas/lambda/newsletter_scheduler/handler.py` directly (not via FastAPI). It is triggered by an EventBridge cron at 8:25am UTC daily.

Run only the Lambda tests:

```bash
pytest test_newsletter_scheduler.py -v
```

**Behaviour contracts established by the tests:**

- All users are enumerated from the Users table via the `SKIndex` GSI and `SK="PROFILE"`.
- Accepted friendships are resolved from `SocialGraph` items with `status="FRIENDS"`.
- For each friend, the scheduler queries `DailyPosts` for the latest 24-hour post and `Events` via `CreatedByTimeIndex` for recent events.
- **Event selection is by `created_at`, not `start_time`**: `_recent_events()` queries the `CreatedByTimeIndex` GSI by `created_by` only (no range key filter on `start_time`) and applies a `FilterExpression` on the `created_at` attribute. Consequently:
  - An event whose `start_time` is outside the 24h window but `created_at` is inside the window IS included.
  - An event whose `start_time` is inside the 24h window but `created_at` is outside the window is NOT included.
  - Events with a missing or empty-string `created_at` are excluded (the `FilterExpression` on `created_at` naturally excludes them via DynamoDB's `between` semantics).
- The `_seed_event` test helper accepts an optional `created_at` keyword argument so tests can set `start_time` and `created_at` independently to verify the correct filter.
- If a user has no recent friend activity, no snapshot is persisted and no queue message is sent.
- If at least one friend has activity, exactly one snapshot is written to `Newsletters` and one SQS message is sent to `NEWSLETTER_QUEUE_URL` per user.
- The persisted snapshot stores `newsletter_id`, `items`, `friends_data`, `metadata`, and `expires_at`.
- The SQS message body is valid JSON with shape `{"user_id": str, "newsletter_id": str}`.
- The handler always returns `{"statusCode": 200}`.

---

## Geo-location system

### Place data model on events
Events created via `POST /event/ping` (and `/event/global`) accept a structured `place` plus top-level `location_lat` / `location_lon`. The legacy `radius` and free-text `location` field are gone.

```jsonc
{
  "place": {
    "name": "ETH Zurich",
    "formatted_address": "ETH Zurich, Ramistrasse 101, 8092 Zurich",
    "city": "Zurich",
    "country": "Switzerland",
    "source": "geoapify"          // "geoapify" | "manual"
  },
  "location_lat": 47.3769,
  "location_lon": 8.5417,
  "geohash5": "u0qjd"              // computed server-side via pygeohash
}
```

The event service computes `geohash5` (precision-5 geohash, ~5 km cell) on every create/update. The shared helpers live in `microservices/_shared/geohash_utils.py` and are bundled into the `event` and `feed` Docker images via a `microservices/`-wide build context.

### `PATCH /user/location` (`user` service)
The frontend (`LocationContext`) calls this endpoint on app foreground, every 5 minutes, and on significant-movement watcher emissions. Body: `{ "lat": <float>, "lon": <float>, "captured_at": <ISO8601> }`. Persists `location_lat`, `location_lon`, `location_updated_at` on `Users.PROFILE`. Treated as stale after 24 hours.

### Distance gate on friend feed and event pings
- `GET /event/friends-events` (event service) applies a Haversine distance gate to non-close friends' SPONTANEOUS events. Close friends always see; LONG_PLAN events bypass the gate. If the caller's `location_updated_at` is missing or older than 24 h, the filter degrades open (returns everything, preserving legacy behaviour).
- The `event_ping_dispatcher` Lambda (`terraform/modules/notification_lambdas/lambda/event_ping_dispatcher`) applies the same staleness/distance check before pushing or dispatching a WS notification. Stale or far friends are silently skipped.

### End-to-end test
`microservices/test/e2e_geo_location.py` runs against a live LocalStack deployment. It reads runtime IDs from `terraform output`, logs in as the seeded test user, and exercises every endpoint of the system (autocomplete, PATCH location, event create with place, friend-feed inclusion, far-friend filtering, LONG_PLAN bypass, stale-location degrade-open).
