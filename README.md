### 📚 Project Documentation & Wiki
Per the project constraints, we were provided a single repository. Therefore, this project is structured as a **Monorepo**. 

We have built a comprehensive documentation Wiki located directly within this repository. **[👉 Click here to access the Bubble Wiki](./docs/Home.md)** to view our:
* API Reference
* Architecture & Data Flow Diagrams
* E2E Encryption Security Model
* Frontend & Infrastructure Guides

*Note: To satisfy the single microservice documentation requirement, each microservice also contains a localized `README.md` inside its respective folder.*

---

# Bubble — Social Media Platform

> A location-aware social media application with real-time notifications, daily posting windows, event discovery, and end-to-end encrypted group chats.

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Tech Stack](#tech-stack)
- [Quick Start](#quick-start)
- [Microservices](#microservices)
- [Frontend](#frontend)
- [Infrastructure](#infrastructure)
- [Auth Flow](#auth-flow)
- [Key Features](#key-features)
- [Seed Data](#seed-data)
- [Testing](#testing)
- [Wiki](#wiki)

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                      React Native (Expo)                        │
│           iOS / Android / Web — Expo Router navigation          │
└─────────────┬───────────────────────────────────────────────────┘
              │  HTTPS + WebSocket
┌─────────────▼───────────────────────────────────────────────────┐
│              AWS API Gateway (REST + WebSocket)                  │
│   /user  /feed  /chat  /social  /event  /dailypost  /newsletter │
│                /auth/google  (Lambda)                           │
└──┬────┬────┬────┬────┬────┬────┬────┬────────────────┬──────────┘
   │    │    │    │    │    │    │    │                │
   ▼    ▼    ▼    ▼    ▼    ▼    ▼    ▼                ▼
 user feed chat soc  evt  dly  nws  loc           Lambda fns
 3001 3002 3005 3007 3004 3006 3003 3008      (Google Auth, Push,
 (ECS Fargate — FastAPI + Uvicorn)             Newsletter, WS)
   │    │    │    │    │    │    │    │
   └────┴────┴────┴────┴────┴────┴────┘
                    │
         ┌──────────▼──────────┐
         │       DynamoDB      │  ← 8 tables
         │          S3         │  ← 4 media buckets
         │         SQS         │  ← notification queues
         │     EventBridge     │  ← scheduled jobs
         │       Cognito       │  ← auth + token refresh
         └─────────────────────┘
```

All AWS services run locally via **LocalStack Pro**. `terraform apply` provisions the entire stack from scratch — no manual steps.

---

## Tech Stack

| Layer | Technology | Motivation |
|---|---|---|
| **Mobile app** | React Native + Expo 54 | Cross-platform (iOS/Android/Web) with native device APIs |
| **Navigation** | Expo Router (file-based) | Declarative, deep-link friendly, automatic layout nesting |
| **Language (FE)** | TypeScript 5.9 | Type safety across API contracts and component props |
| **Backend framework** | FastAPI (Python 3.11) | Auto-generated OpenAPI docs, async support, pydantic validation |
| **App server** | Uvicorn | ASGI server, production-grade async I/O |
| **Database** | DynamoDB | Serverless, single-table patterns, GSI-based access patterns |
| **File storage** | S3 | Presigned URL pattern — client uploads directly, backend never proxies |
| **Auth** | AWS Cognito | Managed user pool, JWT tokens, Google OAuth federation |
| **Real-time** | API Gateway WebSocket v2 | Push notifications without polling |
| **Messaging** | SQS | Decoupled notification dispatch, fan-out per recipient |
| **Scheduling** | EventBridge cron | Newsletter at 8:30 AM UTC, push receipt checks every 5 min |
| **Access control** | Cedar ABAC (Verified Permissions) | Fine-grained friend/close-friend/visibility policies |
| **E2E encryption** | AES-256-CBC + RSA-2048 | Message content opaque to server |
| **Location** | Geoapify (proxied) + custom geohashing | Place autocomplete + spatial radius/BBOX queries |
| **Spatial indexing** | Geohash (pygeohash) | Efficient "events near me" queries without full-table scan |
| **Infrastructure** | Terraform 1.0 | Reproducible IaC, LocalStack-compatible provider |
| **Local AWS** | LocalStack Pro | Full AWS parity locally — ECS, Lambda, Cognito, WebSocket |
| **CI/CD** | GitHub Actions | Unit tests on all branches; integration tests on `dev` |
| **Monitoring** | Prometheus metrics | Per-service latency middleware, `/metrics` endpoint |

---

## Quick Start

**Prerequisites:** Docker, Terraform, npm, LocalStack Pro auth token.

```bash
# 1. Start LocalStack
export LOCALSTACK_AUTH_TOKEN=<your-token>
bash scripts/start-localstack.sh

# 2. Provision entire stack (builds Docker images, deploys all services)
cd terraform/environments/dev
terraform init && terraform apply --auto-approve

# 3. Run the frontend (back in repo root)
cd ../../..
npm install
npm start --clear
```

**Test credentials:**
```
Email:    test.user@example.com
Password: TestPass123A
```

> Platform note: Linux and macOS are the primary supported platforms. Windows users must run shell commands through **Git Bash** or **WSL**.

---

## Microservices

Each service is a standalone FastAPI application deployed as an ECS Fargate task. See each service's `README.md` for endpoint details, DynamoDB access patterns, and environment variables.

| Service | Port | Folder | Responsibility |
|---|---|---|---|
| [User](microservices/user/README.md) | 3001 | `microservices/user/` | Registration, profiles, search, presigned upload URLs, device tokens |
| [Feed](microservices/feed/README.md) | 3002 | `microservices/feed/` | Main/inner/friend-circle feeds, spatial discovery, likes, comments |
| [Newsletter](microservices/newsletter/README.md) | 3003 | `microservices/newsletter/` | Daily newsletter snapshots compiled at 8:30 AM UTC |
| [Event](microservices/event/README.md) | 3004 | `microservices/event/` | Create/edit/delete events, RSVP, group chat provisioning |
| [Chat](microservices/chat/README.md) | 3005 | `microservices/chat/` | E2E-encrypted message send + chat history (DMs and group) |
| [Daily Post](microservices/dailypost/README.md) | 3006 | `microservices/dailypost/` | Daily posts (one per window), media uploads, sharing |
| [Social](microservices/social/README.md) | 3007 | `microservices/social/` | Friend requests, friendship status, close-friend toggle |
| [Location](microservices/location/README.md) | 3008 | `microservices/location/` | Place autocomplete (Geoapify proxy), footprint caching |

### Shared utilities (`microservices/_shared/`)

| Module | Purpose |
|---|---|
| `authn.py` | JWT validation — extracts caller `sub` from Cognito `IdToken` |
| `authorization.py` | Cedar ABAC evaluation via Verified Permissions |
| `authorization_entities.py` | Entity builders for Cedar policies (User, FriendGroup, Event…) |
| `metrics.py` | Prometheus `LatencyMiddleware` + `/metrics` endpoint |
| `geohash_utils.py` | Geohash encode/decode + neighbour expansion for radius queries |

### Source-code documentation

Backend services use **Python docstrings** on all route functions and helper classes. Docstrings follow the single-line-summary convention — describing *why* the logic exists, not restating the function name. No external documentation generator (Sphinx, pdoc) is used; FastAPI auto-generates OpenAPI docs at `/docs` on each service when running locally (e.g. `http://localhost:3001/docs`).

Frontend TypeScript uses inline comments only for non-obvious invariants and crypto protocol decisions. No JSDoc generator is used.

---

## Frontend

The mobile app lives in `app/` and `components/`. It uses **Expo Router** (file-based navigation) with a tab layout.

```
app/
├── (tabs)/          # Main tabs: Feed, Discover, Newsletter, Search
├── chat/            # Chat screens ([chat_id].tsx)
├── context/         # Auth, Notifications, Location, Toast providers
├── _hooks/          # useWebSocket, usePushNotifications
├── settings/        # Account settings
└── user/            # Profile, edit-profile
components/          # Shared UI: FeedView, VoiceNoteBubble, EventDetailModal…
utils/               # cryptoKeys.ts, cryptoMedia.ts, apiClient.ts
constants/           # theme.ts (color palette, typography, border radii)
```

**Design system:** defined in `constants/theme.ts` and documented in `app/DESIGN_SYSTEM.md`.

**E2E encryption:** chat messages use AES-256-CBC (symmetric) + RSA-2048 PKCS1v1.5 (key encapsulation). Private keys are stored in hardware-backed `expo-secure-store`. See `utils/cryptoKeys.ts` and `utils/cryptoMedia.ts`.

---

## Infrastructure

Infrastructure is fully managed with **Terraform** in `terraform/`.

```
terraform/
├── environments/
│   ├── dev/         # LocalStack (development)
│   ├── ci/          # CI sub-environments
│   └── prod/        # Production target
└── modules/
    ├── dynamodb/              # 8 DynamoDB tables
    ├── apigateway/            # REST API Gateway + routes
    ├── cognito/               # User Pool + App Client + Authorizer
    ├── media_storage/         # 4 S3 buckets (profiles, events, chats, posts)
    ├── microservices/         # ECS task definitions + services (8 services)
    ├── google_auth_lambda/    # POST /auth/google token-exchange Lambda
    ├── websocket_api/         # API Gateway v2 WebSocket
    ├── notification_lambdas/  # 6 Lambdas + 2 SQS queues + 3 EventBridge rules
    ├── verifiedpermissions/   # Cedar ABAC policies
    └── messaging/             # SQS queues
```

See `terraform/README.md` for module details and extending the infrastructure.

---

## Auth Flow

### Email/Password (Cognito `USER_PASSWORD_AUTH`)

1. `signIn()` in `AuthContext.tsx` calls Cognito `InitiateAuthCommand`.
2. On success: `IdToken` stored in-memory, `RefreshToken` persisted to AsyncStorage.
3. `apiClient.ts` intercepts 401/403 responses, uses `RefreshToken` to silently renew.
4. If email unverified: `UserNotConfirmedException` → triggers verification code, routes to confirmation screen.
5. First-time users (`is_new_user: true`): routed to `complete-profile.tsx` for username/type/location onboarding.

### Google Sign-In

1. `GoogleSignin.signIn()` returns a Google `idToken`.
2. App POSTs `idToken` to `POST /auth/google` (Lambda).
3. Lambda validates the Google token, creates/fetches Cognito user, returns Cognito tokens + profile.
4. New users are routed to `complete-profile.tsx`; returning users go straight to the tab layout.

### Token refresh

`authenticatedFetch` in `utils/apiClient.ts` handles silent refresh automatically on every API call that returns 401 or 403.

---

## Key Features

### Daily Post Window

Each user may publish **one post per daily window** (window opens at 8:30 AM UTC). The Feed tab is gated behind a "VISION/OBSCURED" overlay until the user posts. Share modal shown before submission.

### Events (Ping)

- **NORMAL** accounts: 5 events per window. **INFLUENCER/BUSINESS**: 10 per window.
- **Spontaneous**: visible to friends immediately, expires at window end.
- **Long Plan**: visible immediately, expires at the event start time.
- Visibility levels: `FRIEND_CIRCLE` (all friends), `CLOSE_CIRCLE` (close friends only), `GLOBAL_BUBBLE` (public + Discovery tab — business/influencer only).
- Each event auto-provisions a **group chat**. RSVP adds the user to that group chat.

### Location & Spatial Discovery

- User location updated on app foreground, every 5 min, or on 200 m movement.
- Personal **discovery radius** (default 20 km) filters SPONTANEOUS events for non-close friends.
- `feed/around` — events within radius; `feed/beyond` — events outside radius.
- Place autocomplete via Geoapify (debounced, abort-on-keystroke).

### Real-time Notifications

- **WebSocket** (API Gateway v2) for in-app real-time delivery.
- **Expo Push Notifications** for background delivery to physical devices.
- Notification types: `EVENT_PING`, `EVENT_UPDATED`, `EVENT_CANCELLED`, `EVENT_RSVP`, `NEWSLETTER`, `CHAT_MESSAGE`, `FRIEND_REQUEST`, `FRIEND_ACCEPTED`.

### E2E Encrypted Chat

- AES-256-CBC key generated per message; sealed per recipient with RSA-2048.
- Private keys in hardware-backed SecureStore (PIN/biometrics-gated on iOS).
- Voice notes: recorded locally, AES-encrypted before S3 upload; decrypted on playback.
- Keys persist across sign-out (by design: wiping keys would destroy readability of past messages).

### Newsletter

- Compiled daily at **8:30 AM UTC** by an EventBridge-triggered Lambda.
- Summarises friends' posts, events attended, and new events for the coming day.
- Delivered via push notification; tapping navigates directly to that snapshot.

---

## Seed Data

`terraform apply` seeds the following test data automatically:

| Group | Count | Type |
|---|---|---|
| Regular users (Swiss cities) | 10 | NORMAL |
| Influencer accounts | 5 | INFLUENCER |
| Business accounts | 5 | BUSINESS |
| Private users | 10 | NORMAL (private) |
| Named test users | 4 | alice, bob, charlie, testuser999 |

43 events seeded: spontaneous/long-plan, friend-circle/close-circle/global-bubble, around/beyond radius. Rich friendship graph including close-friend edges. Test user (`test.user@example.com`) is friends with alice, bob, and charlie.

---

## Testing

### Backend (Python — moto mocks)

```bash
cd microservices/test
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pytest                         # all tests
pytest test_user_service.py -q # single service
```

Tests use `moto` to mock DynamoDB, S3, SQS, and Cognito — no LocalStack required.

### Frontend (Jest)

```bash
npm test
npm test -- --coverage
```

### Integration tests (LocalStack required)

```bash
# Triggered automatically by GitHub Actions on the dev branch
# Or run locally after terraform apply:
cd microservices/test
pytest --integration
```

---

## Wiki

Full documentation lives in the [`docs/`](./docs/Home.md) folder:

- [Architecture Overview](./docs/Architecture-Overview.md)
- [API Reference](./docs/API-Reference.md)
- [Frontend Guide](./docs/Frontend-Guide.md)
- [Infrastructure Guide](./docs/Infrastructure-Guide.md)
- [Encryption & Security](./docs/Encryption-Security.md)
- [Notification System](./docs/Notification-System.md)
- [Development Guide](./docs/Development-Guide.md)
