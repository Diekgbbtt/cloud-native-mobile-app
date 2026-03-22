# S3 Media Storage Module Guide

This module provisions and configures S3 media storage for user and event photos in the LocalStack-based environment.

The design goal is to keep media traffic out of API Gateway for reads and uploads:

- Backend services generate short-lived upload URLs.
- Frontend uploads objects directly to S3 using those URLs.
- Frontend reads images directly from a fixed public media domain.
- User and event records store HTTP media URLs, not binary payloads.

## 1) Overview

### What this module creates

The module creates two buckets:

- user-media: profile photos
- event-media: event photos

For each bucket, the module applies:

- public access block configuration that allows bucket policies to expose objects
- CORS rules allowing browser/mobile clients to upload and fetch media
- bucket policy allowing anonymous GetObject for direct frontend image rendering

### Why this shape

This keeps API Gateway and microservices focused on metadata and business logic while media bytes go directly between client and S3.

Benefits:

- simpler backend API payloads
- less API Gateway bandwidth pressure
- frontend can render image URLs directly
- stable and hardcodable media base URL in local environment

## 2) Module Interface

### Inputs

- user_media_bucket: bucket name for user profile media
- event_media_bucket: bucket name for event media
- media_public_base_url: base URL used by services and frontend to build public object URLs

### Outputs

- user_media_bucket: effective user media bucket name
- event_media_bucket: effective event media bucket name
- media_public_base_url: fixed media host base URL

### URL patterns

With defaults used by the dev root module:

- User media URL: http://localhost:4566/user-media/{user_id}/{filename}
- Event media URL: http://localhost:4566/event-media/{event_id}/{filename}

## 3) LocalStack S3 Service Setup

This section describes how S3 is wired and bootstrapped in the current stack.

### Terraform provider endpoint routing

The environment root config routes S3 calls to LocalStack edge endpoint via provider endpoint override.

Result:

- terraform apply creates buckets against LocalStack, not AWS
- service SDK calls can also use LocalStack endpoint for presign operations

### Bootstrap and seed behavior

Dev seed script ensures media readiness by:

- creating both buckets if missing
- seeding placeholder objects to make seeded URLs immediately resolvable

This means local profiles and events that reference media can be tested without manual bucket/object setup.

## 4) Architecture Diagram

```mermaid
flowchart LR
    FE[Frontend Mobile App]

    subgraph LS[LocalStack Edge Endpoint :4566]
        APIGW[API Gateway REST /rest]
        S3[(S3 Service)]

        subgraph ECS[ECS Tasks]
            USVC[user service]
            ESVC[event service]
        end

        DDB[(DynamoDB)]
    end

    FE -->|1) Request upload URL| APIGW
    APIGW --> USVC
    APIGW --> ESVC

    USVC -->|Presign PUT| S3
    ESVC -->|Presign PUT| S3

    FE -->|2) PUT binary via presigned URL| S3
    FE -->|3) Send public URL in metadata request| APIGW

    USVC -->|Store profile metadata + image URL| DDB
    ESVC -->|Store event metadata + image URL| DDB

    FE -->|4) GET image direct via fixed media URL| S3
```

## 5) Interaction Diagram: Frontend Flow

```mermaid
sequenceDiagram
    autonumber
    participant FE as Frontend
    participant AGW as API Gateway /rest
    participant SVC as user or event service
    participant S3 as LocalStack S3
    participant DDB as DynamoDB

    FE->>AGW: POST /user/media/profile-upload-url or /event/media/upload-url
    AGW->>SVC: Proxy request
    SVC->>S3: generate_presigned_url(put_object)
    S3-->>SVC: Signed PUT URL
    SVC-->>AGW: { upload_url, public_url, expires_in_seconds }
    AGW-->>FE: 200

    FE->>S3: PUT image bytes to upload_url
    S3-->>FE: 200

    FE->>AGW: POST /user/register or /event/create with public_url in body
    AGW->>SVC: Proxy request
    SVC->>DDB: Save metadata with direct media URL
    DDB-->>SVC: OK
    SVC-->>AGW: 200
    AGW-->>FE: 200

    FE->>AGW: GET /user/profile or /event/details
    AGW->>SVC: Proxy request
    SVC->>DDB: Read metadata
    DDB-->>SVC: Item with media URL
    SVC-->>AGW: 200 item
    AGW-->>FE: 200 item

    FE->>S3: GET media URL directly
    S3-->>FE: 200 image
```

## 6) Interaction Diagram: Backend Service Flow

