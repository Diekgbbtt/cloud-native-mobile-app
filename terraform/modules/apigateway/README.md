## Backend Architecture Overview (Current State)

This document describes the current backend runtime in LocalStack for:

- API Gateway (REST API v1)
- ECS microservices (`user`, `feed`, `newsletter`, `event`, `chat`)
- DynamoDB tables and data contracts
- End-to-end request paths from a sample frontend

## 1) Components and Network Topology

### Runtime summary

- Entry point for frontend/API clients: `http://localhost:4566/rest`
- API style: API Gateway REST API v1 with `HTTP_PROXY` integrations
- Auth model:
	- Public route: `POST /user/register`
	- Cognito protected routes: all other routes (header `Authorization: Bearer <access_token>`)
- Service runtime: ECS services in LocalStack, one service per domain
- Data runtime: DynamoDB tables in LocalStack

### Technical illustration (components + network + integration paths)

```mermaid
flowchart LR
		FE[Frontend App\nWeb/Expo Client]

		subgraph LS[LocalStack Edge :4566]
			APIGW[API Gateway REST v1\nBase URL: /rest\nStage: api]
			COG[Cognito User Pool\nAuthorizer for protected routes]

			subgraph VPC[VPC 10.20.0.0/16]
				subgraph SUBA[Subnet A 10.20.1.0/24]
					ECSA[ECS Tasks]
				end
				subgraph SUBB[Subnet B 10.20.2.0/24]
					ECSB[ECS Tasks]
				end
				SG[Security Group\nIngress TCP 0-65535\nEgress all]
			end

			subgraph SVC[ECS Services]
				USER[user :3001]
				FEED[feed :3002]
				NEWS[newsletter :3003]
				EVENT[event :3004]
				CHAT[chat :3005]
			end

			subgraph DDB[DynamoDB Tables]
				T_USERS[Users]
				T_SOCIAL[SocialGraph]
				T_EVENTS[Events\nGSI: EventScopeStartIndex]
				T_CONTENT[Content]
				T_CHAT[Chat]
				T_NOTIF[Notifications]
			end
		end

		FE -->|HTTPS + JSON\nAuthorization Bearer token\nfor protected routes| APIGW
		FE -->|Cognito auth flow| COG

		APIGW -->|HTTP_PROXY /user/*| USER
		APIGW -->|HTTP_PROXY /feed/*| FEED
		APIGW -->|HTTP_PROXY /newsletter/*| NEWS
		APIGW -->|HTTP_PROXY /event/*| EVENT
		APIGW -->|HTTP_PROXY /chat/*| CHAT

		USER --> T_USERS
		FEED --> T_USERS
		FEED --> T_CONTENT
		NEWS --> T_USERS
		NEWS --> T_SOCIAL
		EVENT --> T_EVENTS
		CHAT --> T_CHAT
```

## 2) Network Endpoints and Application Endpoints

### Network endpoints

- LocalStack edge endpoint: `http://localhost:4566`
- API Gateway public base URL (module output): `http://localhost:4566/rest`
- API Gateway -> ECS integration base hosts:
	- `http://host.docker.internal:3001` (`user`)
	- `http://host.docker.internal:3002` (`feed`)
	- `http://host.docker.internal:3003` (`newsletter`)
	- `http://host.docker.internal:3004` (`event`)
	- `http://host.docker.internal:3005` (`chat`)
- ECS -> DynamoDB endpoint from service env vars:
	- `DYNAMODB_ENDPOINT=http://host.docker.internal:4566`

### Application endpoint catalog

All paths below are relative to `http://localhost:4566/rest`.

| Method | Path | Auth | Required Headers | Required Params/Body | Proxied Service URI |
|---|---|---|---|---|---|
| POST | `/user/register` | None | `Content-Type: application/json` | Body: `{ "user_id": string, "location": string }` | `http://host.docker.internal:3001/user/register` |
| GET | `/user/profile` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3001/user/profile` |
| GET | `/feed/main` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3002/feed/main` |
| GET | `/feed/search` | Cognito | `Authorization: Bearer <token>` | Query: `username` | `http://host.docker.internal:3002/feed/search` |
| POST | `/feed/like` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "content_id": string, "user_id": string }` | `http://host.docker.internal:3002/feed/like` |
| POST | `/feed/comment` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "content_id": string, "user_id": string, "text": string }` | `http://host.docker.internal:3002/feed/comment` |
| GET | `/newsletter/daily` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3003/newsletter/daily` |
| POST | `/newsletter/select-friends` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "user_id": string, "friend_ids": string[] }` | `http://host.docker.internal:3003/newsletter/select-friends` |
| GET | `/newsletter/settings` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3003/newsletter/settings` |
| POST | `/event/create` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "event_id": string, "scope": string, "start_time": string }` | `http://host.docker.internal:3004/event/create` |
| GET | `/event/details` | Cognito | `Authorization: Bearer <token>` | Query: `event_id` | `http://host.docker.internal:3004/event/details` |
| POST | `/chat/send` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "chat_id": string, "sender": string, "text": string }` | `http://host.docker.internal:3005/chat/send` |
| GET | `/chat/history` | Cognito | `Authorization: Bearer <token>` | Query: `chat_id` | `http://host.docker.internal:3005/chat/history` |

