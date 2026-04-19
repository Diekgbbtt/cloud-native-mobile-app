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
| `creator_user_id` in `POST /event/create` | Request model must be extended; stored in Events table; published in SQS message | event microservice |
| `CreatorTimeIndex` GSI on Events table | Enables newsletter_scheduler to query events by creator and time range | dynamodb module |
| `SKIndex` GSI on Users table | Enables newsletter_scheduler to query all `NEWSLETTER_SELECTION` items without scan | dynamodb module |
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
| `newsletter_scheduler` | EventBridge 8:25am | Queries NEWSLETTER_SELECTION users; fetches their friends' events in past-day window; pushes newsletter items to SQS | `Users:Query(SKIndex)`, `SocialGraph:Query`, `Events:Query(CreatorTimeIndex)`, `newsletter-queue:SendMessage` |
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

New attribute `creator_id` (string) on all event items. New GSI `CreatorTimeIndex`: hash=`creator_id`, range=`start_time`, projection=ALL. Required for newsletter_scheduler to query events by creator in a time range.

### Modified: Users Table

New GSI `SKIndex`: hash=SK, projection=ALL. Required for newsletter_scheduler to query all `NEWSLETTER_SELECTION` items without a full table scan.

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
      + GSI CreatorTimeIndex on Events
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
| event microservice | Additive: `creator_user_id` added to request model; SQS publish wrapped in try/except so event creation never fails due to SQS unavailability | `POST /event/create` contract preserved |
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

    FRIEND->>REST: POST /event/create {event_id, creator_user_id, scope, start_time}
    REST->>EVT: HTTP_PROXY (Cognito authorised)
    EVT->>DDB: PutItem Events PK=EVENT#{id} METADATA creator_id=creator_user_id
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
    NS->>DDB: Query Users SKIndex SK=NEWSLETTER_SELECTION → subscribed_users[]
    loop for each subscribed user
        NS->>DDB: Query SocialGraph PK=USER#{id} → friend_ids[]
        loop for each friend_id
            NS->>DDB: Query Events CreatorTimeIndex creator_id=friend_id\nstart_time BETWEEN yesterday_8:30am AND now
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
