# Instructions on how to run the setup:

> **Platform:** Linux and macOS are the primary supported platforms. Windows users must run all shell commands through **Git Bash** or **WSL** — PowerShell and CMD are not supported.

Make sure these are installed:
Docker
Terraform
npm

# LocalStack and Project Setup Guide

### 1.1 Starting the Container

The container **must** be named `localstack-main` — the seeding scripts rely on this name to copy files into the container and execute commands inside it.

Set your auth token once, then use the startup script (it prunes stale Lambda images before starting):

```bash
export LOCALSTACK_AUTH_TOKEN=<your-localstack-auth-token>
bash scripts/start-localstack.sh
```

Or if you have LocalStack installed locally:
```bash
LOCALSTACK_EXTRA_CORS_ALLOWED_ORIGINS="*" LOCALSTACK_EXTRA_CORS_ALLOWED_HEADERS="*" localstack start -d
```

> **Note:** `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` are stale placeholder values — LocalStack does not enforce real credentials. `LOCALSTACK_AUTH_TOKEN` is required to activate the Pro features. The `--platform` flag is not needed and should be omitted unless cross-platform emulation is explicitly required.

## Clone the repository and run Terraform.

```
git clone https://github.com/asefs26/team-2.git
cd team-2/terraform/environments/dev

terraform init
terraform apply --auto-approve

```
## Run the frontend


```
# From the root directory /team-2

npm install
npm start --clear

# You can login into the app with following details:
email    : test.user@example.com
password : TestPass123A

```

## Auth flow

The app supports two sign-in methods: **Email/Password (Cognito)** and **Google Sign-In**.

### Token lifecycle and silent refresh

Cognito tokens expire after 1 hour (`id_token_validity = 1`). The app handles expiry transparently:

- On every sign-in (both flows), the Cognito `RefreshToken` is persisted to AsyncStorage under the key `refresh_token`. It is removed on sign-out.
- `utils/apiClient.ts` (`authenticatedFetch`) intercepts any **401 or 403** response. It reads `refresh_token` from AsyncStorage and calls Cognito `REFRESH_TOKEN_AUTH` to obtain a new `IdToken`.
- On success the new `IdToken` is pushed back into `AuthContext` state via `updateUser` so all components immediately use the fresh token.
- The original request is retried once with the new token. If the retry is still 401/403, or if the refresh call itself fails, `authenticatedFetch` throws `"Session expired. Please sign in again."` — callers must handle this (e.g. show an alert, redirect to login).
- Direct `fetch` calls that do **not** go through `authenticatedFetch` are **not** covered by silent refresh.

### Email/Password Sign-In

`signIn` in `app/context/AuthContext.tsx` calls Cognito `USER_PASSWORD_AUTH` flow. On success it stores the `IdToken` as `user.token` and persists the `RefreshToken` to AsyncStorage.

If Cognito returns `UserNotConfirmedException` (account created but email not yet verified), `signIn` returns `{ success: false, needsVerification: true }` and automatically triggers a new verification code via `POST /user/send-verification-code`. The app routes to the email verification screen where the user enters the code. `confirmAndSignIn` calls `POST /user/verify-code` to confirm the code, then proceeds with a normal sign-in on success.

New email/password users (first sign-in where no profile exists) receive `{ success: true, is_new_user: true }` and are routed to `app/complete-profile.tsx` — the same two-phase registration flow described below for Google users.

### Google Sign-In

Tapping "Continue with Google" calls `GoogleSignin.signIn()` (via `@react-native-google-signin/google-signin`) and POSTs the returned `idToken` to `POST /auth/google` on the API Gateway. The Lambda exchanges the Google token for Cognito tokens and returns Cognito tokens plus profile fields (`user_id`, `email`, `first_name`, `last_name`, `profile_picture_url`, `is_new_user`).

Google Sign-In requires a development build (`npm run ios` / `npm run android`). It does not work in Expo Go — the app officially requires a native build.

**Two-phase registration for new users (`is_new_user: true`):**

When the Lambda returns `is_new_user: true`, the app routes to `app/complete-profile.tsx` before entering the main tabs. This screen collects:

1. **Username** — 3–30 characters, `[a-zA-Z0-9_-]+`
2. **Account type** — `NORMAL` / `INFLUENCER` / `BUSINESS` (default: `NORMAL`)
3. **Profile visibility** — `PUBLIC` / `PRIVATE` (default: `PUBLIC`)
4. **Profile picture** — optional; uploaded via presigned S3 URL (`POST /user/media/profile-upload-url`)

