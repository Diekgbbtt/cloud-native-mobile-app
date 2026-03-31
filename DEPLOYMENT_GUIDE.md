# Google OAuth Flow - Complete Fixes & Deployment Guide

## Summary of Changes

### 1. **Python Lambda Handler (`handler.py`) - BULLETPROOF REDESIGN**

#### Issue
- Unsafe environment variable access at module load time with `os.environ["..."]`
- This caused KeyError crashes before Lambda could even boot
- Manifested as "NoneType object is not subscriptable" at API Gateway

#### Fixes Applied
✅ **Safe Environment Variable Loading**
- Changed all `os.environ["VAR"]` to `os.environ.get("VAR", default)`
- Added comprehensive initialization logging [INIT] with all env var values
- Clients boto3 initialized with proper endpoint URLs for LocalStack

✅ **Pre-Flight Validation in lambda_handler()**
- First step checks if all required vars are set
- Returns 500 with code="MISSING_ENV_VARS" if anything is missing
- Prevents cryptic errors downstream

✅ **Enhanced Logging Throughout**
- **[INIT]**: Prints during container boot with all config values
- **[VERIFY_TOKEN]**: Token decoding, claim validation, dev-bypass info
- **[COGNITO_USER]**: User lookup/creation decisions
- **[DYNAMODB]**: Profile creation/retrieval confirmation
- **[COGNITO_AUTH]**: Token generation and structure validation
- **[HANDLER]**: 5-step orchestration with ✓ checkmarks for each step

✅ **Strict JSON Response Contract**
- Every execution path returns `{"statusCode": int, "headers": dict, "body": JSON_string}`
- All Decimal objects (from DynamoDB) explicitly converted to float
- Error responses include both "error" message and "code" for programmatic handling
- Response body is never empty, null, or malformed

✅ **Defensive Parsing**
- `json.loads(event.get("body") or "{}")` wraps request parsing
- Type checks on every response object (dict vs None)
- Traceback printed for all exceptions before returning error

### 2. **Data Contract (`DATA_CONTRACT.md`)**

Complete specification of:
- Success response format (HTTP 200, all 9 required fields)
- Error response format (400/401/500 with code and message)
- Frontend request format (idToken, location_lat, location_lon)
- Frontend state management expectations
- Complete testing checklist for validation

### 3. **Frontend (AuthContext.tsx) - Already Bulletproof**

✅ Confirmed working correctly:
- Response parsing with `response.text()` first
- Safe JSON.parse() with try/catch
- User state update with all required fields
- Error handling with user alerts

No changes needed - frontend is ready.

---

## Deployment Instructions

### Step 1: Verify Terraform Configuration
```bash
cd /Users/sohith/Desktop/team-2

# Check that google_auth_lambda module is called correctly
grep -A 12 'module "google_auth_lambda"' terraform/environments/dev/main.tf
```

Expected output shows all env vars being passed from cognito and apigateway modules.

### Step 2: Deploy Lambda with Updated Code
```bash
# Deploy just the google_auth_lambda module
terraform apply -target="module.google_auth_lambda"
```

Expected output:
```
module.google_auth_lambda.aws_lambda_function.google_auth: Modifying... [id=google_auth]
module.google_auth_lambda.aws_lambda_function.google_auth: Modifications complete after Xs [id=google_auth]

Apply complete! Resources: 1 changed
```

**Note**: If you get "Stage already exists" error, run:
```bash
terraform destroy -target="module.google_auth_lambda.aws_api_gateway_stage.google_auth_stage"  # Only if exists
terraform apply -target="module.google_auth_lambda"
```

### Step 3: Verify Lambda Initialization in Docker Logs
```bash
# Wait 2-3 seconds for Lambda to be invoked and initialize
sleep 3

# Check for [INIT] logs
docker logs localstack-main 2>&1 | grep -E "\[INIT\]" | tail -20
```

Expected logs:
```
[INIT] Lambda initializing...
[INIT] COGNITO_USER_POOL_ID: <pool-id>
[INIT] COGNITO_CLIENT_ID: <client-id>
[INIT] GOOGLE_CLIENT_ID: dev-bypass
[INIT] USERS_TABLE: Users
[INIT] AWS_REGION: eu-west-3
[INIT] DYNAMODB_ENDPOINT: http://host.docker.internal:4566
[INIT] COGNITO_ENDPOINT: http://host.docker.internal:4566
[INIT] DEV_BYPASS mode: True
[INIT] Creating boto3 clients...
[INIT] Clients initialized successfully
```

### Step 4: Rebuild and Test Frontend

#### Clear previous build cache
```bash
npx expo prebuild --clean
```

#### Rebuild iOS app
```bash
npx expo run:ios
```

This rebuilds the entire iOS app and opens Xcode Simulator.

#### Test Google Sign-In Flow

1. App loads and shows login screen
2. Tap "Sign in with Google"
3. Google authentication prompt appears
4. Authenticate with test Google account
5. App requests location permission (allow it)
6. Observe in Xcode console for backend response

#### Monitor Backend Logs While Testing

In another terminal, watch the Docker logs in real-time:
```bash
docker logs -f localstack-main 2>&1 | grep -E "\[INIT\]|\[VERIFY\]|\[COGNITO\]|\[DYNAMODB\]|\[HANDLER\]|ERROR|error|Traceback"
```

