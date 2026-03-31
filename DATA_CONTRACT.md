# Google OAuth Data Contract

## Backend Response (Lambda /auth/google)

### Success Response (HTTP 200)
```json
{
    "user_id": "string (Google sub, stable user identifier)",
    "email": "string (verified Google email)",
    "first_name": "string (from given_name claim)",
    "last_name": "string (from family_name claim)",
    "profile_picture_url": "string (from picture claim, may be empty)",
    "IdToken": "string (Cognito JWT for app authentication)",
    "AccessToken": "string (Cognito JWT for API calls)",
    "RefreshToken": "string (Cognito JWT for token renewal)",
    "ExpiresIn": 3600,
    "is_new_user": false
}
```

### Error Responses
- **HTTP 400**: Missing or invalid `idToken` in request body
- **HTTP 401**: Token validation failed (signature, claims, expiry, etc.)
- **HTTP 500**: Internal error (Cognito unavailable, DynamoDB write failed, etc.)

All error responses include:
```json
{
    "error": "string (human-readable error message)",
    "code": "string (machine code like MISSING_ENV_VARS, VALIDATION_ERROR, INTERNAL_ERROR)"
}
```

## Frontend Request (React Native AuthContext)

```typescript
POST /auth/google
Content-Type: application/json

{
    "idToken": "string (required, from GoogleSignin.signIn())",
    "location_lat": "number (optional, device GPS latitude)",
    "location_lon": "number (optional, device GPS longitude)"
}
```

## Frontend State Management (AuthContext)

After successful 200 response, frontend updates global auth state:
```typescript
{
    user_id: "string",
    email: "string",
    first_name: "string",
    last_name: "string",
    profile_picture_url: "string",
    token: "string (IdToken)",
    accessToken: "string (AccessToken)",
    refreshToken: "string (RefreshToken)"
}
```

This state is:
- Persisted to async storage (optional)
- Used to populate Profile screen display
- Sent in Authorization headers for subsequent API calls

---

## Backend Processing Checklist

✅ **Environment Variables Initialized Safely**
- [ ] `COGNITO_USER_POOL_ID` loaded with `.get()`, not `["..."]`
- [ ] `COGNITO_CLIENT_ID` loaded with `.get()`, not `["..."]`
- [ ] `GOOGLE_CLIENT_ID` loaded with `.get()`, not `["..."]`
- [ ] All required vars validated at start of `lambda_handler()` before any processing
- [ ] Missing vars trigger 500 error with clear `MISSING_ENV_VARS` code

✅ **Token Verification**
- [ ] JWT decoded without signature verification (dev-bypass mode)
- [ ] All required claims extracted: email, sub, given_name, family_name, picture
- [ ] Missing fields provided with safe defaults (not None)
- [ ] [VERIFY_TOKEN] logs printed at every step

✅ **Cognito User Management**
- [ ] User lookup by email (AdminGetUser)
- [ ] New user creation if not found (AdminCreateUser)
- [ ] Password set to permanent (AdminSetUserPassword)
- [ ] [COGNITO_USER] logs printed for lookup/create decisions

✅ **DynamoDB Profile Storage**
- [ ] User profile created with PK=`USER#{google_sub}`, SK=`PROFILE`
- [ ] All contact fields stored: email, first_name, last_name, profile_picture_url
- [ ] Location coordinates stored as Decimal
- [ ] Profile linked to auth_provider="google" and google_sub
- [ ] [DYNAMODB] logs printed for item creation

✅ **Token Generation**
- [ ] AdminInitiateAuth called with ADMIN_USER_PASSWORD_AUTH flow
- [ ] All three tokens extracted: AccessToken, IdToken, RefreshToken
- [ ] ExpiresIn included (typically 3600 seconds)
- [ ] [COGNITO_AUTH] logs verify response structure

✅ **Response Assembly**
- [ ] Response payload includes all 9 required fields
- [ ] All Decimal objects (from DynamoDB) converted to float
- [ ] Response serialized to JSON (not string/bytes)
- [ ] [HANDLER] logs show each step with ✓ checkmarks

