# Google SSO-Only Auth Refactor — Design Spec

**Date:** 2026-05-09
**Branch:** fix/registration_system
**Scope:** Remove credential-based signup and login; make Google SSO the sole auth path; move location permission to registration submit time; establish a clean registration ↔ subscription contract.

---

## Problem

The auth system has two parallel paths: credentials (Cognito username/password) and Google SSO. Credentials are being dropped entirely. The credential path is woven into the landing page, AuthContext, subscription screen, and two backend endpoints, leaving dead code and unclear ownership boundaries. Location permission is also requested too early — inside `signInWithGoogle` with a silent fallback — instead of at profile completion time with hard cancellation on denial.

---

## Goals

1. Google SSO is the only way to create an account or sign in.
2. The `welcome` screen presents a single CTA.
3. Location permission is requested at `complete-profile` submit time; denial cancels registration.
4. The registration system hands a well-typed payload to the subscription screen and stops — `POST /user/complete-registration` is the exclusive seam between registration and subscription.
5. No zombie routes, no orphaned imports, no dead test coverage.

---

## Out of Scope

- Session invalidation completeness (Cognito `GlobalSignOut`, `GoogleSignin.signOut()`, device token deregistration) — pre-existing gap, separate task.
- `mock-pay` → `complete-registration` swap inside subscription — deferred to the subscription rewrite. The mock is known to drop `username` and `profile_picture_url` for INFLUENCER/BUSINESS; accepted until real payment is implemented.

---

## Registration ↔ Subscription Contract

This is the architectural seam locked by this refactoring.

**Registration owns:** collecting all profile fields, requesting location permission, and handing a complete payload to subscription.
**Subscription owns:** payment, then calling `POST /user/complete-registration` with that payload unchanged.

`complete-profile.tsx` passes exactly these params to `/subscription`:

```
user_id             string        Cognito sub
username            string        chosen in complete-profile
account_type        string        INFLUENCER | BUSINESS
visibility          string        public | private
location_lat        float         from device at submit time
location_lon        float         from device at submit time
profile_picture_url string | null  optional, S3 public URL
```

`role` is dropped (redundant alias for `account_type`). `location_lat`/`location_lon` are now real coordinates, not null — location is resolved before the payload is constructed.

When mock-pay is replaced, subscription rewrites its payment internals and calls `POST /user/complete-registration` with this payload. Registration is untouched.

---

## Changes

### `app/welcome.tsx` — rewrite

Replace the two CTA buttons ("CREATE ACCOUNT", "LOG IN") with a single "CONTINUE WITH GOOGLE" button. Design language (brutalist, black/purple palette, heavy typography) is preserved from the existing screen. The Expo Go guard (`Constants.appOwnership`) is removed — the app officially requires a native build.

### `app/signup.tsx` — deleted

### `app/login.tsx` — deleted

### `app/context/AuthContext.tsx` — prune

Remove:
- `import 'react-native-get-random-values'`
- `import * as Location from 'expo-location'`
- All `@aws-sdk/client-cognito-identity-provider` imports (`CognitoIdentityProviderClient`, `InitiateAuthCommand`, `SignUpCommand`, `AdminConfirmSignUpCommand`)
- `decodeJwtPayload` helper
- `CLIENT_ID`, `USER_POOL_ID` constants
- `fixLocalhost` helper, `COGNITO_ENDPOINT` constant, `cognitoClient` instance
- `signIn`, `signUp`, `verifyAndSignIn` functions
- `isExpoGo` constant and its guard inside `signInWithGoogle`
- `Platform.OS === 'web'` guard inside `signInWithGoogle`
- Location request block inside `signInWithGoogle` (the `let location_lat / location_lon` block, the `Location.hasServicesEnabledAsync` call, and the coords injected into the Lambda request body)
- Corresponding stubs in the default context value

`signInWithGoogle` after pruning: calls `GoogleSignin.signIn()`, POSTs `{ idToken }` to `/auth/google` (no location), stores the returned profile in user state. The Lambda stores `location_lat=0, location_lon=0` as placeholder in the DISABLED stub; `complete-registration` overwrites them with real coords.

Remaining context value: `{ user, isLoading, signInWithGoogle, signOut, updateUser }`.

### `app/_layout.tsx` — prune

- Remove `inLogin` and `inSignup` segment variables.
- Remove both from `inAuthGroup`.
- Remove `<Stack.Screen name="login" />` and `<Stack.Screen name="signup" />`.
- Remove Case 2 routing guard block (`if (user && (inLogin || inSignup))`).

`inAuthGroup` becomes: `inWelcome || inSubscription`.

### `app/profile.tsx` — prune

Remove `router.replace('/login')` from `handleLogout`. `signOut()` sets `user = null`; the `_layout.tsx` routing guard (Case 1) already redirects unauthenticated users to `/welcome`. The explicit navigate is redundant and points at a deleted route.

### `app/subscription.tsx` — prune

Remove the credential auth block:
- `signIn` from `useAuth` destructure
- `email`, `password` param reads from `useLocalSearchParams`
- `authenticateUser` function
- `useEffect` that calls `authenticateUser` on mount
- `authError` state and its setter
- The `VERIFY IDENTITY` render gate (`if (!user?.user_id)` branch)

The screen now always receives an authenticated user. No changes to the mock-pay call or payment UI.

### `app/complete-profile.tsx` — location permission + tighten subscription params

`handleContinue` gains a location permission step before branching on account type:

1. Call `Location.requestForegroundPermissionsAsync()`.
2. If denied: show alert ("Location permission is required to join Bubble") + `router.replace('/welcome')`. The TTL on the DISABLED stub cleans up the abandoned stub automatically.
3. If granted: call `Location.getCurrentPositionAsync()` to get `location_lat`, `location_lon`.
4. Use those coords in both paths:

**NORMAL path** — `POST /user/complete-registration` body:
```ts
{
    user_id: user.user_id,
    username,
    account_type: accountType,
    visibility: visibility.toLowerCase(),
    is_public: visibility === 'PUBLIC',
    location_lat,
    location_lon,
    ...(profilePicturePublicUrl ? { profile_picture_url: profilePicturePublicUrl } : {}),
}
```

**INFLUENCER/BUSINESS path** — params pushed to `/subscription`:
```ts
{
    user_id: user.user_id,
    username,
    account_type: accountType,
    visibility: visibility.toLowerCase(),
    location_lat,
    location_lon,
    ...(profilePicturePublicUrl ? { profile_picture_url: profilePicturePublicUrl } : {}),
}
```

`role` is removed from both. `isLoading` must be set to `false` before `router.replace('/welcome')` on denial to avoid a stuck spinner.

---

## Backend — User Service

### `POST /user/register` — deleted

Route handler deleted. `RegisterRequest` model is retained — it is still used by `PUT /profile`.

### `POST /user/ensure-profile` — deleted

Route handler deleted. This endpoint was only called by the credential `signIn` function in AuthContext.

No other routes, models, or modules are affected.

---

## Package Dependencies

### `@aws-sdk/client-cognito-identity-provider` — removed from `package.json`

All four SDK symbols were exclusive to the credential auth functions. No frontend callers remain after this refactoring.

### `react-native-get-random-values` — removed from `AuthContext.tsx` import

Only imported in `AuthContext.tsx` for the Cognito SDK. Confirm no other usages before removing from `package.json` (current grep shows none).

---

## Frontend Environment Variables

Remove from `scripts/sync-frontend-env.sh`:
- `EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT`
- `EXPO_PUBLIC_COGNITO_CLIENT_ID`
- `EXPO_PUBLIC_COGNITO_USER_POOL_ID`

These are no longer read by any frontend code. The underlying Terraform resources and Lambda environment variables are unchanged.

---

## Test Changes

### Deleted (with their screens)

- `app/__tests__/LoginScreen.test.tsx`
- `app/__tests__/LoginScreen.googleSignIn.test.tsx`
- `app/__tests__/LoginScreen.googleSignIn.expoGo.test.tsx`
- `app/__tests__/LoginScreen.googleSignIn.nullOwnership.test.tsx`

### Rewritten

- `app/__tests__/AuthContext.signInWithGoogle.expoGo.test.tsx` — Expo Go guard is removed from `signInWithGoogle`; rewrite to cover the unified SSO path (no platform gate, no location request).
- `app/__tests__/AuthContext.signInWithGoogle.nullOwnership.test.tsx` — same reason.

### Pruned

- `app/__tests__/test-utils.tsx` — remove `signIn`, `signUp`, `verifyAndSignIn` from shared mock context.
- `app/__tests__/NotificationContext.test.tsx` — remove Cognito SDK mock stubs and credential auth function mocks.
- `app/__tests__/Subscription.test.tsx` — remove tests covering `authenticateUser` and the `VERIFY IDENTITY` render gate.
- `app/__tests__/CompleteProfile.test.tsx` — simplify Cognito SDK mock boilerplate; add tests for location permission denied (alert shown, navigate to `/welcome`) and granted (coords passed to `complete-registration`).

### Unchanged

- `app/__tests__/AuthContext.signInWithGoogle.test.tsx`
- All other test files.

### Backend tests

- `microservices/test/test_user_service.py` — delete test classes/functions covering `POST /register` and `POST /ensure-profile`.

---

## Affected Components Summary

| Component | Change |
|---|---|
| `app/welcome.tsx` | Rewrite: single Google SSO CTA |
| `app/signup.tsx` | Deleted |
| `app/login.tsx` | Deleted |
| `app/context/AuthContext.tsx` | Remove credential auth, Cognito SDK, location request, platform guards |
| `app/_layout.tsx` | Remove login/signup segments and routing cases |
| `app/profile.tsx` | Remove explicit post-logout navigation |
| `app/subscription.tsx` | Remove credential auth block |
| `app/complete-profile.tsx` | Add location permission gate; pass real coords; drop `role` param |
| `app/__tests__/LoginScreen.*.test.tsx` (×4) | Deleted |
| `app/__tests__/AuthContext.signInWithGoogle.expoGo.test.tsx` | Rewritten |
| `app/__tests__/AuthContext.signInWithGoogle.nullOwnership.test.tsx` | Rewritten |
| `app/__tests__/test-utils.tsx` | Pruned |
| `app/__tests__/NotificationContext.test.tsx` | Pruned |
| `app/__tests__/Subscription.test.tsx` | Pruned |
| `app/__tests__/CompleteProfile.test.tsx` | Pruned + new location permission tests |
| `microservices/user/main.py` | Delete `POST /register` and `POST /ensure-profile` routes |
| `microservices/test/test_user_service.py` | Delete tests for deleted routes |
| `package.json` | Remove `@aws-sdk/client-cognito-identity-provider` |
| `scripts/sync-frontend-env.sh` | Remove three dead Cognito frontend env vars |

---

## Known Limitations (Deferred)

| Gap | Owner | Deferred to |
|---|---|---|
| Cognito token revocation on sign-out | AuthContext + Cognito | Auth lifecycle task |
| Google session sign-out on logout | AuthContext + GoogleSignin SDK | Auth lifecycle task |
| Device push token deregistration on logout | User service + AuthContext | Auth lifecycle task |
| `mock-pay` drops `username` and `profile_picture_url` for INFLUENCER/BUSINESS | subscription.tsx | Subscription rewrite |
