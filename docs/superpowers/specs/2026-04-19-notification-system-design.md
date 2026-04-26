# Notification System Design Specification
**Date**: 2026-04-19
**Status**: Approved for implementation planning

---

## 1. Overview

This document specifies the design of the Bubble in-app notification system. The system supports two notification patterns:

- **Scheduled newsletter notifications** (8:30am daily): aggregated summaries of friends' events from the past day, dispatched in batch
- **Live event pings** (real-time): instant delivery when a friend creates a new event

Notifications are delivered via WebSocket (foreground, in-app) with Expo Push API as a fallback for backgrounded users. The Notifications DynamoDB table serves as the durable persistence layer and is queried on UI load for recovery from delivery failures.

The architecture follows the **AWS Backend-for-Frontend (BFF) pattern**: API Gateway is the central hub, a dedicated BFF Lambda handles all client-facing session initialisation and notification retrieval, and dispatcher Lambdas push to clients without polling.

---

## 2. Assumed System Context

This system is built on top of the existing Bubble infrastructure. The following are assumed true and must not be broken:

- **API Gateway REST v1** (`aws_api_gateway_rest_api`) serves all existing application routes (`/user`, `/feed`, `/event`, `/newsletter`, `/chat`, `/dailypost`, `/social`). It is not modified. All existing Cognito authoriser enforcement, HTTP_PROXY integrations, and route contracts remain intact.
- **ECS microservices** (user :3001, feed :3002, newsletter :3003, event :3004, chat :3005, dailypost :3006, social :3007) are deployed as Docker containers in LocalStack, accessed via `host.docker.internal:<port>`.
- **DynamoDB** uses a composite PK/SK single-table design. Existing tables: Users, SocialGraph, Events, Content, Chat, DailyPosts, Notifications.
- **Cognito** is the identity provider. All protected REST routes require `Authorization: Bearer <access_token>`. The Cognito authoriser is shared and cannot be repurposed for WebSocket routes.
- **LocalStack Pro** is the runtime target. There is no live AWS deployment. `terraform apply` always re-seeds all DynamoDB tables and Cognito users.
- **`null_resource.serialization_barrier`** in `dev/main.tf` serialises all provisioners. New modules with provisioners must declare a dependency on it.
- **Terraform provider endpoints** are explicit. Every new AWS service must be added to the `endpoints {}` block in `dev/main.tf` pointing to `http://localhost:4566`.

---

## 3. Application Dependencies

The following dependencies are required for this feature and must be satisfied at implementation time:

| Dependency | Description | Owner |
|---|---|---|
| `created_by` in `POST /event/ping` | Request model must be extended; stored in Events table; published in SQS message | event microservice |
| `CreatedByTimeIndex` GSI on Events table | Enables newsletter_scheduler to query events by `created_by` within a 24 h window | dynamodb module |
| `SKIndex` GSI on Users table | Enables newsletter_scheduler to enumerate all users by querying `SK = "PROFILE"` without a full table scan | dynamodb module |
| Connections DynamoDB table | New table for WebSocket session registry | dynamodb module |
| `DEVICE_TOKEN#{platform}` item pattern in Users table | Stores Expo push token per user per platform | device_token_lambda |
| `receipt_id` attribute in Notifications table | Enables push_receipt_checker to verify Expo delivery tickets | notification_lambdas module |
| `EXPO_PUBLIC_WS_URL` in frontend `.env.local` | WebSocket endpoint URL synced from Terraform output | sync-frontend-env.sh |
| `EXPO_PUBLIC_BFF_LOAD_URL` in frontend `.env.local` | BFF UI load endpoint URL synced from Terraform output | sync-frontend-env.sh |
| Expo push notification permission | App must call `requestPermissionsAsync()` and register token on startup | frontend (app/) |
| Physical iOS device or Android emulator | iOS Simulator cannot receive APNs push notifications | dev environment |
| Provider endpoints: `apigatewayv2`, `sqs`, `events`, `execute-api` | Missing from `dev/main.tf` provider block | terraform/environments/dev/main.tf |

---

## 4. Architecture

### 4.1 Full System Diagram