## 3) Interface Agreements

### A) API Gateway <-> Services agreement

- Integration type: `HTTP_PROXY`
- Routing pattern: one-to-one route proxy (`/service/endpoint` -> same path on service)
- Method parity: API Gateway method and integration method are identical (`GET` -> `GET`, `POST` -> `POST`)
- Auth enforcement:
	- `POST /user/register`: `NONE`
	- all others: `COGNITO_USER_POOLS` via header `Authorization`
- Request payload behavior: pass-through JSON for POST routes
- Response behavior: pass-through service response/status

### B) Services <-> DynamoDB agreement

Primary key model across tables is `PK` + `SK` (both `S`).

| Service | Table | Access pattern | Key contract |
|---|---|---|---|
| `user` | `Users` | register user profile | `PK=USER#{user_id}`, `SK=PROFILE` |
| `user` | `Users` | get profile | `PK=USER#{user_id}`, `SK=PROFILE` |
| `feed` | `Content` | main feed query | Query `PK=USER#{user_id}` |
| `feed` | `Users` | search profile by username | `PK=USER#{username}`, `SK=PROFILE` |
| `feed` | `Content` | like content | `PK=CONTENT#{content_id}`, `SK=LIKE#{user_id}` |
| `feed` | `Content` | comment content | `PK=CONTENT#{content_id}`, `SK=COMMENT#{user_id}` |
| `newsletter` | `Users` | read profile/settings | `PK=USER#{user_id}`, `SK=PROFILE/NEWSLETTER_SELECTION` |
| `newsletter` | `SocialGraph` | read friendships | Query `PK=USER#{user_id}` |
| `event` | `Events` | create/get event metadata | `PK=EVENT#{event_id}`, `SK=METADATA` |
| `chat` | `Chat` | send/read messages | `PK=CHAT#{chat_id}`, `SK=MSG#{sender}` (query by `PK`) |

## 4) Sample End-to-End Interaction Diagrams

### 4.1 Get Friendships for a User

Uses `GET /newsletter/daily?user_id=<id>`.

```mermaid
sequenceDiagram
		autonumber
		participant FE as Frontend
		participant AGW as API Gateway (/rest)
		participant COG as Cognito Authorizer
		participant NWS as newsletter service (:3003)
		participant UDB as Users table
		participant SDB as SocialGraph table

		FE->>AGW: GET /rest/newsletter/daily?user_id=u1\nHeaders:\nAuthorization: Bearer <access_token>
		AGW->>COG: Validate JWT from Authorization header
		COG-->>AGW: Allow
		AGW->>NWS: Proxy GET /newsletter/daily?user_id=u1

		NWS->>UDB: GetItem PK=USER#u1, SK=PROFILE
		UDB-->>NWS: profile item|null
		NWS->>SDB: Query PK=USER#u1
		SDB-->>NWS: friends[]

		NWS-->>AGW: 200 { profile, friends }
		AGW-->>FE: 200 { profile, friends }
```

### 4.2 Get All Events for a Frontend Page (Current Contract)

Current backend exposes `GET /event/details?event_id=<id>` but no list endpoint.
To render an "all events" view, frontend currently needs a list of event IDs from another source (seed/config/index) and then fetches details per ID.

```mermaid
sequenceDiagram
		autonumber
		participant FE as Frontend Events Page
		participant AGW as API Gateway (/rest)
		participant COG as Cognito Authorizer
		participant EVT as event service (:3004)
		participant EDB as Events table

		Note over FE: FE has event_ids=[e1,e2,e3]\nfrom app state or seed source

		loop For each event_id
				FE->>AGW: GET /rest/event/details?event_id={event_id}\nHeaders:\nAuthorization: Bearer <access_token>
				AGW->>COG: Validate JWT
				COG-->>AGW: Allow
				AGW->>EVT: Proxy GET /event/details?event_id={event_id}
				EVT->>EDB: GetItem PK=EVENT#{event_id}, SK=METADATA
				EDB-->>EVT: event item|null
				EVT-->>AGW: 200 event|null
				AGW-->>FE: 200 event|null
		end

		FE->>FE: Aggregate successful responses\nRender All Events page
```

### Headers and parameters checklist for frontend integration

- Protected endpoints require:
	- `Authorization: Bearer <Cognito Access Token>`
- POST endpoints require:
	- `Content-Type: application/json`
- Common required query parameters:
	- `user_id` (`/user/profile`, `/feed/main`, `/newsletter/daily`, `/newsletter/settings`)
	- `username` (`/feed/search`)
	- `event_id` (`/event/details`)
	- `chat_id` (`/chat/history`)
