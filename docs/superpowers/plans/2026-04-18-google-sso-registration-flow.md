# Google SSO Two-Phase Registration — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement two-phase Google SSO registration with DISABLED/ENABLED user lifecycle, redesigned Panel 2 (`complete-profile.tsx`), and new `POST /user/complete-registration` endpoint wired through all stack layers.

**Architecture:** Lambda writes a DISABLED DynamoDB stub on first Google sign-in and returns `is_new_user=true`; User Service transitions to ENABLED on step-2 completion and removes the TTL; DynamoDB TTL at 1h purges abandoned stubs. API Gateway adds one Cognito-protected route. Frontend Panel 2 collects username, account type, visibility, optional profile picture, and required device location.

**Tech Stack:** Python/FastAPI (user service), Python/boto3/moto (Lambda + tests), Terraform/LocalStack (API Gateway), React Native/Expo (frontend).

**Spec:** `docs/superpowers/specs/2026-04-18-google-sso-registration-flow-design.md`

---

## File Map

| File | Action | Responsibility |
|---|---|---|
| `terraform/modules/google_auth_lambda/lambda/google_auth/handler.py` | Modify | Disabled stub init; status-aware existing check |
| `microservices/test/test_google_auth_lambda.py` | Modify | Add `TestDisabledStub` class; update `test_new_user_picture_stored_in_profile` |
| `microservices/user/main.py` | Modify | New `POST /user/complete-registration` endpoint; add `visibility` to existing models |
| `microservices/test/test_user_service.py` | Modify | Add `TestCompleteRegistration` class |
| `terraform/modules/apigateway/apigateway.tf` | Modify | Add `complete_registration` to user endpoints map |
| `app/complete-profile.tsx` | Replace | Panel 2: username, account type, visibility, image, location |
| `app/subscription.tsx` | Modify | Replace `signUp()` call with `POST /user/complete-registration` |
| `microservices/README.md` | Modify | Document new endpoint |

---

## Task 1 — Lambda: TDD (delegate to `tdd-micro-test-runner`)

**Files:**
- Modify: `microservices/test/test_google_auth_lambda.py`
- Modify (scaffold only): `terraform/modules/google_auth_lambda/lambda/google_auth/handler.py`

- [ ] **Step 1: Dispatch tdd-micro-test-runner**

```
service: google_auth_lambda
feature_description: >
  The Lambda's _ensure_dynamodb_profile function must:
  1. Write new user stubs with status="DISABLED" and ttl=int(time.time())+3600.
  2. NOT store profile_picture_url in the new stub.
  3. For existing profiles: return is_new_user=True if status=="DISABLED", False if status=="ENABLED".
  4. Not overwrite an existing DISABLED stub on repeat calls.

affected_files:
  - terraform/modules/google_auth_lambda/lambda/google_auth/handler.py
  - microservices/test/test_google_auth_lambda.py

context_delta: >
  New behavior only in _ensure_dynamodb_profile. Test file is at
  microservices/test/test_google_auth_lambda.py. Handler is at
  terraform/modules/google_auth_lambda/lambda/google_auth/handler.py.
  Tests use the existing `handler` fixture (see file top). Add a new
  TestDisabledStub class. Also update the existing test
  test_new_user_picture_stored_in_profile (in TestNewUserCreation) to assert
  "profile_picture_url" is NOT in the DynamoDB item (design change: picture
  is not stored in the disabled stub).
  
  New tests to write inside class TestDisabledStub:
    test_new_user_stub_status_is_disabled
    test_new_user_stub_has_ttl_roughly_one_hour_ahead
    test_new_user_stub_has_no_profile_picture_url
    test_existing_disabled_returns_is_new_user_true
    test_existing_disabled_stub_not_overwritten_on_repeat_call
    test_existing_enabled_returns_is_new_user_false
```

- [ ] **Step 2: Evaluate output — run gates**

```
Required fields present: status, tests_written, scaffold_files, test_command ✓/✗
Status == PASS ✓/✗
tests_written >= 6 entries ✓/✗
At least one test name contains "disabled", "missing", or "existing" ✓/✗
test_command starts with pytest ✓/✗
```

If any gate fails: re-run agent with same input + note the failing gate.

---

## Task 2 — Lambda: Robust Implementation (orchestrator)

**Files:**
- Modify: `terraform/modules/google_auth_lambda/lambda/google_auth/handler.py`

- [ ] **Step 1: Apply changes to `_ensure_dynamodb_profile`**

Replace the existing-profile early-return (currently `return user_id, existing, False`) and the `item` dict construction with:

```python
# existing-profile check — replace the current block:
if existing:
    is_new = existing.get("status") == "DISABLED"
    return user_id, existing, is_new

# item dict — replace current dict with this (profile_picture_url removed, status+ttl added):
item = {
    "PK": f"USER#{user_id}",
    "SK": "PROFILE",
    "username": name or email.split("@")[0],
    "email": email,
    "first_name": given_name,
    "last_name": family_name,
    "location_lat": _to_decimal(location_lat),
    "location_lon": _to_decimal(location_lon),
    "event_discovery_radius_km": 20,
    "account_type": "NORMAL",
    "created_at": datetime.now(timezone.utc).isoformat(),
    "auth_provider": "google",
    "google_sub": google_sub,
    "status": "DISABLED",
    "ttl": int(time.time()) + 3600,
}
```

- [ ] **Step 2: Run all Lambda tests**

```bash
cd microservices/test && source .venv/bin/activate
pytest test_google_auth_lambda.py -v
```

Expected: all tests pass including the new `TestDisabledStub` class.

- [ ] **Step 3: Commit**

```bash
git add terraform/modules/google_auth_lambda/lambda/google_auth/handler.py \
        microservices/test/test_google_auth_lambda.py
git commit -m "feat: lambda writes disabled stub on first google sign-in"
```

---

## Task 3 — User Service: TDD (delegate to `tdd-micro-test-runner`)

**Files:**
- Modify: `microservices/test/test_user_service.py`
- Modify (scaffold only): `microservices/user/main.py`

- [ ] **Step 1: Dispatch tdd-micro-test-runner**

```
service: user
feature_description: >
  New endpoint POST /user/complete-registration that transitions a DISABLED
  user profile to ENABLED. Accepts individual Body() params (no new Pydantic model):
  user_id (str), username (str), account_type (UserType), visibility ("private"|"public"),
  location_lat (float), location_lon (float), profile_picture_url (str|None=None).
  Logic:
    - 404 if profile not found
    - 409 if profile status is already "ENABLED"
    - update_item: SET status=ENABLED + all profile fields; REMOVE ttl attribute
    - return updated profile attributes

affected_files:
  - microservices/user/main.py
  - microservices/test/test_user_service.py

context_delta: >
  Add a TestCompleteRegistration class to test_user_service.py.
  Tests need a disabled stub in DynamoDB before calling the endpoint.
  Create it with this helper (add at top of file, after existing helpers):

    def _put_disabled_stub(user_id="u1", **overrides):
        from decimal import Decimal
        import boto3, time
        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("Users")
        item = {
            "PK": f"USER#{user_id}",
            "SK": "PROFILE",
            "status": "DISABLED",
            "ttl": int(time.time()) + 3600,
            "email": overrides.get("email", f"{user_id}@example.com"),
            "username": "tmp",
            "first_name": "",
            "last_name": "",
            "location_lat": Decimal("0"),
            "location_lon": Decimal("0"),
            "account_type": "NORMAL",
        }
        table.put_item(Item=item)

    def _complete_payload(**overrides):
        base = {
            "user_id": "u1",
            "username": "alice",
            "account_type": "NORMAL",
            "visibility": "public",
            "location_lat": 48.8566,
            "location_lon": 2.3522,
        }
        base.update(overrides)
        return base

  Tests to write inside class TestCompleteRegistration:
    test_complete_registration_success
    test_complete_registration_sets_status_enabled
    test_complete_registration_removes_ttl
    test_complete_registration_already_enabled_returns_409
    test_complete_registration_missing_profile_returns_404
    test_complete_registration_sets_profile_picture_when_provided
```

- [ ] **Step 2: Evaluate output — run gates**

```
Required fields present: status, tests_written, scaffold_files, test_command ✓/✗
Status == PASS ✓/✗
tests_written >= 5 entries ✓/✗
At least one test name contains "missing", "enabled", or "error" ✓/✗
test_command starts with pytest ✓/✗
```

If any gate fails: re-run agent with same input + note the failing gate.

---

## Task 4 — User Service: Robust Implementation (orchestrator)

**Files:**
- Modify: `microservices/user/main.py`

- [ ] **Step 1: Add `visibility` to existing models**

In `RegisterRequest`, add after `first_name`:
```python
visibility: str | None = None
```

In `ProfilePatchRequest`, add after `account_type`:
```python
visibility: str | None = None
```

- [ ] **Step 2: Add `visibility` to `patch_profile` update expression**

In `patch_profile`, after the `account_type` block, add:
```python
if updates.visibility is not None:
    update_expression_parts.append("visibility = :visibility")
    expression_values[":visibility"] = updates.visibility
```

- [ ] **Step 3: Add `POST /user/complete-registration` endpoint**

Extend the existing import lines in `main.py`:
- `from fastapi import FastAPI, APIRouter, HTTPException, Request` → add `Body`
- `from decimal import Decimal, InvalidOperation` is already present ✓
- Add new line: `from typing import Literal`