```mermaid
flowchart TD
    subgraph CLIENT[Expo App]
        UI[UI Load]
        WSC[WebSocket Client]
        PUSH[expo-notifications]
    end

    subgraph REST_GW[API Gateway REST v1 — existing, unchanged]
        BFF[GET /bff/load\nnotification_query_lambda]
        DTR[POST /user/device-token\ndevice_token_lambda]
        NL[GET /notification/list\nnotification_query_lambda]
        EVT_R[POST /event/create\nevent service :3004]
    end

    subgraph WS_GW[API Gateway v2 WebSocket — new]
        CONN[$connect / $disconnect\nws_connect_handler]
        HB[$default — heartbeat\nws_connect_handler]
    end

    subgraph SCHED[EventBridge Schedules]
        E1[cron 8:25am → newsletter_scheduler]
        E2[cron 8:30am → newsletter_dispatcher]
        E3[cron every 5min → push_receipt_checker]
    end

    subgraph QUEUES[SQS — MessageRetentionPeriod 1 day]
        NQ[newsletter-queue]
        EQ[events-notification-queue]
    end

    subgraph LAMBDAS[Lambdas]
        NQL[notification_query_lambda]
        DTL[device_token_lambda]
        WSH[ws_connect_handler]
        NS[newsletter_scheduler]
        ND[newsletter_dispatcher]
        EPD[event_ping_dispatcher]
        PRC[push_receipt_checker]
    end

    subgraph DDB[DynamoDB]
        CONNS[(Connections\nSESSION/CONNECTION lifecycle)]
        NOTIF[(Notifications\nreference_id · receipt_id)]
        USERS[(Users\nDEVICE_TOKEN · NEWSLETTER_SELECTION)]
        SOCIAL[(SocialGraph)]
        EVENTS[(Events\nCreatorTimeIndex GSI)]
    end

    EPS[Expo Push Service\nexp.host]
    APNS[APNs / FCM]

    UI -->|Cognito-auth| BFF --> NQL
    NQL -->|write PENDING session token| CONNS
    NQL -->|query unread notifications| NOTIF
    NQL -->|return ws_url + session_token + notifications| UI

    UI -->|GET /notification/list| NL --> NQL

    WSC -->|wss?token=session_token| CONN --> WSH
    WSH -->|validate PENDING → write ACTIVE + connection_id| CONNS
    WSH -->|delete PENDING record| CONNS
    WSC -->|heartbeat message| HB --> WSH
    WSH -->|extend ttl| CONNS

    PUSH -->|register token| DTR --> DTL --> USERS

    EVT_R -->|write event + creator_id| EVENTS
    EVT_R -->|publish {event_id, creator_user_id}| EQ

    E1 --> NS
    NS -->|query NEWSLETTER_SELECTION via SKIndex| USERS
    NS -->|query CreatorTimeIndex for each friend| EVENTS
    NS -->|push newsletter items — TTL 1 day| NQ

    E2 --> ND
    ND -->|drain newsletter-queue| NQ
    EQ -->|event source mapping| EPD

    ND & EPD -->|query friends| SOCIAL
    ND & EPD -->|query ACTIVE connections via UserConnectionsIndex| CONNS
    ND & EPD -->|PostToConnection| WS_GW
    ND & EPD -->|fallback: query DEVICE_TOKEN| USERS
    ND & EPD -->|fallback: POST /push/send| EPS
    ND & EPD -->|write Notification + receipt_id| NOTIF

    EPS --> APNS --> CLIENT

    E3 --> PRC
    PRC -->|GET /push/getReceipts| EPS
    PRC -->|re-enqueue failed| EQ
```

---

### 4.2 Lambda Responsibility Map

Each Lambda has one clearly bounded responsibility. No Lambda owns two flows.

| Lambda | Trigger | Responsibility | Key IAM permissions |
|---|---|---|---|
| `notification_query_lambda` | `GET /bff/load` and `GET /notification/list` (REST, Cognito) | Issues WS session token; writes PENDING Connections record; queries Notifications table on load | `Connections:PutItem`, `Notifications:Query` |
| `device_token_lambda` | `POST /user/device-token` (REST, Cognito) | Stores or updates Expo push token per user per platform | `Users:PutItem` |
| `ws_connect_handler` | `$connect`, `$disconnect`, `$default` (WebSocket) | Two-phase Connections record lifecycle; heartbeat TTL extension; stale record cleanup on 410 | `Connections:PutItem`, `Connections:DeleteItem`, `Connections:UpdateItem` |
| `newsletter_scheduler` | EventBridge 8:25am | Enumerates all users via SKIndex (SK=PROFILE); fetches friends' posts and events in past-24 h window; pushes `{user_id, newsletter_id}` to SQS | `Users:Query(SKIndex)`, `SocialGraph:Query`, `Events:Query(CreatedByTimeIndex)`, `newsletter-queue:SendMessage` |
| `newsletter_dispatcher` | EventBridge 8:30am | Drains newsletter-queue; for each item resolves target user's connections or push token; dispatches via WebSocket or Expo Push; writes Notification record | `newsletter-queue:Receive/Delete`, `Connections:Query(UserConnectionsIndex)`, `Users:GetItem`, `Notifications:PutItem`, `execute-api:ManageConnections` |
| `event_ping_dispatcher` | SQS event source (`events-notification-queue`) | Resolves creator's friends from SocialGraph; for each friend dispatches via WebSocket or Expo Push fallback; writes Notification record | `SocialGraph:Query`, `Connections:Query(UserConnectionsIndex)`, `Users:GetItem`, `Notifications:PutItem`, `execute-api:ManageConnections` |
| `push_receipt_checker` | EventBridge every 5min | Queries pending receipt_ids from Notifications; checks Expo receipt API; re-enqueues failures to events-notification-queue | `Notifications:Query`, `events-notification-queue:SendMessage` |