```mermaid
sequenceDiagram
    autonumber
    participant API as Service Endpoint
    participant SDK as boto3 S3 client
    participant S3 as LocalStack S3
    participant DB as DynamoDB

    API->>SDK: Build object key (entity_id/file_name)
    API->>SDK: generate_presigned_url(put_object, Bucket, Key, ContentType)
    SDK->>S3: Sign request with endpoint and region
    S3-->>SDK: Signature context
    SDK-->>API: upload_url

    API->>API: Build public_url = base_url/bucket/key
    API-->>API: Return upload_url + public_url to caller

    Note over API,DB: On register/create endpoints
    API->>API: Validate and normalize media URL
    API->>DB: Persist metadata with direct media URL
    DB-->>API: Persisted
```

## 7) HTTP Request Samples from Frontend

These samples use the current local endpoint conventions.

### 7.1 Request a user profile upload URL

```bash
curl -sS -X POST http://localhost:4566/rest/user/media/profile-upload-url \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "100",
    "file_name": "avatar.jpg",
    "content_type": "image/jpeg"
  }'
```

Expected response shape:

```json
{
  "bucket": "user-media",
  "object_key": "100/avatar.jpg",
  "upload_url": "http://...signed...",
  "public_url": "http://localhost:4566/user-media/100/avatar.jpg",
  "expires_in_seconds": 900
}
```

### 7.2 Upload bytes directly to S3 using upload_url

```bash
curl -sS -X PUT "<upload_url_from_previous_response>" \
  -H "Content-Type: image/jpeg" \
  --data-binary "@./avatar.jpg"
```

### 7.3 Register user with direct media URL

```bash
curl -sS -X POST http://localhost:4566/rest/user/register \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "100",
    "username": "alice",
    "email": "alice@test.com",
    "location_lat": 47.3769,
    "location_lon": 8.5417,
    "event_discovery_radius_km": 20,
    "account_type": "USER",
    "profile_picture_url": "http://localhost:4566/user-media/100/avatar.jpg",
    "phone": "+41 999-999-9999"
  }'
```

### 7.4 Request event media upload URL

```bash
curl -sS -X POST http://localhost:4566/rest/event/media/upload-url \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{
    "event_id": "987",
    "file_name": "cover.jpg",
    "content_type": "image/jpeg"
  }'
```

### 7.5 Create event with cover image URL

```bash
curl -sS -X POST http://localhost:4566/rest/event/create \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{
    "event_id": "987",
    "scope": "PERSONAL",
    "start_time": "2026-03-05T20:00:00Z",
    "cover_image_url": "http://localhost:4566/event-media/987/cover.jpg"
  }'
```

## 8) CORS and Public Read Behavior

CORS rules allow:

- methods: GET, PUT, HEAD
- headers: all
- origins: all
- exposed headers: ETag

Public read policy allows anonymous s3:GetObject on object keys in both buckets.

Practical effect:

- uploaded media can be rendered by frontend image components without signed GET URL
- uploads can be performed by browser/mobile clients directly to S3 using presigned PUT URLs

## 9) Security Notes and Production Delta

Current module behavior is intentionally permissive for local development.

For production hardening, typically change:

- bucket public read policy: remove anonymous read
- object access: use CloudFront signed URLs or private GET presigned URLs
- CORS allowed origins: restrict to frontend domains
- IAM: scope service permissions to exact buckets and key prefixes
- object lifecycle: add retention and cleanup rules

## 10) Verification Checklist

After terraform apply in dev:

1. Check buckets exist.
2. Request upload URL from user or event media endpoint.
3. Upload a file with PUT to signed URL.
4. Persist returned public_url in register/create payload.
5. Read profile/event metadata and verify URL is returned.
6. Open URL directly and confirm image bytes are served.

Quick local checks:

```bash
awslocal s3 ls
awslocal s3 ls s3://user-media/ --recursive
awslocal s3 ls s3://event-media/ --recursive
curl -I http://localhost:4566/user-media/100/photo1.jpg
curl -I http://localhost:4566/event-media/987/photo1.jpg
```

## 11) Operational Contract Summary

- Frontend does not upload media through API Gateway integration payloads.
- Backend returns signed PUT URL and deterministic public URL.
- Metadata records keep direct HTTP media URLs.
- Frontend reads media directly from fixed media host.
- This module is the infrastructure foundation that makes this contract work in LocalStack dev.

---

## Testing

Config tests are in `tests/media_storage_config.tftest.hcl`. They run at plan time — no LocalStack required. Requires Terraform 1.6+.

```bash
cd terraform/modules/media_storage
terraform test
```

**Covered assertions**: both bucket names match input variables, all 4 `block_public_*` ACL flags are `false`, CORS allows `GET`/`PUT`/`HEAD` from `*` origin and exposes `ETag`, bucket policies grant `s3:GetObject` to `Principal="*"`, outputs propagate bucket names correctly.