Add endpoint after `patch_profile`:
```python
@router.post("/complete-registration")
def complete_registration(
    user_id: str = Body(...),
    username: str = Body(...),
    account_type: UserType = Body(...),
    visibility: Literal["private", "public"] = Body(...),
    location_lat: float = Body(...),
    location_lon: float = Body(...),
    profile_picture_url: str | None = Body(None),
):
    existing = users_table.get_item(
        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
    ).get("Item")
    if not existing:
        raise HTTPException(status_code=404, detail="User profile not found")
    if existing.get("status") == "ENABLED":
        raise HTTPException(status_code=409, detail="Registration already complete")

    update_parts = [
        "#st = :status",
        "username = :username",
        "account_type = :account_type",
        "visibility = :visibility",
        "location_lat = :lat",
        "location_lon = :lon",
    ]
    expr_values = {
        ":status": "ENABLED",
        ":username": username,
        ":account_type": account_type.value,
        ":visibility": visibility,
        ":lat": Decimal(str(location_lat)),
        ":lon": Decimal(str(location_lon)),
    }
    if profile_picture_url is not None:
        update_parts.append("profile_picture_url = :pic")
        expr_values[":pic"] = _normalize_media_url(profile_picture_url)

    response = users_table.update_item(
        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"},
        UpdateExpression="SET " + ", ".join(update_parts) + " REMOVE #ttl",
        ExpressionAttributeNames={"#st": "status", "#ttl": "ttl"},
        ExpressionAttributeValues=expr_values,
        ReturnValues="ALL_NEW",
    )
    return response["Attributes"]
```

- [ ] **Step 4: Run all user service tests**

```bash
cd microservices/test && source .venv/bin/activate
pytest test_user_service.py -v
```

Expected: all tests pass including the new `TestCompleteRegistration` class.

- [ ] **Step 5: Commit**

```bash
git add microservices/user/main.py microservices/test/test_user_service.py
git commit -m "feat: add POST /user/complete-registration endpoint"
```

---

## Task 5 — API Gateway: New Route (delegate to `terraform-engineer`)

**Files:**
- Modify: `terraform/modules/apigateway/apigateway.tf`

- [ ] **Step 1: Dispatch terraform-engineer**

```
scope: terraform/modules/apigateway
change_description: >
  Add one new endpoint to the user service in local.microservices inside
  terraform/modules/apigateway/apigateway.tf. The file uses a map-of-maps
  structure where each service has a path and endpoints object. Add
  complete_registration to user.endpoints:

    complete_registration = {
      path    = "complete-registration"
      methods = ["POST"]
    }

  This endpoint must NOT be in the public_method_keys set — it requires
  Cognito authorisation (same as all non-public routes). No other file
  changes are needed.
```

- [ ] **Step 2: Evaluate output — run gates**

```
Required fields present: status, files_changed, resources_affected, validation ✓/✗
Status == COMPLETE ✓/✗
validation shows fmt ✅ ✓/✗
validation shows validate ✅ ✓/✗
plan does not contain unexpected "destroy" ✓/✗
```

---

## Task 6 — Terraform Validation (delegate to `terraform-tester`)

**Files:** reads current terraform state

- [ ] **Step 1: Dispatch terraform-tester**

```
scope: terraform/modules/apigateway
apply_required: true
```

- [ ] **Step 2: Evaluate output — run gates**

```
Required fields present: status, total_tests, passed, failed ✓/✗
failed == 0 ✓/✗
total_tests >= 3 ✓/✗
integration_paths_tested non-empty ✓/✗
```

---

## Task 7 — Frontend: Panel 2 + Subscription (delegate to `frontend-expert`)

**Files:**
- Replace: `app/complete-profile.tsx`
- Modify: `app/subscription.tsx`

- [ ] **Step 1: Dispatch frontend-expert**