---

### 4.3 WebSocket Session Lifecycle

The WebSocket session uses a two-phase Connections table record to cleanly separate pre-connection token issuance from active connection state.

```
Phase 1 — Token issuance (notification_query_lambda on GET /bff/load):
  PK = SESSION#{uuid_token}
  SK = USER#{user_id}
  status = PENDING
  ttl = now + 60s           ← DynamoDB TTL auto-expires unconnected tokens

Phase 2 — $connect (ws_connect_handler validates and replaces):
  PK = CONNECTION#{api_gw_connection_id}
  SK = USER#{user_id}
  status = ACTIVE
  ttl = now + 30min
  ← Phase 1 PENDING record deleted

Heartbeat ($default route, ws_connect_handler):
  UpdateItem PK=CONNECTION#{connection_id} → ttl = now + 30min

$disconnect or GoneException (410) from PostToConnection:
  DeleteItem PK=CONNECTION#{connection_id}
```

**UserConnectionsIndex GSI** (hash=SK): enables dispatchers to query all ACTIVE connections for a given `user_id`.

---

### 4.4 SQS Queue Configuration

Both queues have `MessageRetentionPeriod = 86400s (1 day)`. Messages not consumed within 24 hours are dropped. This prevents stale notifications — events or newsletters from the previous day — from being dispatched to users who were offline, which would deliver outdated content when they reconnect.

| Queue | Producer | Consumer | Retention |
|---|---|---|---|
| `newsletter-queue` | newsletter_scheduler | newsletter_dispatcher | 1 day |
| `events-notification-queue` | event microservice, push_receipt_checker (retries) | event_ping_dispatcher | 1 day |

---

## 5. Data Model Changes

### New Table: Connections

```
PK = SESSION#{token}  or  CONNECTION#{connection_id}
SK = USER#{user_id}
status: PENDING | ACTIVE
ttl: epoch timestamp
connection_id: string (added at $connect time, absent on PENDING records)
```

GSI `UserConnectionsIndex`: hash=SK, projection=ALL. Enables dispatcher fan-out query by user_id.

### Modified: Events Table

Event items use `created_by` (string) as the creator field — not `creator_id`. New GSI `CreatedByTimeIndex`: hash=`created_by`, range=`start_time`, projection=ALL. Required for newsletter_scheduler to query events by creator within a 24 h window.

### Modified: Users Table

New GSI `SKIndex`: hash=SK, projection=ALL. Used by newsletter_scheduler to enumerate all users by querying `SK = "PROFILE"` — not `NEWSLETTER_SELECTION`. All active user profiles are included in newsletter compilation; there is no separate subscription item.

New item pattern for device tokens:
```
PK = USER#{user_id}
SK = DEVICE_TOKEN#{platform}    ← platform: "ios" | "android"
expo_token: string
registered_at: ISO timestamp
```

### Modified: Notifications Table

New attribute `receipt_id` (string, nullable). Set by dispatchers when push is used. Read by push_receipt_checker for delivery verification.

---

## 6. Terraform Module Structure

```
terraform/
  modules/
    websocket_api/                      ← new module
      aws_apigatewayv2_api              protocol_type=WEBSOCKET
      aws_apigatewayv2_stage            auto_deploy=true, stage_name=ws
      aws_apigatewayv2_route ×3         $connect, $disconnect, $default
      aws_apigatewayv2_integration      AWS_PROXY → ws_connect_handler
      aws_lambda_function               ws_connect_handler (python3.11)
      aws_iam_role + inline_policy      Connections PutItem/DeleteItem/UpdateItem
      aws_lambda_permission             API GW v2 → Lambda invocation
      output: websocket_api_endpoint    wss:// URL

    notification_lambdas/               ← new module
      aws_sqs_queue ×2                  newsletter-queue, events-notification-queue
                                        MessageRetentionPeriod=86400
      aws_lambda_function ×5            notification_query_lambda,
                                        device_token_lambda,
                                        newsletter_scheduler,
                                        newsletter_dispatcher,
                                        event_ping_dispatcher,
                                        push_receipt_checker
      aws_cloudwatch_event_rule ×3      8:25am, 8:30am, every 5min
      aws_cloudwatch_event_target ×3    → respective Lambdas
      aws_lambda_event_source_mapping   events-notification-queue → event_ping_dispatcher
                                        batch_size=10
      aws_iam_role + inline_policy      per-Lambda least-privilege
      aws_lambda_permission ×3          EventBridge → Lambda invocations
      API GW REST resources             GET /bff/load, GET /notification/list,
                                        POST /user/device-token
                                        (wired to shared REST API ID)

    dynamodb/                           ← modified
      + aws_dynamodb_table "connections"
      + GSI CreatedByTimeIndex on Events
      + GSI SKIndex on Users

    microservices/event/                ← modified
      + SQS_ENDPOINT env var
      + EVENTS_NOTIFICATION_QUEUE_URL env var

  environments/dev/
    main.tf                             ← modified
      provider endpoints +:             apigatewayv2, sqs, events, execute-api
      module websocket_api
      module notification_lambdas
      output websocket_url
    frontend_env_sync.tf / sync script  ← modified
      + EXPO_PUBLIC_WS_URL
      + EXPO_PUBLIC_BFF_LOAD_URL
```

