# Architecture Overview

## System Design

Bubble follows a **microservices architecture** where each domain is an independent FastAPI service running as an ECS Fargate task. All services are behind a single API Gateway that routes requests by path prefix.

---

## High-Level Diagram

```
┌──────────────────────────────────────────────────────────────────┐
│                    React Native (Expo)                           │
│              iOS  ·  Android  ·  Web                            │
└─────────────────────┬────────────────────────────────────────────┘
                      │ HTTPS  /  WebSocket
                      ▼
┌──────────────────────────────────────────────────────────────────┐
│              AWS API Gateway REST  +  WebSocket v2               │
│                                                                  │
│  /user    /feed     /chat     /social    /event                  │
│  /dailypost    /newsletter    /location  /auth/google            │
│  /bff/load    /notification   (WebSocket routes)                 │
└──┬───┬───┬───┬───┬───┬───┬──────────────────┬────────────────────┘
   │   │   │   │   │   │   │                  │
   ▼   ▼   ▼   ▼   ▼   ▼   ▼                  ▼
┌─────────────────────────────┐      ┌─────────────────────────────┐
│   ECS Fargate Microservices │      │        Lambda Functions      │
│                             │      │                             │
│  user        :3001          │      │  google_auth  POST /auth/   │
│  feed        :3002          │      │  google                     │
│  newsletter  :3003          │      │                             │
│  event       :3004          │      │  ws_connect   $connect      │
│  chat        :3005          │      │  ws_disconnect $disconnect  │
│  dailypost   :3006          │      │  ws_default   $default      │
│  social      :3007          │      │                             │
│  location    :3008          │      │  event_ping_dispatcher      │
└──────────────┬──────────────┘      │  newsletter_dispatcher      │
               │                     │  newsletter_scheduler       │
               │                     │  push_receipt_checker       │
               │                     │  device_token_handler       │
               ▼                     └──────────────┬──────────────┘
┌──────────────────────────────────────────────────┐│
│                  AWS Data Layer                   ││
│                                                  ││
│  DynamoDB (8 tables)                             ││
│  ├── Users                                       ││
│  ├── SocialGraph                                 ││
│  ├── Events                                      ││
│  ├── DailyPosts                                  ││
│  ├── Chats + Messages                            ││
│  ├── Newsletters                                 ││
│  ├── Connections (WebSocket sessions)            ││
│  └── Notifications                               ││
│                                                  ││
│  S3 (4 buckets)                                  ││
│  ├── app-user-media-dev                          ││
│  ├── app-event-media-dev                         ││
│  ├── app-chat-media-dev                          ││
│  └── app-dailypost-media-dev                     ││
│                                                  ││
│  SQS (2 queues)                                  │◄┘
│  ├── event-notification-queue                    │
│  └── chat-notification-queue                     │
│                                                  │
│  Cognito User Pool (eu-west-3)                   │
│  EventBridge (cron: 8:25, 8:30 UTC, 5min)        │
│  Verified Permissions (Cedar ABAC)               │
└──────────────────────────────────────────────────┘
```

---

## Service Boundaries

Each microservice owns its domain data and is the single source of truth for it. Cross-service reads happen at the DynamoDB level (shared tables) rather than via HTTP service-to-service calls, to avoid synchronous coupling.

| Service | Owns | Reads from others |
|---|---|---|
| `user` | User profiles, device tokens | — |
| `feed` | — (aggregator) | SocialGraph, DailyPosts, Events, Users |
| `newsletter` | Newsletter snapshots | — |
| `event` | Events, group chat IDs | Users (quota check), Chats (provisioning) |
| `chat` | Chats, Messages, AffinityTracker | Users (token lookup) |
| `dailypost` | Daily posts, delivery records | Users |
| `social` | SocialGraph edges | Users, Connections, Notifications |
| `location` | — (proxy) | Geoapify API |

---

## Request Flow Examples

### Sending a chat message

```
Client
  │ POST /chat/send { encrypted_payload, recipient_ids }
  ▼
API Gateway → JWT verify (Cognito authorizer)
  │
  ▼
Chat Service (ECS :3005)
  ├── Write Message to DynamoDB
  ├── Enqueue to SQS (chat-notification-queue)
  └── Return { message_id, created_at }
  
SQS → Event Ping Dispatcher Lambda
  ├── For each recipient:
  │   ├── Query Connections GSI for active WebSocket
  │   │   └── Found → POST to WS Management API (real-time)
  │   └── Not found → Fetch Expo token → POST to Expo push
  └── Write to Notifications table
```

### Creating an event

```
Client
  │ POST /event/create { title, type, visibility, place, ... }
  ▼
API Gateway → JWT verify
  │
  ▼
Event Service (ECS :3004)
  ├── Check daily quota (DynamoDB query)
  ├── Write Event record
  ├── Create group Chat record (DynamoDB write to Chats table)
  ├── Enqueue to SQS (event-notification-queue)
  └── Return { event_id, chat_id }
  
SQS → Event Ping Dispatcher Lambda
  └── Fan-out notification to all friends (WebSocket + push)
```

### Daily newsletter compilation (scheduled)

```
08:25 UTC → EventBridge → Newsletter Scheduler Lambda
  └── Enqueue compilation jobs to SQS (one per active user)

08:30 UTC → EventBridge → Newsletter Dispatcher Lambda
  ├── For each user:
  │   ├── Read DailyPost deliveries from last window
  │   ├── Read Events RSVPd / created / received
  │   ├── Build snapshot JSON
  │   ├── Write to Newsletters table
  │   └── Send NEWSLETTER push notification
  └── Done
```

---

## Technology Choices and Motivation

### FastAPI (Python 3.11)

FastAPI generates OpenAPI documentation automatically from route and Pydantic model definitions. Its async support handles concurrent DynamoDB and S3 calls without blocking threads. Python was chosen for rapid development and the extensive AWS SDK (boto3) ecosystem.

### DynamoDB

Single-table design with composite keys (`PK`/`SK`) gives predictable latency at any scale. GSIs cover the query patterns that can't be satisfied by the primary key. No ORM — all access is direct boto3 calls, which keeps DynamoDB access patterns explicit and avoids N+1 surprises.

### API Gateway + Lambda (Lambdas for edge concerns)

Long-running domain logic stays in ECS. Lambdas are used only for stateless edge functions: token exchange (Google auth), WebSocket lifecycle management, and async notification dispatch. This keeps Lambda cold-start surface small.

### Cedar ABAC (Verified Permissions)

Friend visibility and close-circle access control are expressed as Cedar policies rather than ad-hoc `if` statements in service code. This centralises authorisation logic, makes it auditable, and allows policies to be updated without deploying new service code.

### LocalStack Pro

The entire AWS stack runs locally via LocalStack Pro — including ECS Fargate, API Gateway (REST + WebSocket), Cognito, Lambda, DynamoDB, S3, SQS, and EventBridge. Developers have a full production-equivalent environment without an AWS account or cost.

---

## Data Flow: End-to-End Encrypted Chat

```
Sender device                    Server                      Recipient device
─────────────                    ──────                      ────────────────
Generate AES-256 key             Store ciphertext only       Fetch /chat/history
Encrypt message → ciphertext     (never inspects payload)    RSA-unseal AES key
RSA-seal AES key per recipient                               AES-decrypt message
POST /chat/send
```

The server is a blind relay for message content. Only metadata (sender, chat ID, timestamp) is readable server-side.
