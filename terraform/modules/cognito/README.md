# Authentication Architecture Walkthrough

This document describes the current authentication design as implemented by Terraform in this repository.

## 1) Core Components

### Identity stability and environment consistency

- Current project choice: use one shared global Cognito identity plane for all deployments.
- `user_pool_id` and `client_id` are resolved once from the shared Cognito stack and reused everywhere.
- This module enables `prevent_destroy` on user pool, app client, and domain to avoid accidental replacement and ID churn.
- If the architecture later changes to strict environment isolation, move back to per-environment Cognito IDs.

### Cognito (Identity Provider)

- Resource: `aws_cognito_user_pool.users_pool`
- Purpose: central user store and token issuer.
- Key settings:
	- Password policy enabled (min length 8, upper/lower/numeric required).
	- Email auto-verification enabled.
	- MFA configured as optional.

### Cognito App Client

- Resource: `aws_cognito_user_pool_client.users_client`
- Purpose: defines login flows, OAuth behavior, and token lifetime.
- Key settings:
	- `ALLOW_USER_PASSWORD_AUTH`
	- `ALLOW_USER_SRP_AUTH`
	- `ALLOW_REFRESH_TOKEN_AUTH`
	- `ALLOW_ADMIN_USER_PASSWORD_AUTH` (used by the Google Auth Lambda for server-side token exchange)
	- OAuth flows: `code`, `implicit`
	- OAuth scopes: `openid`, `email`, `profile`
	- Token TTLs:
		- Access token: 1 hour
		- ID token: 1 hour
		- Refresh token: 30 days

### API Gateway Authorizer (REST API v1)

- Resource: `aws_api_gateway_authorizer.cognito_authorizer`
- Type: `COGNITO_USER_POOLS`
- Identity source: `Authorization` HTTP header
- Bound to methods in API Gateway via:
	- `authorization = "COGNITO_USER_POOLS"`
	- `authorizer_id = aws_api_gateway_authorizer.cognito_authorizer.id`

### Method-Level Auth Policy

- Public allowlist key: `user/register/POST`
- All other configured methods require authentication.

## 2) Standards and Protocols in Use

### JWT

- Cognito issues JWT tokens (ID token, Access token, Refresh token pair through auth flow).
- API clients send a token through `Authorization: Bearer <token>`.

### JWKS

- Cognito user pools expose public signing keys through OIDC JWKS.
- Standard AWS pattern:
	- Issuer: `https://cognito-idp.<region>.amazonaws.com/<user_pool_id>`
	- JWKS: `https://cognito-idp.<region>.amazonaws.com/<user_pool_id>/.well-known/jwks.json`

### OAuth 2.0 / OpenID Connect

- OAuth2 flows enabled at client level: Authorization Code and Implicit.
- OIDC scopes enabled: `openid`, `email`, `profile`.
- Hosted UI domain configured with `aws_cognito_user_pool_domain.main`.

### Refresh Tokens

- Refresh token auth is enabled (`ALLOW_REFRESH_TOKEN_AUTH`).
- Refresh token validity is set to 30 days.

## 3) Configured Identity Providers (IdPs)

### Local Cognito User Pool

- Primary IdP for username/password and SRP auth.

### Google (federated)

- Resource: `aws_cognito_identity_provider.google`
- Status: configured with placeholder credentials (`YOUR_GOOGLE_CLIENT_ID`, `YOUR_GOOGLE_CLIENT_SECRET`).

### Apple (federated)

- Resource: `aws_cognito_identity_provider.apple`
- Status: configured with placeholder credentials (`YOUR_APPLE_CLIENT_ID`, `YOUR_APPLE_TEAM_ID`, etc.).

## 4) Endpoint Catalog and AuthN Requirement

The following API Gateway routes are currently defined in Terraform.

### Public Endpoint (no auth required)

- `POST /user/register`

### Authenticated Endpoints (Cognito required)

- `GET /user/profile`
- `GET /feed/main`
- `GET /feed/search`
- `POST /feed/like`
- `POST /feed/comment`
- `GET /newsletter/daily`
- `POST /newsletter/select-friends`
- `GET /newsletter/settings`
- `POST /event/create`
- `GET /event/details`
- `POST /chat/send`
- `GET /chat/history`