---

## 7. Breaking Change Assessment

| Area | Impact | Guarantee preserved |
|---|---|---|
| API Gateway REST v1 | Zero — new WebSocket is a separate `aws_apigatewayv2_api` | All existing routes, auth, integrations unchanged |
| DynamoDB existing tables | GSIs added; no existing items removed or modified; LocalStack recreates tables on every apply anyway | Existing access patterns unchanged |
| event microservice | `POST /event/ping` publishes `{event_id, creator_user_id}` to SQS; failure is wrapped in try/except so event creation never fails due to SQS unavailability | `/event/ping` response contract unchanged |
| Cognito authoriser | Unchanged; WebSocket does not use Cognito — session token validates via Connections table | Auth on all existing routes intact |
| Seed behaviour | Connections table recreated on every `terraform apply`; open WebSocket connections invalidated | Consistent with existing seed behaviour — documented |
| Terraform provider | Additive endpoint entries only | No existing resource state affected |

---

## 8. E2E Sequence Diagrams

### 8.1 App Startup: Device Token Registration + UI Load + WebSocket Session Establishment

```mermaid
sequenceDiagram
    autonumber
    participant APP as Expo App
    participant REST as API GW REST v1
    participant DTL as device_token_lambda
    participant NQL as notification_query_lambda
    participant DDB as DynamoDB
    participant WS as API GW v2 WebSocket
    participant WSH as ws_connect_handler

    Note over APP,WSH: App startup — push token registration
    APP->>APP: requestPermissionsAsync() → granted
    APP->>APP: getExpoPushTokenAsync() → expo_token
    APP->>REST: POST /user/device-token {user_id, expo_token, platform}
    REST->>DTL: invoke (Cognito authorised)
    DTL->>DDB: PutItem Users PK=USER#{id} SK=DEVICE_TOKEN#ios token=expo_token
    DTL-->>REST: 200
    REST-->>APP: 200

    Note over APP,WSH: UI load — session issuance + notification fetch
    APP->>REST: GET /bff/load (Authorization: Bearer token)
    REST->>NQL: invoke (Cognito authorised)
    NQL->>DDB: PutItem Connections PK=SESSION#{uuid} SK=USER#{id} status=PENDING ttl=now+60s
    NQL->>DDB: Query Notifications PK=USER#{id}
    DDB-->>NQL: notifications[]
    NQL-->>REST: {ws_url, session_token, notifications[]}
    REST-->>APP: 200

    Note over APP,WSH: WebSocket connection — two-phase session activation
    APP->>WS: wss://<ws_url>?token=<session_token>  [$connect]
    WS->>WSH: invoke ($connect event, connectionId assigned)
    WSH->>DDB: GetItem Connections PK=SESSION#{token} → {status=PENDING, user_id}
    WSH->>DDB: PutItem Connections PK=CONNECTION#{conn_id} SK=USER#{id} status=ACTIVE ttl=now+30min
    WSH->>DDB: DeleteItem Connections PK=SESSION#{token}
    WSH-->>WS: 200 (connection accepted)
    WS-->>APP: WebSocket connected
```

---

### 8.2 Live Event Ping — Foreground User (WebSocket Delivery)

```mermaid
sequenceDiagram
    autonumber
    participant FRIEND as Friend's App
    participant REST as API GW REST v1
    participant EVT as event service :3004
    participant DDB as DynamoDB
    participant SQS as events-notification-queue
    participant EPD as event_ping_dispatcher
    participant WS as API GW v2 WebSocket
    participant APP as Target User App

    FRIEND->>REST: POST /event/ping {user_id, title, location, start_time, event_type}
    REST->>EVT: HTTP_PROXY (Cognito authorised)
    EVT->>DDB: PutItem Events PK=EVENT#{id} METADATA created_by=user_id
    EVT->>SQS: SendMessage {event_id, creator_user_id}
    SQS-->>EVT: OK
    EVT-->>REST: 200
    REST-->>FRIEND: 200

    SQS->>EPD: event source mapping trigger (near-real-time)
    EPD->>DDB: Query SocialGraph PK=USER#{creator_id} → friend_ids[]
    loop for each friend_id
        EPD->>DDB: Query Connections UserConnectionsIndex SK=USER#{friend_id} status=ACTIVE
        DDB-->>EPD: [{PK=CONNECTION#{conn_id}, ...}]
        EPD->>WS: PostToConnection conn_id {reference_id: event_id, type: EVENT_PING}
        WS-->>APP: WebSocket frame delivered
        EPD->>DDB: PutItem Notifications PK=USER#{friend_id} SK=NOTIF#{ts} reference_id=event_id
    end
```