### Step 5: Validate Success

✅ **In Xcode Console** (Expo logs):
- "RAW BACKEND RESPONSE:" prints JSON with all 9 fields
- Response Status: 200
- No JSON.parse() errors

✅ **In Docker Logs**:
- [VERIFY_TOKEN] shows JWT decoded successfully
- [COGNITO_USER] shows user lookup/create
- [DYNAMODB] shows profile created
- [COGNITO_AUTH] shows tokens obtained
- [HANDLER] shows all 5 steps with ✓ checkmarks
- Final line: "[HANDLER] ✓✓✓ SUCCESS - Returning 200 response"

✅ **In the iOS Simulator**:
- App navigates to Feed/Profile screen
- Profile screen displays:
  - User avatar/picture
  - "FIRST LAST" (uppercase) as name
  - Email address
  - User ID

---

## Troubleshooting

### Issue: "NoneType object is not subscriptable"
**Cause**: Lambda isn't initializing due to missing env vars
**Fix**: Check Docker logs for [INIT] section. If missing, Lambda module isn't being deployed correctly.
```bash
terraform destroy -target="module.google_auth_lambda" && terraform apply -target="module.google_auth_lambda"
```

### Issue: [HANDLER] logs don't appear
**Cause**: Lambda crashing before even reaching handler
**Fix**: Check Docker logs immediately after the [INIT] section for Python tracebacks
```bash
docker logs localstack-main 2>&1 | tail -200 | grep -A 10 "Traceback"
```

### Issue: Empty response body (0 bytes)
**Cause**: Old version of handler without Decimal conversion
**Fix**: Verify line count in handler.py increased (should be ~500+ lines vs old ~350)
```bash
wc -l terraform/modules/google_auth_lambda/lambda/google_auth/handler.py
```

### Issue: JSON parse error on frontend
**Cause**: Backend returning non-JSON (plain text error message)
**Fix**: 
1. Check Response Status and Headers logged in console
2. If status is still 500, full stack trace will be in Docker logs
3. Search logs for exception type (ValueError, KeyError, AttributeError, etc.)

---

## Rollback Plan

If something breaks after deployment:

```bash
# View git history of changes
git log --oneline terraform/modules/google_auth_lambda/

# Restore previous version of handler.py
git checkout HEAD~1 -- terraform/modules/google_auth_lambda/lambda/google_auth/handler.py

# Redeploy
terraform apply -target="module.google_auth_lambda"
```

---

## Next Steps After Success

1. ✅ Add frontend token refresh logic using RefreshToken
2. ✅ Implement persistent auth state in AsyncStorage
3. ✅ Add email/password sign-up flow to Cognito
4. ✅ Implement profile editing form to update DynamoDB
5. ✅ Add logout functionality (clear auth state + sign out from Cognito)

---

## Files Changed

- **terraform/modules/google_auth_lambda/lambda/google_auth/handler.py**
  - 🔴 Removed: Unsafe `os.environ["VAR"]` declarations
  - 🟢 Added: Safe `.get()` with initialization logging
  - 🟢 Added: Pre-flight validation in lambda_handler()
  - 🟢 Added: Comprehensive [INIT]/[VERIFY_TOKEN]/[COGNITO_*]/[HANDLER] logging
  - 🟢 Added: Strict response format validation
  - 🟢 Enhanced: Error handling with error codes

- **DATA_CONTRACT.md** (NEW)
  - Complete specification of backend/frontend contract
  - Testing checklist with 4 validation scenarios
  - Success criteria and deployment steps

---

## Quick Reference: Log Prefixes

During a successful request, you'll see this flow:

```
[HANDLER] ===== New Request =====
[HANDLER] Preflight validation passed ✓
[HANDLER] ➜ Step 1: Verifying Google idToken
[VERIFY_TOKEN] Starting verification...
[VERIFY_TOKEN] ✓ JWT successfully decoded
[VERIFY_TOKEN] ✓✓✓ All validations passed
[HANDLER] ✓ Token verification complete
[HANDLER] ➜ Step 2: Creating/updating Cognito user
[COGNITO_USER] Looking up user...
[COGNITO_USER] ✓ User created: user@example.com
[HANDLER] ✓ Cognito user created/updated
[HANDLER] ➜ Step 3: Upserting DynamoDB profile
[DYNAMODB] Ensuring profile exists...
[DYNAMODB] ✓ Profile created successfully
[HANDLER] ✓ DynamoDB profile upserted
[HANDLER] ➜ Step 4: Obtaining Cognito JWT tokens
[COGNITO_AUTH] Attempting AdminInitiateAuth...
[COGNITO_AUTH] ✓ Tokens obtained successfully
[HANDLER] ✓ Cognito tokens obtained
[HANDLER] ➜ Step 5: Building response payload
[HANDLER] Response payload keys: ['user_id', 'email', 'first_name', ...]
[HANDLER] ➜ Step 6: Converting Decimal objects...
[HANDLER] ✓ Decimal conversion complete
[HANDLER] ➜ Step 7: Serializing to JSON
[HANDLER] ✓ JSON serialization successful (XXX bytes)
[HANDLER] ✓✓✓ SUCCESS - Returning 200 response
```

If you see any lines missing from this sequence, it indicates where the error occurred.
