# Google SSO Registration Flow — Design Spec

**Date:** 2026-04-18  
**Branch:** dev  
**Scope:** Google OAuth2.0 signup/login — two-phase registration with disabled/enabled user lifecycle

---

## Problem

The current Google SSO flow creates a fully enabled DynamoDB profile immediately on first sign-in, with hardcoded defaults (location 0,0; no visibility; account_type=USER) and no profile picture. The `complete-profile.tsx` screen only collects a username. Credentials-based signup is being removed.

---

## Intended Flow

```
User taps "Continue with Google"
    → Google OAuth2.0 → idToken

POST /auth/google (Lambda)
    ├── existing + ENABLED  → return tokens, is_new_user=false → /(tabs)
    ├── existing + DISABLED → return tokens, is_new_user=true  → Panel 2
    └── not exists          → create disabled stub, TTL=1h
                            → return tokens, is_new_user=true  → Panel 2

Panel 2 (complete-profile screen)
    → user fills: username, account_type, visibility, profile picture (optional)
    → submit triggers device location request
        → denied: alert + router.replace('/welcome'), TTL cleans stub
        → granted:
            ├── INFLUENCER / BUSINESS → router.push('/subscription', { ...all panel 2 params })
            │       subscription.tsx handles payment → POST /user/complete-registration → /(tabs)
            └── NORMAL → POST /user/complete-registration → status=ENABLED → /(tabs)
```

Stale disabled stubs (abandoned registrations) are purged automatically by DynamoDB TTL.

---

## Data Model

### DynamoDB profile item — new fields

| Field | Type | Set by | Values |
|---|---|---|---|
| `status` | String | Lambda (init) / User Service (complete) | `DISABLED` / `ENABLED` |
| `ttl` | Number (Unix ts) | Lambda | `now + 3600`; removed on completion |
| `visibility` | String | User Service on completion | `private` / `public` |

### Disabled stub shape (written by Lambda on first sign-in)

```
PK=USER#<google_sub>, SK=PROFILE
status=DISABLED, ttl=<now+3600>
email, first_name, last_name        ← from Google token
username=<email prefix>             ← placeholder
account_type=NORMAL                 ← placeholder
location_lat=0, location_lon=0      ← placeholder
profile_picture_url                 ← absent
visibility                          ← absent
```

---

## Component Changes

### Lambda — `handler.py`

`_ensure_dynamodb_profile` only:

- New stub: add `status=DISABLED`, `ttl=now+3600`; omit `profile_picture_url`
- Existing + `DISABLED`: return as-is, no overwrite, TTL preserved; `is_new_user=True`
- Existing + `ENABLED`: unchanged behaviour; `is_new_user=False`

### User Service — `main.py`

**New endpoint `POST /user/complete-registration`:**

Fields accepted as individual `Body()` parameters — no new Pydantic model. A unified user-update request class is deferred to a future task.

Parameters: `user_id`, `username`, `account_type: UserType`, `visibility: Literal["private","public"]`, `location_lat: float`, `location_lon: float`, `profile_picture_url: str | None = None`.

Logic:
1. `get_item` → 404 if missing, 409 if already `ENABLED`
2. `update_item`: SET status=ENABLED, all profile fields; REMOVE ttl
3. Return updated profile

`RegisterRequest` and `ProfilePatchRequest` gain `visibility: str | None = None` (optional, backwards-compatible).

### API Gateway — `terraform/modules/apigateway/apigateway.tf`

One route added to `local.routes`:

```
POST /user/complete-registration
  target: user service (host.docker.internal:3001)
  authorizer: Cognito (required)
```

### Frontend — `complete-profile.tsx`

Full redesign. Collects:

| Field | Input type | Required |
|---|---|---|
| Username | Text input (3–30 chars, `[a-zA-Z0-9_-]`) | Yes |
| Account type | 3-button selector: NORMAL / INFLUENCER / BUSINESS | Yes |
| Visibility | 2-button toggle: PRIVATE / PUBLIC | Yes |
| Profile picture | Image picker → presigned upload (`POST /user/media/profile-upload-url`) | No |

On submit: validate form → request device location → if denied alert + navigate to `/welcome` → if INFLUENCER/BUSINESS navigate to `/subscription` passing all panel 2 params → else `POST /user/complete-registration` → `updateUser({ is_new_user: false })` → `/(tabs)`.

`Skip for now` removed.

**`subscription.tsx`** — replace `signUp()` call with `POST /user/complete-registration` (Cognito user already exists from Lambda step).  
**`AuthContext.tsx`** — no changes.  
**`_layout.tsx`** — no changes.

---

## Affected Components

| Component | Change |
|---|---|
| `terraform/modules/google_auth_lambda/lambda/google_auth/handler.py` | Disabled stub init, status-aware existing check |
| `microservices/user/main.py` | New endpoint, new model, visibility field on existing models |
| `terraform/modules/apigateway/apigateway.tf` | New route |
| `app/complete-profile.tsx` | Full redesign |
| `app/subscription.tsx` | Replace `signUp()` with `POST /user/complete-registration` |
| `microservices/test/test_user_service.py` | Tests for new endpoint |
| `microservices/test/test_google_auth_lambda.py` | Tests for disabled stub logic |

---

## Out of Scope

- Authorization enforcement for disabled users on other endpoints (TTL + FE routing trust is the mitigation)
- Credentials-based signup/login removal (separate task)
- Unified user-update request class (deferred; `complete-registration` uses individual Body params for now)