---

### 8.3 Live Event Ping — Backgrounded User (Push Fallback + Recovery on Reopen)

```mermaid
sequenceDiagram
    autonumber
    participant EVT as event service :3004
    participant SQS as events-notification-queue
    participant EPD as event_ping_dispatcher
    participant DDB as DynamoDB
    participant EPS as Expo Push API
    participant OS as APNs / FCM
    participant APP as Target User App (backgrounded)
    participant REST as API GW REST v1
    participant NQL as notification_query_lambda

    Note over APP: App backgrounded — WebSocket closed

    EVT->>SQS: SendMessage {event_id, creator_user_id}
    SQS->>EPD: trigger
    EPD->>DDB: Query SocialGraph → friend_ids[]
    loop for each friend_id
        EPD->>DDB: Query Connections UserConnectionsIndex SK=USER#{friend_id}
        DDB-->>EPD: [] (no ACTIVE connection)
        EPD->>DDB: GetItem Users PK=USER#{friend_id} SK=DEVICE_TOKEN#ios
        DDB-->>EPD: {expo_token}
        EPD->>EPS: POST /push/send {to: expo_token, data: {reference_id: event_id, type: EVENT_PING}}
        EPS-->>EPD: {ticket_id, status: ok}
        EPD->>DDB: PutItem Notifications PK=USER#{friend_id} SK=NOTIF#{ts} reference_id receipt_id=ticket_id
        EPS->>OS: forward
        OS-->>APP: background push delivered
    end

    Note over APP,NQL: User taps notification — app foregrounds
    APP->>APP: addNotificationResponseReceivedListener fires
    APP->>REST: GET /bff/load (re-auth, new session)
    REST->>NQL: invoke
    NQL->>DDB: PutItem Connections SESSION#{new_token} PENDING
    NQL->>DDB: Query Notifications PK=USER#{id}
    DDB-->>NQL: [{reference_id: event_id, type: EVENT_PING}]
    NQL-->>REST: {ws_url, session_token, notifications[{reference_id}]}
    REST-->>APP: 200
    APP->>REST: GET /event/details?event_id={reference_id}
    REST-->>APP: full event content
```

---

### 8.4 Newsletter Dispatch (Scheduled 8:25am → 8:30am)

```mermaid
sequenceDiagram
    autonumber
    participant EB1 as EventBridge 8:25am
    participant NS as newsletter_scheduler
    participant DDB as DynamoDB
    participant NQ as newsletter-queue
    participant EB2 as EventBridge 8:30am
    participant ND as newsletter_dispatcher
    participant WS as API GW v2 WebSocket
    participant EPS as Expo Push API
    participant APP as User App

    EB1->>NS: trigger
    NS->>DDB: Query Users SKIndex SK=PROFILE → all_users[]
    loop for each user
        NS->>DDB: Query SocialGraph PK=USER#{id} → friend_ids[]
        loop for each friend_id
            NS->>DDB: Query Events CreatedByTimeIndex created_by=friend_id\ncreated_at BETWEEN now-24h AND now
            DDB-->>NS: events[]
        end
        NS->>NQ: SendMessage {user_id, newsletter_items: [{event_id, ...}]}
    end

    EB2->>ND: trigger
    ND->>NQ: ReceiveMessage (drain queue, batch)
    loop for each newsletter item batch
        ND->>DDB: Query Connections UserConnectionsIndex SK=USER#{user_id} status=ACTIVE
        alt ACTIVE connection found
            ND->>WS: PostToConnection {reference_id: newsletter_id, type: NEWSLETTER}
            WS-->>APP: WebSocket frame
        else no active connection
            ND->>DDB: GetItem Users SK=DEVICE_TOKEN#ios
            ND->>EPS: POST /push/send {to: expo_token, data: {reference_id, type: NEWSLETTER}}
            EPS-->>ND: {ticket_id}
        end
        ND->>DDB: PutItem Notifications PK=USER#{id} SK=NOTIF#{ts} reference_id receipt_id
        ND->>NQ: DeleteMessage
    end
```

---

### 8.5 WebSocket Heartbeat — Session TTL Refresh

```mermaid
sequenceDiagram
    autonumber
    participant APP as Expo App
    participant WS as API GW v2 WebSocket
    participant WSH as ws_connect_handler
    participant DDB as DynamoDB

    Note over APP: Every ~15 minutes while app is in foreground
    APP->>WS: send {action: "heartbeat"}  [$default route]
    WS->>WSH: invoke ($default event, connectionId in context)
    WSH->>DDB: GetItem Connections PK=CONNECTION#{conn_id} → status=ACTIVE
    WSH->>DDB: UpdateItem Connections PK=CONNECTION#{conn_id} ttl = now + 30min
    WSH-->>WS: 200
    Note over APP: Session extended — no reconnect required
```

---

### 8.6 At-Least-Once Delivery — Push Receipt Check and Retry

