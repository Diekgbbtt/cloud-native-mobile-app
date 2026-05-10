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
	- Public route: `POST /user/media/profile-upload-url`
	- Public route: `GET /user/check-username` (username availability check during onboarding, called before complete-registration)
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
				DPOST[dailypost :3006]
				SOC[social :3007]
			end

			subgraph DDB[DynamoDB Tables]
				T_USERS[Users]
				T_SOCIAL[SocialGraph]
				T_EVENTS[Events\nGSI: EventScopeStartIndex]
				T_CONTENT[Content]
				T_CHAT[Chat]
				T_DPOST[DailyPosts]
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
		APIGW -->|HTTP_PROXY /dailypost/*| DPOST
		APIGW -->|HTTP_PROXY /social/*| SOC

		USER --> T_USERS
		FEED --> T_USERS
		FEED --> T_CONTENT
		NEWS --> T_USERS
		NEWS --> T_SOCIAL
		EVENT --> T_EVENTS
		CHAT --> T_CHAT
		DPOST --> T_DPOST
		SOC --> T_SOCIAL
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
	- `http://host.docker.internal:3006` (`dailypost`)
	- `http://host.docker.internal:3007` (`social`)
- ECS -> DynamoDB endpoint from service env vars:
	- `DYNAMODB_ENDPOINT=http://host.docker.internal:4566`

### Application endpoint catalog

All paths below are relative to `http://localhost:4566/rest`.

| Method | Path | Auth | Required Headers | Required Params/Body | Proxied Service URI |
|---|---|---|---|---|---|
| POST | `/user/register` | None | `Content-Type: application/json` | Body: `{ "user_id": string, "username": string, "email": string, "location_lat": number, "location_lon": number, "event_discovery_radius_km": number, "account_type": string, "profile_picture_url": string, "created_at"?: string, "first_name"?: string, "last_name"?: string }` | `http://host.docker.internal:3001/user/register` |
| POST | `/user/media/profile-upload-url` | None | `Content-Type: application/json` | Body: `{ "user_id": string, "file_name": string, "content_type"?: string }` | `http://host.docker.internal:3001/user/media/profile-upload-url` |
| GET | `/user/check-username` | None | — | Query: `username` | `http://host.docker.internal:3001/user/check-username` |
| GET | `/user/profile` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3001/user/profile` |
| POST | `/user/complete-registration` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: TBD by user service | `http://host.docker.internal:3001/user/complete-registration` |
| GET | `/user/search` | Cognito | `Authorization: Bearer <token>` | Query: any user profile attributes (`user_id`, `username`, `email`, `account_type`, etc.); optional `limit` | `http://host.docker.internal:3001/user/search` |
| GET | `/feed/main` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3002/feed/main` |
| GET | `/feed/search` | Cognito | `Authorization: Bearer <token>` | Query: `username` | `http://host.docker.internal:3002/feed/search` |
| GET | `/feed/inner-circle` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3002/feed/inner-circle` |
| GET | `/feed/friend-circle` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3002/feed/friend-circle` |
| POST | `/feed/like` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "content_id": string, "user_id": string }` | `http://host.docker.internal:3002/feed/like` |
| POST | `/feed/comment` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "content_id": string, "user_id": string, "text": string }` | `http://host.docker.internal:3002/feed/comment` |
| GET | `/newsletter/latest` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3003/newsletter/latest` |
| GET | `/newsletter/fetch` | Cognito | `Authorization: Bearer <token>` | Query: `user_id`, `newsletter_id` | `http://host.docker.internal:3003/newsletter/fetch` |
| POST | `/event/create` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "event_id": string, "scope": string, "start_time": string }` | `http://host.docker.internal:3004/event/create` |
| GET | `/event/details` | Cognito | `Authorization: Bearer <token>` | Query: `event_id` | `http://host.docker.internal:3004/event/details` |
| POST | `/event/media/upload-url` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "event_id": string, "file_name": string, "content_type"?: string }` | `http://host.docker.internal:3004/event/media/upload-url` |
| POST | `/chat/send` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "chat_id": string, "sender": string, "text": string }` | `http://host.docker.internal:3005/chat/send` |
| GET | `/chat/history` | Cognito | `Authorization: Bearer <token>` | Query: `chat_id` | `http://host.docker.internal:3005/chat/history` |
| POST | `/dailypost/create` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "user_id": string, "post": string, "events"?: string[], "media_url"?: string, "media_type"?: string }` | `http://host.docker.internal:3006/dailypost/create` |
| GET | `/dailypost/posts` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3006/dailypost/posts` |
| GET | `/dailypost/feed` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3006/dailypost/feed` |
| POST | `/dailypost/share` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "post_id": string, "user_id": string, "friend_ids": string[] }` | `http://host.docker.internal:3006/dailypost/share` |
| POST | `/dailypost/media/upload-url` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "user_id": string, "file_name": string, "content_type"?: string }` | `http://host.docker.internal:3006/dailypost/media/upload-url` |
| POST | `/social/request` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "from_user_id": string, "to_user_id": string }` | `http://host.docker.internal:3007/social/request` |
| POST | `/social/accept` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "user_id": string, "friend_id": string }` | `http://host.docker.internal:3007/social/accept` |
| POST | `/social/reject` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "user_id": string, "friend_id": string }` | `http://host.docker.internal:3007/social/reject` |
| DELETE | `/social/friendship` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "user_id": string, "friend_id": string }` | `http://host.docker.internal:3007/social/friendship` |
| GET | `/social/friends` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3007/social/friends` |
| GET | `/social/pending` | Cognito | `Authorization: Bearer <token>` | Query: `user_id` | `http://host.docker.internal:3007/social/pending` |
| GET | `/social/status` | Cognito | `Authorization: Bearer <token>` | Query: `user_id`, `other_user_id` | `http://host.docker.internal:3007/social/status` |
| PATCH | `/social/close-friendship` | Cognito | `Authorization: Bearer <token>`, `Content-Type: application/json` | Body: `{ "user_id": string, "friend_id": string, "close": boolean }` | `http://host.docker.internal:3007/social/close-friendship` |
| POST | `/auth/google` | None | `Content-Type: application/json` | Body: `{ "idToken": string, "location_lat"?: number, "location_lon"?: number }` | Lambda `google_auth` (AWS_PROXY) — defined in `terraform/modules/google_auth_lambda` |

## 3) Interface Agreements

### A) API Gateway <-> Services agreement

- Integration type: `HTTP_PROXY`
- Routing pattern: one-to-one route proxy (`/service/endpoint` -> same path on service)
- Method parity: API Gateway method and integration method are identical (`GET` -> `GET`, `POST` -> `POST`)
- Auth enforcement:
- `POST /user/register`: `NONE`
- `POST /user/media/profile-upload-url`: `NONE`
- `GET /user/check-username`: `NONE` (called during the complete-profile onboarding screen before the user is registered)
- `POST /auth/google`: `NONE` (Lambda AWS_PROXY, defined in dev environment)
- `POST /user/complete-registration`: `COGNITO_USER_POOLS` (user already holds tokens from the Lambda step)
- all others: `COGNITO_USER_POOLS` via header `Authorization`
- Request payload behavior: pass-through JSON for POST routes
- Response behavior: pass-through service response/status
- `/auth/google` response contract mirrors the Google auth Lambda: Cognito tokens plus profile fields; it does not expose `is_verified`.

### B) Services <-> DynamoDB agreement

Primary key model across tables is `PK` + `SK` (both `S`).

| Service | Table | Access pattern | Key contract |
|---|---|---|---|
| `user` | `Users` | register/get profile | `PK=USER#{user_id}`, `SK=PROFILE` |
| `feed` | `Content` | main feed query | Query `PK=USER#{user_id}` |
| `feed` | `Users` | search / enrich sender or creator | `PK=USER#{user_id}`, `SK=PROFILE` |
| `feed` | `SocialGraph` | resolve friends and close friends | Query `PK=USER#{user_id}`, filter `status=FRIENDS` |
| `feed` | `DailyPosts` | inner-circle active post query | Query `PK=USER#{friend_id}`, `SK begins_with POST#`, filter `expires_at > now` |
| `feed` | `Events` | inner-circle events (CLOSE_CIRCLE from close friends) | `CreatedByTimeIndex` GSI: `created_by=friend_id`, filter `start_time > now AND visibility=CLOSE_CIRCLE`, close friends only |
| `feed` | `Events` | friend-circle events (FRIEND_CIRCLE from all friends) | `CreatedByTimeIndex` GSI: `created_by=friend_id`, filter `start_time > now AND visibility=FRIEND_CIRCLE` |
| `newsletter` | `Users` | read profile/timezone | `PK=USER#{user_id}`, `SK=PROFILE` |
| `newsletter` | `SocialGraph` | read friendships | Query `PK=USER#{user_id}`, filter `status=FRIENDS` |
| `newsletter` | `DailyPosts` | read friend posts | `PK=USER#{friend_id}`, `SK=POST#{post_id}` |
| `newsletter` | `Events` | read friend events | `PK=EVENT#{event_id}`, `SK=METADATA`, `CreatedByTimeIndex` GSI |
| `newsletter` | `Newsletters` | read snapshots | `PK=USER#{user_id}`, `SK=DATE#{YYYY-MM-DD}` |
| `event` | `Events` | create/get event metadata | `PK=EVENT#{event_id}`, `SK=METADATA` |
| `chat` | `Chat` | send message | `PK=CHAT#{chat_id}`, `SK=MSG#{timestamp}#{sender}` |
| `chat` | `Chat` | read history | Query `PK=CHAT#{chat_id}` (returns messages in chronological order) |
| `dailypost` | `DailyPosts` | create/get/deliver posts | `PK=USER#{user_id}`, `SK=POST#{timestamp}` |
| `social` | `SocialGraph` | send friend request | `PK=USER#{user_id}`, `SK=FRIEND#{friend_id}`, `status=PENDING`, `initiated_by={requester_id}` (written on both sides) |
| `social` | `SocialGraph` | accept/reject request | Update or delete both-side items; on accept `status` → `FRIENDS`, `initiated_by` removed |
| `social` | `SocialGraph` | delete friendship | Delete `PK=USER#{user_id}`, `SK=FRIEND#{friend_id}` and the reverse |
| `social` | `SocialGraph` | list friends / status | Query `PK=USER#{user_id}`, filter by `status` |
| `social` | `SocialGraph` | toggle inner circle | `UpdateItem` on both sides: sets `close=true/false`; enforces ≤ 25 close friends per user before setting `close=true` |

## 4) Sample End-to-End Interaction Diagrams

### 4.1 Get Friendships for a User

Uses `GET /newsletter/latest?user_id=<id>`.

```mermaid
sequenceDiagram
		autonumber
		participant FE as Frontend
		participant AGW as API Gateway (/rest)
		participant COG as Cognito Authorizer
		participant NWS as newsletter service (:3003)
		participant UDB as Users table
		participant SDB as SocialGraph table

		FE->>AGW: GET /rest/newsletter/latest?user_id=u1\nHeaders:\nAuthorization: Bearer <access_token>
		AGW->>COG: Validate JWT from Authorization header
		COG-->>AGW: Allow
		AGW->>NWS: Proxy GET /newsletter/latest?user_id=u1

		NWS->>UDB: GetItem PK=USER#u1, SK=PROFILE
		UDB-->>NWS: profile item|null
		NWS->>SDB: Query PK=USER#u1
		SDB-->>NWS: friends[]

		NWS-->>AGW: 200 { newsletter_id, items, metadata }
		AGW-->>FE: 200 { newsletter_id, items, metadata }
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

### 4.3 E2E Login Flow for an Already Registered User (Get JWT + Call Protected API)

Use this exact sequence when frontend needs Cognito JWTs for an existing user.

#### Step 0: Resolve runtime values once

- Cognito auth endpoint (LocalStack AWS JSON API): `POST http://localhost:4566`
- Protected API base URL: `http://localhost:4566/rest`
- Required Cognito client ID: one shared global value for all deployments (current simplified model)

Important consistency rule (simplified global setup):

- Use one shared `cognito_client_id` across all deployments.
- Keep Cognito provisioned from a single source of truth (current repo: `terraform/environments/dev`).
- Other deployment targets should reuse this same ID rather than resolving their own.
- Keep Terraform protection (`prevent_destroy`) on Cognito resources to avoid accidental ID changes.

Example:

```bash
# Resolve once from the shared Cognito stack
GLOBAL_COGNITO_CLIENT_ID=$(cd terraform/environments/dev && terraform output -raw cognito_client_id)

# Reuse across deployments
CLIENT_ID="$GLOBAL_COGNITO_CLIENT_ID"
API_BASE="http://localhost:4566/rest"
```

Tradeoff:

- This removes per-environment lookup overhead but tightly couples environments to one shared Cognito identity plane.

#### Step 1: Exchange username/password for Cognito tokens

- HTTP endpoint: `POST http://localhost:4566`
- Required headers:
	- `Content-Type: application/x-amz-json-1.1`
	- `X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth`
- Required body:
	- `AuthFlow`: `USER_PASSWORD_AUTH`
	- `ClientId`: `<cognito_client_id>`
	- `AuthParameters.USERNAME`: existing username (typically email)
	- `AuthParameters.PASSWORD`: existing user password

Request example:

```bash
curl -sS -X POST http://localhost:4566 \
  -H "Content-Type: application/x-amz-json-1.1" \
  -H "X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth" \
  -d "{\"AuthFlow\":\"USER_PASSWORD_AUTH\",\"ClientId\":\"${CLIENT_ID}\",\"AuthParameters\":{\"USERNAME\":\"test.user@example.com\",\"PASSWORD\":\"TestPass123A\"}}"
```

Expected success response (HTTP 200) includes:

- `AuthenticationResult.AccessToken`
- `AuthenticationResult.IdToken`
- `AuthenticationResult.RefreshToken`
- `AuthenticationResult.ExpiresIn`
- `AuthenticationResult.TokenType` (`Bearer`)

Token extraction example:

```bash
AUTH_JSON=$(curl -sS -X POST http://localhost:4566 \
  -H "Content-Type: application/x-amz-json-1.1" \
  -H "X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth" \
  -d "{\"AuthFlow\":\"USER_PASSWORD_AUTH\",\"ClientId\":\"${CLIENT_ID}\",\"AuthParameters\":{\"USERNAME\":\"test.user@example.com\",\"PASSWORD\":\"TestPass123A\"}}")

ACCESS_TOKEN=$(echo "$AUTH_JSON" | jq -r '.AuthenticationResult.AccessToken')
ID_TOKEN=$(echo "$AUTH_JSON" | jq -r '.AuthenticationResult.IdToken')
REFRESH_TOKEN=$(echo "$AUTH_JSON" | jq -r '.AuthenticationResult.RefreshToken')
```

#### Step 2: Call protected API Gateway endpoint with bearer JWT

- HTTP endpoint example: `GET http://localhost:4566/rest/feed/main?user_id=u1`
- Required header: `Authorization: Bearer <token>`
- Recommended token for this contract: `AccessToken`

Request example:

```bash
curl -sS -i \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  "${API_BASE}/feed/main?user_id=u1"
```

#### Step 3: Refresh tokens without asking password again

- HTTP endpoint: `POST http://localhost:4566`
- Required headers:
	- `Content-Type: application/x-amz-json-1.1`
	- `X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth`
- Required body:
	- `AuthFlow`: `REFRESH_TOKEN_AUTH`
	- `ClientId`: `<cognito_client_id>`
	- `AuthParameters.REFRESH_TOKEN`: `<RefreshToken from Step 1>`

Request example:

```bash
curl -sS -X POST http://localhost:4566 \
  -H "Content-Type: application/x-amz-json-1.1" \
  -H "X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth" \
  -d "{\"AuthFlow\":\"REFRESH_TOKEN_AUTH\",\"ClientId\":\"${CLIENT_ID}\",\"AuthParameters\":{\"REFRESH_TOKEN\":\"${REFRESH_TOKEN}\"}}"
```

#### Step 4: Failure modes to handle in frontend

- `400 NotAuthorizedException`: wrong password, invalid refresh token, or disabled user.
- `400 UserNotFoundException`: username does not exist.
- `400 UserNotConfirmedException`: user created but not confirmed.
- `401/403` from API Gateway protected route: missing/expired/invalid bearer token.

```mermaid
sequenceDiagram
		autonumber
		participant FE as Frontend Login Screen
		participant COG as Cognito User Pool (http://localhost:4566)
		participant AGW as API Gateway (http://localhost:4566/rest)
		participant SVC as Protected Service (example: /feed/main)

		FE->>COG: POST / (InitiateAuth USER_PASSWORD_AUTH)\nHeaders: Content-Type, X-Amz-Target\nBody: {AuthFlow, ClientId, AuthParameters:{USERNAME,PASSWORD}}
		COG-->>FE: 200 AuthenticationResult\n{AccessToken, IdToken, RefreshToken, ExpiresIn, TokenType}
		FE->>FE: Persist tokens in secure app session

		FE->>AGW: GET /rest/feed/main?user_id=u1\nHeaders: Authorization: Bearer <AccessToken>
		AGW->>COG: Validate JWT via Cognito authorizer
		COG-->>AGW: Allow
		AGW->>SVC: Proxy request to feed service
		SVC-->>AGW: 200 JSON payload
		AGW-->>FE: 200 JSON payload

		FE->>COG: POST / (InitiateAuth REFRESH_TOKEN_AUTH)\nHeaders: Content-Type, X-Amz-Target\nBody: {AuthFlow, ClientId, AuthParameters:{REFRESH_TOKEN}}
		COG-->>FE: 200 AuthenticationResult\n{AccessToken, IdToken, ExpiresIn, TokenType}
```

### Headers and parameters checklist for frontend integration

- Protected endpoints require:
	- `Authorization: Bearer <Cognito Access Token>`
- POST endpoints require:
	- `Content-Type: application/json`
- Common required query parameters:
	- `user_id` (`/user/profile`, `/feed/main`, `/newsletter/latest`, `/newsletter/fetch`, `/dailypost/posts`, `/dailypost/feed`, `/social/friends`, `/social/pending`; optional for `/user/search`)
	- profile filters (`/user/search`: `username`, `email`, `account_type`, `location_lat`, `location_lon`, `event_discovery_radius_km`)
	- `username` (`/feed/search`)
	- `event_id` (`/event/details`)
	- `chat_id` (`/chat/history`)
	- `user_id` + `other_user_id` (`/social/status`)

## Related Application README References

- Frontend application: `../../../../README.md`
- Microservices platform: `../../../../microservices/README.md`

---

## Testing

Config tests are in `tests/apigateway_config.tftest.hcl`. They run at plan time — no LocalStack required. Requires Terraform 1.6+.

```bash
cd terraform/modules/apigateway
terraform test
```

**Covered assertions**: REST API named `mvp-api`, stage defaults to `api`, Cognito authorizer type `COGNITO_USER_POOLS` with `Authorization` identity source, public routes (`user/register/POST`, `user/media_profile_upload_url/POST`, and `user/check_username/GET`) have `authorization=NONE` and no authorizer_id, all other routes use `COGNITO_USER_POOLS`, all integrations are `HTTP_PROXY`, integration URIs per service target the correct `host.docker.internal` port, all 6 outputs declared.

### Integration tests — `POST /user/complete-registration`

After `terraform apply` completes, the following integration assertions validate the new route (verified 2026-04-18):

| Test | Expected | Actual | Result |
|---|---|---|---|
| Resource path exists at `/user/complete-registration` | `pathPart=complete-registration`, `path=/user/complete-registration` | `id=ps7zoctsxu`, `path=/user/complete-registration` | PASS |
| Resource parent is `/user` resource | `parentId = id of /user resource (5nfvmjc12d)` | `parentId=5nfvmjc12d` | PASS |
| POST method authorization is `COGNITO_USER_POOLS` | `authorization=COGNITO_USER_POOLS` | `authorizationType=COGNITO_USER_POOLS` | PASS |
| POST method authorizer ID matches Cognito authorizer | `authorizerId=15c964` (from `terraform output cognito_authorizer_id`) | `authorizerId=15c964` | PASS |
| Integration type is `HTTP_PROXY` | `type=HTTP_PROXY` | `type=HTTP_PROXY` | PASS |
| Integration URI contains `complete-registration` | `uri contains "complete-registration"` | `uri=http://host.docker.internal:3001/user/complete-registration` | PASS |
| Integration URI targets user service port 3001 | `uri contains ":3001"` | `uri=http://host.docker.internal:3001/user/complete-registration` | PASS |
| Route deployed — unauthenticated request returns 401 | HTTP 401 (Cognito authorizer rejects) | 401 | PASS |
| Route deployed — authenticated request passes auth gate | HTTP != 401 (auth guard passed; backend may return 500) | 500 | PASS |

**Key contract**: `POST /user/complete-registration` uses `COGNITO_USER_POOLS` authorization (not `NONE`). The user already holds Cognito tokens from the Google Auth Lambda step before calling this route.

### Operational Notes

- API Gateway runs **inside the LocalStack container**. HTTP_PROXY integrations target microservices via `http://host.docker.internal:<port>`. On macOS/Docker Desktop, `host.docker.internal` resolves correctly from within the container to the host machine where microservice containers publish their ports.
- The integration base URL default (`http://localhost:4566`) is overridden at the environment level via `var.service_integration_base_urls` in `terraform/environments/dev/main.tf`. Never rely on the module default for actual routing.
- A WAFv2 Web ACL (`aws_wafv2_web_acl.aws_api_gateway_waf`) is defined in this module and associated with the API Gateway stage via `aws_wafv2_web_acl_association`. Active managed rule groups and their priorities:

| Priority | Rule group | Notes |
|---|---|---|
| 0 | `AWSManagedRulesCommonRuleSet` | `SizeRestrictions_BODY` overridden to `allow` — permits large media upload bodies |
| 1 | `AWSManagedRulesKnownBadInputsRuleSet` | Blocks Log4j, Spring4Shell, JavaDeserialization patterns |
| 2 | `AWSManagedRulesSQLiRuleSet` | SQL injection protection |
| 3 | `AWSManagedRulesAmazonIpReputationList` | Blocks IPs flagged as bots/botnets/scanners |

  CloudWatch metrics and sampled request logging are disabled (`cloudwatch_metrics_enabled = false`, `sampled_requests_enabled = false`). Enable via `visibility_config` once CloudWatch is configured. Plan-time config tests (`terraform test`) do not cover WAF resources.