✅ **Error Handling**
- [ ] All exceptions caught and returned as JSON 400/401/500 responses
- [ ] Error codes included: MISSING_ENV_VARS, VALIDATION_ERROR, INTERNAL_ERROR
- [ ] Full tracebacks printed before returning error
- [ ] No bare exception raises to API Gateway (always return proper AWS_PROXY response)

---

## Frontend Response Handling Checklist

✅ **Safe Response Parsing**
- [ ] Read `response.text()` first (not `response.json()`)
- [ ] Check for empty string before JSON.parse()
- [ ] Wrap JSON.parse() in try/catch
- [ ] Log raw response before parsing for debugging

✅ **Error Reporting**
- [ ] Check `response.ok` after parsing JSON
- [ ] If !ok, throw error with backend's error message
- [ ] Display user-friendly alert
- [ ] Log full error message to console

✅ **State Management**
- [ ] Extract all 8 fields from response: user_id, email, first_name, last_name, profile_picture_url, token, accessToken, refreshToken
- [ ] Update global user context with all fields
- [ ] Navigate to authenticated screen (Feed/Profile)

---

## Testing Checklist

Perform these manual tests to validate the entire flow:

1. **Preflight Validation**
   - [ ] Trigger "missing COGNITO_USER_POOL_ID" by temporarily removing that env var
   - [ ] Verify Lambda returns 500 with code="MISSING_ENV_VARS"
   - [ ] Verify frontend shows clear error message

2. **Happy Path (DEV_BYPASS mode)**
   - [ ] Press "Sign In with Google" on iOS app
   - [ ] Google authentication flow completes
   - [ ] idToken obtained
   - [ ] POST /auth/google sent with idToken + location
   - [ ] Backend returns 200 with all 9 fields
   - [ ] Frontend parses JSON successfully
   - [ ] Global auth state updated
   - [ ] Navigate to Profile screen
   - [ ] Profile displays: picture, "FIRST LAST", email, user_id

3. **Docker Logs Validation**
   - [ ] All [INIT] logs print at container start
   - [ ] All [VERIFY_TOKEN] logs print during token verification
   - [ ] All [COGNITO_USER] logs print during user lookup/create
   - [ ] All [DYNAMODB] logs print during profile creation
   - [ ] All [COGNITO_AUTH] logs print during token generation
   - [ ] All [HANDLER] logs print with ✓ checkmarks for each step
   - [ ] [HANDLER] final line shows "SUCCESS"

4. **Error Case Validation**
   - [ ] Temporarily set GOOGLE_CLIENT_ID to invalid value
   - [ ] idToken validation should fail
   - [ ] Backend returns 401 with proper error message
   - [ ] Frontend displays error alert

---

## Deployment Steps

1. **Update Lambda Code**
   ```bash
   cd /Users/sohith/Desktop/team-2
   terraform apply -target="module.google_auth_lambda"
   ```
   Expect: `Apply complete! Resources: 1 changed (Lambda function updated)`

2. **Restart LocalStack**
   ```bash
   docker-compose down
   docker-compose up -d localstack
   sleep 5
   terraform apply -target="module.google_auth_lambda"
   ```

3. **Check Docker Logs**
   ```bash
   docker logs localstack-main 2>&1 | tail -100 | grep -E "\[INIT\]|\[VERIFY\]|\[COGNITO\]|\[DYNAMODB\]|\[HANDLER\]"
   ```

4. **Test Frontend**
   - Stop current Expo CLI: `Ctrl+C`
   - Rebuild and run: `npx expo run:ios`
   - Trigger Google Sign-In

---

## Success Criteria

✅ Backend returns HTTP 200 with valid JSON containing all 9 required fields
✅ Frontend successfully parses response and updates global auth state
✅ Profile screen displays user avatar, name, email, user_id correctly
✅ Docker logs show clean execution with no errors or missing fields
✅ [HANDLER] summary line shows "SUCCESS - Returning 200 response"