```
scope: app/complete-profile.tsx (full replace), app/subscription.tsx (modify handlePaymentAndSignUp)
change_description: >
  1. Replace complete-profile.tsx (Panel 2) — full redesign. Keep the existing
     brutalist brand style (black bg, purple #8B2CFF, white text, rounded inputs)
     matching signup.tsx/login.tsx. Collect:
       - Username: text input, validated 3-30 chars [a-zA-Z0-9_-]
       - Account type: 3-button selector NORMAL / INFLUENCER / BUSINESS
         (same selector style as current signup.tsx roleContainer)
       - Visibility: 2-button toggle PRIVATE / PUBLIC
         (same toggle style as current signup.tsx visibilityContainer)
       - Profile picture: optional image picker using expo-image-picker
         → on pick: POST /user/media/profile-upload-url, then PUT to presigned
           URL, store returned public_url
     On submit:
       a. Validate form (username format, required fields)
       b. Request foreground location (expo-location)
          → denied: Alert.alert explaining location is central to the service,
            then router.replace('/welcome')
          → granted:
            - if account_type INFLUENCER or BUSINESS:
                router.push('/subscription', { username, account_type,
                  visibility, location_lat, location_lon,
                  profile_picture_url (if set), role: account_type })
            - else:
                POST /user/complete-registration via authenticatedFetch with
                  { user_id: user.user_id, username, account_type, visibility,
                    location_lat, location_lon, profile_picture_url }
                on success: updateUser({ is_new_user: false })
                            router.replace('/(tabs)')
     Remove "Skip for now" button entirely.
     Use user.token from useAuth() for authenticatedFetch calls.
     Import authenticatedFetch from @/utils/apiClient (same as current file).

  2. Modify subscription.tsx — replace handlePaymentAndSignUp body:
     Currently calls signUp(...) which is wrong (Cognito user already exists).
     Replace with authenticatedFetch to POST /user/complete-registration:
       const { user } = useAuth();  // add to existing destructure
       const response = await authenticatedFetch(
         '/user/complete-registration',
         user.token,
         {
           method: 'POST',
           body: JSON.stringify({
             user_id: user.user_id,
             username: params.username,
             account_type: params.role,
             visibility: params.visibility,
             location_lat: parseFloat(params.location_lat as string) || 0,
             location_lon: parseFloat(params.location_lon as string) || 0,
             profile_picture_url: params.profile_picture_url || undefined,
           }),
         }
       );
       updateUser({ is_new_user: false });
       router.replace('/(tabs)');
     Import authenticatedFetch from @/utils/apiClient.
     Import updateUser from useAuth().

context_delta: >
  New backend endpoint: POST /user/complete-registration
  Body (JSON): { user_id, username, account_type, visibility,
                 location_lat, location_lon, profile_picture_url? }
  Returns updated profile on 200, 404 if not found, 409 if already enabled.
  Presigned upload URL: POST /user/media/profile-upload-url
  Body: { user_id, file_name, content_type? }
  Returns: { upload_url, public_url }
```

- [ ] **Step 2: Evaluate output — run gates**

```
Required fields present: status, files_changed, components_affected,
                          patterns_applied ✓/✗
Status == COMPLETE ✓/✗
files_changed contains app/complete-profile.tsx and app/subscription.tsx ✓/✗
No hardcoded localhost/IP in fetch calls ✓/✗
Lint passed ✓/✗
```

---

## Task 8 — Frontend Testing (delegate to `mobile-testing-specialist`)

**Files:**
- Create/Modify: test files under `app/__tests__/`

- [ ] **Step 1: Dispatch mobile-testing-specialist**

```
scope: app/complete-profile.tsx, app/subscription.tsx
test_mode: UNIT
test_description: >
  Unit tests for the redesigned CompleteProfileScreen:
  - renders username input, account type selector, visibility toggle, submit button
  - submit with missing username shows validation error
  - location denied shows alert and does not call complete-registration
  - NORMAL account type calls complete-registration directly on submit
  - INFLUENCER account type navigates to /subscription instead of calling endpoint
  - successful complete-registration calls updateUser and navigates to /(tabs)
  Unit tests for the modified subscription handlePaymentAndSignUp:
  - calls authenticatedFetch to /user/complete-registration with correct params
  - on success: calls updateUser({ is_new_user: false }) and navigates to /(tabs)

implementation_source: >
  frontend-expert replaced complete-profile.tsx with Panel 2 collecting
  username/account_type/visibility/profile_picture/location.
  subscription.tsx handlePaymentAndSignUp now calls POST /user/complete-registration
  via authenticatedFetch instead of signUp().
```

- [ ] **Step 2: Evaluate output — run gates**

```
Required fields present: status, test_mode, unit_tests ✓/✗
Status == ALL_PASS ✓/✗
unit_tests.total >= 2 ✓/✗
At least one test name contains "invalid", "empty", "error",
  "missing", "denied", or "failure" ✓/✗
No hardcoded localhost in test files ✓/✗
```

---

## Task 9 — README Update (orchestrator)

**Files:**
- Modify: `microservices/README.md`

- [ ] **Step 1: Add endpoint to microservices/README.md**

Find the user service endpoint table and add:

```
| POST | /user/complete-registration | Transition a DISABLED stub to ENABLED; sets username, account_type, visibility, location. Requires Cognito JWT. |
```

- [ ] **Step 2: Commit**

```bash
git add microservices/README.md
git commit -m "docs: document POST /user/complete-registration in microservices README"
```