```mermaid
sequenceDiagram
    autonumber
    participant EB as EventBridge every 5min
    participant PRC as push_receipt_checker
    participant DDB as DynamoDB
    participant EPS as Expo Push API
    participant SQS as events-notification-queue

    EB->>PRC: trigger
    PRC->>DDB: Query Notifications with receipt_id IS NOT NULL AND delivery_verified = false
    DDB-->>PRC: pending_receipts[]
    PRC->>EPS: POST /push/getReceipts {ids: [receipt_ids]}
    EPS-->>PRC: {receipt_id: {status: ok|error, message?}}
    loop for each receipt
        alt status = ok
            PRC->>DDB: UpdateItem Notifications delivery_verified = true
        else status = error
            PRC->>SQS: SendMessage {reference_id, user_id, type} — re-enqueue
            Note over SQS: MessageRetentionPeriod = 1 day\nStale retries auto-dropped
        end
    end
```

---

## 9. Known Constraints

| Constraint | Scope | Notes |
|---|---|---|
| iOS Simulator cannot receive push notifications | Dev environment | Test push path on physical iOS device or Android emulator only |
| WebSocket URL is `ws://localhost:4566/...` from Terraform output | Dev environment | iOS Simulator: `localhost`; Android Emulator: `10.0.2.2`; Physical device: host LAN IP. Adjust `EXPO_PUBLIC_WS_URL` per target. |
| EventBridge schedules fire at real wall-clock time | Dev environment | Test Lambdas on-demand via `awslocal lambda invoke` during development |
| Connections table cleared on every `terraform apply` | Dev environment | Consistent with existing seed behaviour; open connections invalidated on apply |
| APNs delivers only the most recent queued notification per app | Platform | Multiple offline notifications may coalesce; Notifications DynamoDB table is the recovery source via `GET /notification/list` |
| SQS MessageRetentionPeriod = 1 day | Design | Notifications for users offline > 24h are dropped from queues; Notifications table retains the record for manual fetch |

---

## 10. Implementation-Discovered Limitations

These limitations were identified during end-to-end testing against LocalStack and are not apparent from the design alone. They affect both local development and production readiness.

### 10.1 Push Notifications Require a Development Build — Expo Go Is Completely Unsupported

**Scope**: Any environment (LocalStack dev, staging, production)

Since Expo SDK 53, `getExpoPushTokenAsync()` (from `expo-notifications`) is **not available in Expo Go**. This project uses SDK 54. Expo Go cannot receive remote push notifications in any app state — foreground, background, or closed — and cannot generate an `ExpoPushToken`. Attempting to call `getExpoPushTokenAsync()` in Expo Go will fail.

A **development build** is required to use the push path end-to-end. A development build can be created with:
```bash
eas build --profile development --platform ios   # or android
```

This produces an installable `.ipa`/`.apk` that includes your native modules and is registered for APNs/FCM with Expo's shared certificates. It does not require an App Store submission.

**Practical implication**: The push fallback path (`event_ping_dispatcher` → Expo Push API → APNs/FCM → device) is only testable with a development (or production) build installed on a **physical device**. In the Expo Go workflow, only the WebSocket delivery path can be exercised. The push path can be validated in isolation without a device by inspecting the Expo Push API response ticket (`status: ok`) and confirming the `NOTIF#` record in the Notifications DynamoDB table has a `receipt_id`.

---

### 10.2 LocalStack WebSocket Clients Must Connect on Port 4510, Not 4566

**Scope**: LocalStack dev environment only

LocalStack runs its internal WebSocket server on port **4510**, separate from the main HTTP endpoint on port 4566. Connecting to `ws://localhost:4566/_aws/execute-api/<id>/ws` returns HTTP 500 with the error `URL rule '' must start with a slash`.

The `ws_url` variable passed to `notification_query_lambda` (and surfaced to the frontend via `EXPO_PUBLIC_WS_URL`) must use port 4510:
```
ws://localhost:4510/_aws/execute-api/<api-id>/ws
```

This is already correct in `dev/main.tf`. The limitation only matters if debugging manually or writing new integration tests — always connect to port 4510, not 4566.

The `WS_EXECUTE_API_ENDPOINT` env var used internally by Lambdas for `PostToConnection` still uses port 4566 (HTTP, not WS) because it is a management API call, not a WebSocket client connection.

---

### 10.3 LocalStack `PostToConnection` Requires the Full `/_aws/execute-api` Path

**Scope**: LocalStack dev environment only

LocalStack's `apigatewaymanagementapi` client (`boto3.client("apigatewaymanagementapi", endpoint_url=...)`) requires a specific URL format for `PostToConnection` to work. The bare hostname `http://host.docker.internal:4566` is rejected with:

```
BadRequestException: URL format does not work with 'apigatewaymanagementapi',
please use either:
  'http(s)://{api-id}.execute-api.{domain}/{stage}'
  or 'http(s)://{domain}/_aws/execute-api/{api-id}/{stage}'
```

