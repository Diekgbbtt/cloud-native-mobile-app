# User Service

Handles user registration, profile management, search, and device token registration. Runs on port **3001**.

---

## Responsibilities

- Two-phase registration: Cognito creates the account, then `POST /user/complete-registration` stores the profile in DynamoDB with username, account type, location, and profile picture.
- Profile reads and partial updates (username, bio, account type, visibility, discovery radius, profile picture).
- User search by username prefix.
- Presigned S3 URL generation for profile picture uploads — the client uploads directly to S3; this service never proxies binary data.
- Device token registration for Expo push notifications.
- Email verification code send/confirm (delegates to Cognito via `RESEND_CONFIRMATION_CODE`).
- Location updates (`PATCH /user/location`) consumed by the spatial feed and event-ping radius filters.

---

## API Endpoints

All routes require a valid Cognito `IdToken` in the `Authorization: Bearer <token>` header unless marked **public**.

| Method | Path | Description |
|---|---|---|
| `POST` | `/user/complete-registration` | Store profile after Cognito sign-up |
| `GET` | `/user/profile` | Fetch profile by `user_id` query param |
| `PATCH` | `/user/edit-profile` | Partial profile update |
| `PATCH` | `/user/location` | Update lat/lon + geohash |
| `POST` | `/user/search` | Search users by username |
| `POST` | `/user/media/profile-upload-url` | Get presigned S3 URL for profile picture |
| `POST` | `/user/device-token` | Register Expo push token |
| `POST` | `/user/send-verification-code` | **Public** — resend email verification code |
| `POST` | `/user/verify-code` | **Public** — confirm email verification code |
| `GET` | `/metrics` | Prometheus metrics |

### `POST /user/complete-registration`

```json
{
  "user_id": "string",
  "username": "string (max 50)",
  "email": "string",
  "location_lat": 47.3769,
  "location_lon": 8.5417,
  "event_discovery_radius_km": 20,
  "account_type": "NORMAL | INFLUENCER | BUSINESS",
  "profile_picture_url": "string",
  "first_name": "string (optional)",
  "last_name": "string (optional)",
  "is_public": true
}
```

### `PATCH /user/edit-profile`

All fields are optional:

```json
{
  "username": "string",
  "first_name": "string",
  "last_name": "string",
  "bio": "string (max 300)",
  "profile_picture_url": "string",
  "event_discovery_radius_km": 20,
  "account_type": "NORMAL | INFLUENCER | BUSINESS",
  "is_public": true
}
```

### `POST /user/search`

```json
{ "query": "username_prefix", "limit": 10 }
```

### `POST /user/media/profile-upload-url`

```json
{
  "user_id": "string",
  "file_name": "avatar.jpg",
  "content_type": "image/jpeg",
  "file_size_bytes": 204800
}
```

Returns `{ "upload_url": "...", "public_url": "..." }`.

---

## DynamoDB Tables

| Table | Access Pattern |
|---|---|
| `Users` | PK `USER#<id>`, SK `PROFILE` — single item per user |
| `Users` | PK `USER#<id>`, SK `DEVICE_TOKEN#<platform>` — push token |
| `VerificationCodes` | PK `USER#<username>`, SK `CODE` — TTL-backed email verification |

---

## S3 Buckets

| Bucket env var | Purpose |
|---|---|
| `USER_MEDIA_BUCKET` | Profile picture storage |

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `USERS_TABLE` | `Users` | DynamoDB users table name |
| `VERIFICATION_CODES_TABLE` | `VerificationCodes` | Verification codes table |
| `USER_MEDIA_BUCKET` | `app-user-media-dev` | S3 bucket for profile images |
| `MEDIA_PUBLIC_BASE_URL` | — | Public base URL for S3 objects |
| `COGNITO_USER_POOL_ID` | — | Cognito User Pool ID |
| `COGNITO_CLIENT_ID` | — | Cognito App Client ID |
| `COGNITO_ENDPOINT` | — | Cognito endpoint (LocalStack: `http://localhost:4566`) |
| `DYNAMODB_ENDPOINT` | — | DynamoDB endpoint |
| `S3_ENDPOINT` | — | S3 endpoint |
| `AWS_REGION` | `eu-west-3` | AWS region |

---

## Running Locally (development)

The service is normally started by `terraform apply`. To run standalone for debugging:

```bash
cd microservices/user
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 3001 --reload
```

OpenAPI docs available at `http://localhost:3001/docs`.

---

## Access Control

Profile reads are open to any authenticated user (needed for friend profile pages). Profile writes (`edit-profile`, `location`) are restricted to the caller's own `user_id`, enforced by comparing the JWT `sub` claim against the request body.