## 5) How To Seed a User in Testing

Use the commands below from repository root.

### 5.1 Resolve Cognito IDs from Terraform outputs

```bash
POOL_ID=$(cd terraform/environments/dev && terraform output -raw cognito_user_pool_id)
CLIENT_ID=$(cd terraform/environments/dev && terraform output -raw cognito_client_id)
```

### 5.2 Create (or ensure) user and set permanent password

```bash
awslocal cognito-idp admin-create-user \
	--user-pool-id "$POOL_ID" \
	--username test.user@example.com \
	--user-attributes Name=email,Value=test.user@example.com Name=email_verified,Value=true \
	--temporary-password TempPass123A \
	--message-action SUPPRESS || true

awslocal cognito-idp admin-set-user-password \
	--user-pool-id "$POOL_ID" \
	--username test.user@example.com \
	--password TestPass123A \
	--permanent
```

### 5.3 Authenticate and extract tokens

```bash
awslocal cognito-idp initiate-auth \
	--auth-flow USER_PASSWORD_AUTH \
	--client-id "$CLIENT_ID" \
	--auth-parameters USERNAME=test.user@example.com,PASSWORD=TestPass123A \
	> /tmp/cognito_auth.json

ID_TOKEN=$(jq -r '.AuthenticationResult.IdToken' /tmp/cognito_auth.json)
ACCESS_TOKEN=$(jq -r '.AuthenticationResult.AccessToken' /tmp/cognito_auth.json)
```

### 5.4 Call protected endpoint with token

```bash
BASE=$(cd terraform/environments/dev && terraform output -raw api_gateway_url)

curl -sS -i \
	-H "Authorization: Bearer $ID_TOKEN" \
	"$BASE/feed/main?user_id=u1"
```

Notes:

- In this current LocalStack + API Gateway setup, runtime checks have shown ID token usage on protected endpoints is accepted.
- Keep bearer token behavior under test when upgrading LocalStack or changing API Gateway/Cognito settings.

## 6) E2E Authentication Sequence (Non-Auth to Auth)

```mermaid
sequenceDiagram
		autonumber
		participant C as Client App
		participant APIGW as API Gateway (REST v1)
		participant AUTH as Cognito Authorizer
		participant COG as Cognito User Pool
		participant SVC as Microservice Backend

		C->>APIGW: GET /feed/main (no Authorization header)
		APIGW->>AUTH: Evaluate method auth policy
		AUTH-->>APIGW: Missing token
		APIGW-->>C: 401 Unauthorized

		C->>APIGW: POST /user/register (public endpoint)
		APIGW->>SVC: Proxy request
		SVC-->>APIGW: 200 OK
		APIGW-->>C: 200 OK

		C->>COG: InitiateAuth(USER_PASSWORD_AUTH)
		COG-->>C: ID token + Access token + Refresh token

		C->>APIGW: GET /feed/main + Authorization: Bearer <ID token>
		APIGW->>AUTH: Validate token against User Pool
		AUTH-->>APIGW: Authorized
		APIGW->>SVC: Forward request to /feed/main
		SVC-->>APIGW: 200 OK (or domain response)
		APIGW-->>C: 200 OK

		C->>COG: Refresh flow with refresh token
		COG-->>C: New ID/Access tokens
```

## Related Application README References

- Frontend application: `../../../../README.md`
- Microservices platform: `../../../../microservices/README.md`


---

## Testing

Config tests are in `tests/cognito_config.tftest.hcl`. They run at plan time — no LocalStack required. Requires Terraform 1.6+.

```bash
cd terraform/modules/cognito
terraform test
```

**Covered assertions**: user pool name, MFA=OPTIONAL, email auto-verified, password policy (min length 8, upper/lower/numbers), app client name, no client secret, all 4 auth flows (`USER_PASSWORD_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`, `ALLOW_USER_SRP_AUTH`, `ALLOW_ADMIN_USER_PASSWORD_AUTH`), OAuth scopes (openid/email/profile), access token TTL=1h, refresh token TTL=30d, all 4 outputs declared.