The correct value for `WS_EXECUTE_API_ENDPOINT` is:
```
http://host.docker.internal:4566/_aws/execute-api/<ws-api-id>/ws
```

This is already wired in `dev/main.tf`. If the API GW v2 resource is recreated (e.g. after `terraform destroy`), the api-id changes and the endpoint must be updated via a new `terraform apply`.

---

### 10.4 SQS → Lambda Event Source Mapping Has a ~2.5-Minute Polling Delay in LocalStack

**Scope**: LocalStack dev environment only

In real AWS, SQS event source mappings trigger the connected Lambda within ~1 second of a message arriving. In LocalStack Pro, the internal SQS poller has a significantly longer delay — observed at approximately **2–3 minutes** during testing.

This means:
- `POST /event/create` enqueues a message → `event_ping_dispatcher` will not fire for 2–3 minutes.
- Integration tests that wait only 10–30 seconds for WebSocket delivery will time out.

**Workaround for testing**: Invoke `event_ping_dispatcher` directly via `awslocal lambda invoke` after creating the event, bypassing the SQS poller entirely:

```bash
docker exec localstack-main awslocal lambda invoke \
  --function-name event-ping-dispatcher \
  --region eu-west-3 \
  --payload '{"Records":[{"body":"{\"event_id\":\"<id>\",\"creator_user_id\":\"<creator>\"}","messageId":"test","receiptHandle":"test"}]}' \
  /dev/null
```

This limitation does not affect production; it is a LocalStack-specific dev constraint.

---

### 10.5 API Gateway Cognito Authorizer Requires IdToken, Not AccessToken

**Scope**: Any environment using Cognito-protected REST routes

The REST API Gateway Cognito authorizer validates the token in the `Authorization: Bearer <token>` header as a **Cognito IdToken**. The AccessToken is a different JWT (different claims, different `token_use` value) and is rejected with HTTP 401.

When calling any protected REST endpoint (including `GET /bff/load`), use:
```python
AuthenticationResult["IdToken"]   # correct
AuthenticationResult["AccessToken"]  # rejected — 401
```

The IdToken has a 1-hour validity. After expiry, re-authenticate via `initiate_auth` to get a new one.

---

### 10.6 Session Token Has a 60-Second Validity Window

**Scope**: All environments

The PENDING session record written by `notification_query_lambda` to the Connections table has `ttl = now + 60s`. The `ws_connect_handler` rejects tokens whose TTL is in the past.

If more than 60 seconds elapse between the `GET /bff/load` call and the WebSocket `$connect` handshake, the connection is rejected with HTTP 401 ("Token expired"). The frontend must initiate the WebSocket connection promptly after receiving the BFF response.

In slow or throttled dev environments, call `GET /bff/load` immediately before opening the WebSocket — do not cache the session token across page loads or app resumptions.

---

### 10.7 Newsletter Service Integration Is Incomplete

**Scope**: This implementation

The newsletter notification path (newsletter_scheduler → newsletter_dispatcher → WebSocket/push) is fully implemented in `notification_lambdas` but is **not yet wired to the newsletter microservice** (port 3003). The newsletter scheduler queries the Events and SocialGraph tables directly; it does not call the newsletter microservice. There is no integration between the newsletter microservice's existing subscription/selection logic and the new notification flow.

End-to-end testing of newsletter notifications (scheduled delivery at 8:30am) is not yet possible without additional integration work between `newsletter_scheduler` and the newsletter microservice's data model.

---

## 11. Testing Options

This section maps each testable scenario to the environment that can exercise it, given the constraints in section 10.

### 11.1 Test Surface Matrix

| Scenario | iOS Simulator (local) | iPhone + Expo Go | iPhone + dev build | Android emulator |
|---|---|---|---|---|
| WebSocket delivery — foreground | ✅ | ❌ no push, no WS (Expo Go limitation) | ✅ | ✅ |
| WebSocket delivery — background | ❌ app suspended | ❌ | ✅ | ✅ |
| Push fallback — background | ❌ no APNs on simulator | ❌ Expo Go unsupported (SDK 54) | ✅ physical device only | ✅ emulator supports FCM |
| Push fallback — closed | ❌ | ❌ | ✅ physical device only | ✅ |
| NOTIF# persistence + BFF load recovery | ✅ | ❌ | ✅ | ✅ |
| Newsletter dispatch (scheduled) | ✅ via direct Lambda invoke | ❌ | ✅ | ✅ |

**Current practical scope**: only the iOS Simulator column is available without additional setup. This covers foreground WebSocket delivery and NOTIF# persistence — the core real-time path.

---

### 11.2 Locally Emulated Device — iOS Simulator

**What is testable**: WebSocket delivery in foreground, NOTIF# persistence, BFF load recovery.

**What is not testable**: push fallback path (no APNs on iOS Simulator), background delivery.

#### Environment setup