On submit, the screen requests foreground location permission via `expo-location`. Location is optional — if denied, registration proceeds with null coordinates (the user's location can be updated later). If granted, coordinates are included in the registration payload:
- `NORMAL` accounts: calls `POST /user/complete-registration` directly, then navigates to `/(tabs)`.
- `INFLUENCER` / `BUSINESS` accounts: navigates to `app/subscription.tsx` with all registration params; that screen handles account provisioning then navigates to `/(tabs)`.

Both paths set `updateUser({ is_new_user: false })` in auth state upon success.

**Env vars used:**
- `EXPO_PUBLIC_API_BASE_URL` — base URL for all API Gateway endpoints, including `/auth/google` (auto-populated by `terraform apply`)

---

## Daily Post

Each user may publish one post per daily window. The window opens at **8:30 AM UTC** and resets the next day at the same time.

After composing a post, a share modal lists the user's friends. The post is only created on the server when **SEND** is tapped — tapping **CANCEL** closes the modal without posting anything.

The Feed tab is locked behind a "VISION / OBSCURED" overlay until the user has posted in the current window. The Newsletter tab now always opens the latest snapshot and can jump directly to a specific snapshot from a newsletter notification. All deadline times are shown in UTC to match the server-side window logic. Newsletter items are interactive: tapping a friend avatar navigates to that user's profile; tapping an event card fetches `GET /event/details?event_id=...` and opens `EventDetailModal` as a read-only overlay (no attend/decline — historical events); daily posts render as a compressed image preview with caption, no likes or timestamp.

---

## Events (Ping)

Users can create up to **5 events per daily window** (resets at 8:30 AM UTC). INFLUENCER and BUSINESS accounts have a higher limit of **10 events per window**.

**Spontaneous** events appear in friends' feeds immediately (with push notifications) and stay visible for the rest of the current window.

**Long Plan** events are sent to friends' feeds immediately with notifications. They disappear once the event's start time passes.

Friends can respond to events with **Attend** or **Decline**. Once a response is recorded, the event is removed from both the Feed and Newsletter tabs — no refresh needed.

The Create Event screen shows a live quota bar (`X / 5 EVENTS REMAINING TODAY`) and blocks the form entirely when the daily limit is reached. The Ping button in the Feed/Newsletter floating deck shows the remaining count and is disabled at zero.

### Location

Events carry a structured `place` (name, formatted address, city, country, source) plus precise lat/lon coordinates. The Create Event screen uses a `PlaceAutocomplete` component (debounced 2 s, abort-on-keystroke) backed by the `location` microservice (port 3008) which proxies Geoapify. If no suggestion matches, users can expand a manual-coordinate form. Tapping an event's address from preview/detail opens an iOS action sheet of installed map apps (Apple Maps / Google Maps) or falls back to the web Google Maps URL.

Each user has a personal **discovery radius** (`event_discovery_radius_km`, default 20). The user's last-known coordinates are pushed via `PATCH /user/location` from the FE `LocationContext` on app foreground / 5 min interval / 200 m movement. Friend-feed and event-ping dispatch use this to filter SPONTANEOUS events: non-close friends only see/are pinged for SPONTANEOUS events within their fresh radius; close friends always see; LONG_PLAN events bypass the gate entirely. If a friend's location is older than 24 h, they fail the radius check and are not sent SPONTANEOUS CLOSE_CIRCLE pings. FRIEND_CIRCLE events always notify all friends regardless of location freshness.

### Visibility

Each event has a visibility level chosen at creation:

| Visibility | Who sees it |
|---|---|
| **FRIEND CIRCLE** | All of the creator's friends |
| **CLOSE CIRCLE** | Only friends the creator has personally marked as close friends. These events are excluded from `GET /event/friends-events` (general feed); only the inner-circle feed surfaces them. |
| **GLOBAL BUBBLE** | All friends + featured on the Discovery tab for nearby users; restricted to Business and Influencer accounts |

### Feed tab structure

Both the **INNER** and **FEED** views include an **ALL / POSTS / EVENTS** sub-tab row. The EVENTS tab includes a cycling filter button (ALL → SPONTANEOUS → LONG-TERM → ALL) aligned to the far right.

### Group chat

Each event has a group chat provisioned automatically at creation time. Attending an event via RSVP adds the user to the group chat; a toast notification with a deep link to the chat appears after successful RSVP. The event detail screen includes a **CHAT** button that navigates to the group chat. Events viewed from the Discovery tab do not auto-add the viewer to the group chat.

---

## Seed data

`terraform apply` seeds the following via `terraform/environments/dev/seed/`:

**Users** (34 total across 5 groups):
- `001–010` — regular users (NORMAL) spread across Swiss cities (Zurich, Bern, Basel, Geneva, Lugano, St. Gallen, Lausanne)
- `011–015` — influencer accounts (INFLUENCER): luna_influencer, felix_fitness, ava_travel, oliver_tech, mia_food
- `021–025` — business accounts (BUSINESS): nexus_agency, zrh_coffee_co, tech_hub_basel, wellness_spa_bern, art_gallery_sg
- `031–035` — private regular users
- `041–045` — mixed private users (mix of NORMAL, INFLUENCER, BUSINESS)
- `100` (alice), `200` (bob), `300` (charlie), `999` (test.user@example.com / testuser999)

**Friendships**: A rich social graph is seeded between all groups, including close-friend edges. The test user (`999`) is friends with alice, bob, and charlie.

**Events** (`events.json` — 43 events total):
- 15 regular SPONTANEOUS/LONG_PLAN events by users 001–015
- 3 influencer events (retreat, fitness challenge, travel tips)
- 5 GLOBAL_BUBBLE events located in Zurich and 5 located outside Zurich (all by alice/user 100) — whether they appear in AROUND or BEYOND depends on the viewer's current location relative to their discovery radius
- 3 friend-circle long plan events by alice/bob (seed-long-001/002/003) — dates shifted to near-future relative to `terraform apply` time
- 2 live SPONTANEOUS events and 1 LONG_PLAN seeded with today's timestamps (immediately visible after `terraform apply`)

## Notification system

The app includes a full notification system backed by DynamoDB, SQS, and AWS Lambda, with three frontend components:

- **`app/context/NotificationContext.tsx`** — on mount (when the user is authenticated), calls `GET EXPO_PUBLIC_BFF_LOAD_URL` to retrieve `ws_url`, `session_token`, and an initial `notifications` array. Exposes `notifications`, `latestWsMessage`, and the latest push notification payload so the tabs layout and newsletter screen can react to `NEWSLETTER` notifications. Provider is mounted inside `AuthProvider` in `app/_layout.tsx`.
- **`app/_hooks/useWebSocket.ts`** — connects to the WebSocket at `ws_url`, immediately sends `{action: "connect", token: session_token}` on open to promote the session from PENDING to ACTIVE. Exposes `latestMessage` (latest inbound JSON message).
- **`app/_hooks/usePushNotifications.ts`** — requests push notification permissions, obtains the Expo push token, and registers it with the backend via `POST /user/device-token`. Permission denial is handled gracefully (null token, no crash). Requires a physical device for a real Expo push token; simulator returns null.

Notification toasts are rendered by `app/context/ToastContext.tsx` and support an optional `onPress` callback — the toast layer is notification-agnostic. `NotificationBridge` (inside `app/(tabs)/_layout.tsx`) is the only place that maps notification types to navigation actions:

- **`NEWSLETTER`** — tapping the toast navigates to the Newsletter tab, passing `newsletterId` + a `refreshNonce` so the screen loads that specific snapshot via `GET /newsletter/fetch`.
- **`EVENT_PING`** / **`EVENT_UPDATED`** / **`EVENT_RSVP`** — tapping the toast fetches the event from `GET /event/details?event_id=<referenceId>` and opens `EventDetailModal` as a native modal overlay over whichever tab is active. The modal is wrapped in `EventModalErrorBoundary` which resets state on render errors. `selectedEvent` state lives in `TabLayout` so the modal renders at the navigator level, above all tabs.
- **`EVENT_UPDATED`** — sent to all current participants when the event creator edits the event.
- **`EVENT_CANCELLED`** — sent to all participants when the creator deletes the event.
- **`EVENT_RSVP`** — sent to the event creator when someone ATTENDs their event.
- **`CHAT_MESSAGE`** — suppressed (no toast) when the user is already viewing the relevant chat screen.
- All other notification types show a non-tappable toast.

Push notifications include a title and body on all platforms. On Android, a `default` notification channel (`AndroidImportance.MAX`) is created at startup and foreground alerts are enabled via `setNotificationHandler`.

Newsletter notifications use `reference_id` as the newsletter snapshot id. Receiving one clears the in-memory cache, persists the id to AsyncStorage, and (if the user taps) routes to the Newsletter tab with params `{ newsletterId, refreshNonce }` which triggers the snapshot fetch.

**Env vars required (added to `.env.local` by `terraform apply`):**
- `EXPO_PUBLIC_BFF_LOAD_URL` — full URL to the BFF load endpoint (e.g. `http://localhost:4566/_aws/execute-api/<id>/api/bff/load`)
- `EXPO_PUBLIC_WS_URL` — WebSocket URL for real-time notifications (e.g. `ws://localhost:4566/...`)

**More on the notification system at docs/superpowers/specs/2026-04-19-notification-system-design.md**