```bash
# 1. Start LocalStack and apply infrastructure
cd terraform/environments/dev
terraform apply

# 2. Start the app on the simulator
cd <project root>
npm run ios   # syncs .env.local then launches on the default booted simulator
```

The `npm run ios` command re-runs `sync-frontend-env.sh` before launching, which writes the correct `EXPO_PUBLIC_WS_URL` (port 4510) and `EXPO_PUBLIC_BFF_LOAD_URL` to `.env.local`.

#### Two-simulator setup (sender + receiver)

To have two simulator instances — one as the event creator and one as the receiver — boot both simulators before launching:

```bash
# Boot a second simulator
xcrun simctl boot "iPhone 16 Pro"
open -a Simulator

# Start the Expo dev server (serves both simulators from one Metro bundler)
npm run start
```

Each simulator connects to the same Metro bundler. Log in with different accounts on each. Because the notification fan-out is driven by `creator_user_id` in the SQS message (not the authenticated caller's token), the simplest alternative is to leave the event creation to the e2e test script rather than a second simulator.

#### Running the foreground notification E2E test

The script `scripts/e2e_notification_foreground.py` exercises the full foreground path without requiring a second simulator instance. Run it **while the app is open in the foreground** on the simulator.

```bash
# Using npm
npm run test:notification -- your@email.com

# Or directly
python3 scripts/e2e_notification_foreground.py your@email.com
```

`your@email.com` must be the email of the account currently logged in on the simulator (must not be `test.user@example.com`, which the script uses as the event creator).

**What the script does:**

| Step | Action |
|---|---|
| 1 | Looks up Cognito sub for `<your-email>` and for the seeded creator (`test.user@example.com`) via `admin_get_user` |
| 2 | Checks the Connections table for an active WebSocket connection for your user — warns if the app is not connected |
| 3 | Seeds a bidirectional `FRIENDS` relationship in SocialGraph: `seeded_user ↔ your_user` |
| 4 | Authenticates as the seeded user (`test.user@example.com`) and obtains an IdToken |
| 5 | Calls `POST /event/create` with `creator_user_id = seeded_sub` |
| 6 | Invokes `event_ping_dispatcher` directly via `awslocal lambda invoke` to bypass the ~2–3 min LocalStack SQS polling delay |
| 7 | Queries the Notifications table and confirms a `NOTIF#` record with `type=EVENT_PING` and `reference_id=<event_id>` was written |

**Expected output (happy path):**

```
================================================================
  Foreground Notification E2E Test
================================================================
  Receiver (simulator):  your@email.com
  Creator  (seeded):     test.user@example.com

[1] Resolving Cognito subs...
  ✅ PASS  receiver sub resolved  (8b365915...)
  ✅ PASS  creator sub resolved   (8b365915...)

[2] Checking active WebSocket connection for simulator user...
  ✅ PASS  app has active WebSocket connection  (conn_id=facc46a6)

[3] Seeding bidirectional friendship...
  ✅ PASS  creator → receiver FRIENDS
  ✅ PASS  receiver → creator FRIENDS

[4] Authenticating as seeded creator...
  ✅ PASS  IdToken obtained  (valid for 1h)

[5] Creating event  event_id=e2e-3a4f1b2c
  ✅ PASS  event created

[6] Invoking event_ping_dispatcher directly...
  ✅ PASS  Lambda invoked (StatusCode 200)

[7] Checking Notifications table...
  ✅ PASS  NOTIF# record written  (1 record(s) for e2e-3a4f1b2c)
  ✅ PASS  type is EVENT_PING

================================================================
  ✅ PASS — EVENT_PING dispatched to active WebSocket connection
            Check the app: a notification badge or in-app alert
            should have appeared.
================================================================
```

**Outcome signals:**
- `✅ PASS` — WebSocket was connected at dispatch time; notification delivered in real-time; confirm visually in the app.
- `⚠ PARTIAL` — No active WebSocket connection was found (app not on home screen or BFF not yet loaded); `NOTIF#` was still written and will appear on next BFF load (pull to refresh).
- `❌ FAIL` — A step failed; check per-step output for root cause.

**Idempotency**: the script is safe to run multiple times. Each run generates a unique `event_id` (`e2e-<8 hex chars>`). The friendship records are upserted (idempotent `put_item`), so re-running does not create duplicate rows.

---

### 11.3 Physical Device (Future)

When a development build is available on a physical iOS device or Android emulator:

- **Foreground**: same as simulator — WebSocket delivery tested by running the script while the app is in the foreground.
- **Background / closed**: terminate the app, run the script (or wait for SQS polling to deliver the event); the push fallback path fires, Expo Push API delivers via APNs/FCM, and the notification appears in the OS notification center.
- **`npm run device`**: re-syncs `.env.local` with the host's LAN IP (`FRONTEND_HOST=$(ipconfig getifaddr en0)`) so all API and WebSocket URLs resolve correctly from the physical device on the same network. Run this instead of `npm run start` when testing on a physical device.
