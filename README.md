# Instructions on how to run the setup:

Make sure these are installed:
Docker
Terraform
npm

# LocalStack and Project Setup Guide

### 1.1 Starting the Container

The container **must** be named `localstack-main` — the seeding scripts rely on this name to copy files into the container and execute commands inside it.

```bash
docker network create localstack-net >/dev/null 2>&1 || true

docker run --rm -it \
  --network localstack-net \
  -p 127.0.0.1:4566:4566 \
  -p 127.0.0.1:4510-4559:4510-4559 \
  -p 127.0.0.1:443:443 \
  -e LOCALSTACK_AUTH_TOKEN=<your-localstack-auth-token> \
  -e AWS_ACCESS_KEY_ID=NO_CREDENTIAL_REQUIRED \
  -e AWS_SECRET_ACCESS_KEY=NO_CREDENTIAL_REQUIRED \
  -e MAIN_DOCKER_NETWORK=localstack-net \
  -e EXTRA_CORS_ALLOWED_ORIGINS=http://localhost:8081 \
  --name localstack-main \
  -v /var/run/docker.sock:/var/run/docker.sock \
  localstack/localstack-pro
```
or if you have already installed the localstack please use the following command
```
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
//From the root directory /team-2

npm install
npm start --clear

# You can login into the app with following details:
username : test.user@example.com
password : TestPass123A

```

## Auth flow

The app supports two sign-in methods on the login screen:

### Username / password (Cognito)
Standard `USER_PASSWORD_AUTH` flow via the Cognito SDK. After login, the app decodes the Cognito `IdToken` (base64) to extract the `sub` claim as the user's `user_id`. If no profile exists yet, the user is routed to the complete-profile screen. Unconfirmed accounts (LocalStack dev edge case) show a verification prompt instead of an error. Signup accepts "Acceptable" strength passwords or higher.

### Google Sign-In
Tapping "Continue with Google" calls `GoogleSignin.signIn()` (via `@react-native-google-signin/google-signin`) and uses the returned `idToken` directly. The app POSTs `{ idToken, location_lat, location_lon }` to `POST /auth/google` on the API Gateway. The Lambda exchanges the Google token for Cognito tokens and returns an enriched response containing Cognito tokens (`AccessToken`, `IdToken`, `RefreshToken`) plus profile fields (`user_id`, `email`, `first_name`, `last_name`, `profile_picture_url`, `is_new_user`). The app stores those fields in the `user` state, so all subsequent authenticated API calls work identically. The frontend no longer stores `phone` in user state.

**Two-phase registration for new Google users (`is_new_user: true`):**

When the Lambda returns `is_new_user: true`, the app routes to `app/complete-profile.tsx` (Panel 2) before entering the main tabs. This screen collects:

1. **Username** — 3–30 characters, `[a-zA-Z0-9_-]+`
2. **Account type** — `NORMAL` / `INFLUENCER` / `BUSINESS` (default: `NORMAL`)
3. **Profile visibility** — `PUBLIC` / `PRIVATE` (default: `PUBLIC`)
4. **Profile picture** — optional; uploaded via presigned S3 URL (`POST /user/media/profile-upload-url`)

On submit, the screen requests foreground location permission via `expo-location`. If denied, registration is cancelled and the user is sent back to `/welcome`. If granted:
- `NORMAL` accounts: calls `POST /user/complete-registration` directly, then navigates to `/(tabs)`.
- `INFLUENCER` / `BUSINESS` accounts: navigates to `app/subscription.tsx` with all params; that screen calls `POST /user/complete-registration` after simulated payment, then navigates to `/(tabs)`.

Both paths set `updateUser({ is_new_user: false })` in auth state upon success.

Google Sign-In requires a development build (`npx expo run:ios` / `npx expo run:android`). It will not work in Expo Go because the native Google Sign-In SDK must be compiled into the app.

**Expo Go guard:** The app detects its run context via `Constants.appOwnership` (from `expo-constants`). When `appOwnership === 'expo'` (Expo Go), the "Continue with Google" button and the OR divider are hidden entirely — only username/password login is shown. When running as a native build (`appOwnership` is `null` or `'standalone'`), both sign-in methods are available.

**Two operational modes:**

| Mode | Command | Google Sign-In | Use case |
|---|---|---|---|
| Native build (local emulator) | `npx expo run:ios` or `npx expo run:android` | Available | Development on Mac with iOS Simulator / Android Emulator |
| Expo Go (external device via QR) | `npx expo start` → scan QR | Hidden | Testing on a physical device without recompiling |

After the first `npx expo run:ios`/`npx expo run:android`, subsequent JS-only changes only need `npx expo start` — the native binary stays installed on the emulator and fast refresh handles JS updates.

**Env vars used:**
- `EXPO_PUBLIC_API_BASE_URL` — base URL for the `/auth/google` Lambda endpoint (auto-populated by `terraform apply`)

---

## Daily Post

Each user may publish one post per daily window. The window opens at **8:30 AM UTC** and resets the next day at the same time.

After composing a post, a share modal lists the user's friends. The post is only created on the server when **SEND** is tapped — tapping **CANCEL** closes the modal without posting anything.

The Feed tab is locked behind a "VISION / OBSCURED" overlay until the user has posted in the current window. The Newsletter tab now always opens the latest snapshot and can jump directly to a specific snapshot from a newsletter notification. All deadline times are shown in UTC to match the server-side window logic. Newsletter items are interactive: tapping a friend avatar navigates to that user's profile; tapping an event card fetches `GET /event/details?event_id=...` and opens `EventDetailModal` as a read-only overlay (no attend/decline — historical events); daily posts render as a compressed image preview with caption, no likes or timestamp.

---

## Events (Ping)

Users can create up to **5 events per daily window** (resets at 8:30 AM UTC).

**Spontaneous** events appear in friends' feeds immediately (with push notifications) and stay visible for the rest of the current window.

**Long Plan** events are sent to friends' feeds immediately but **without push notifications**. They disappear once the event's start time passes.

Friends can respond to events with **Attend**, **Maybe**, or **Decline**. Once a response is recorded, the event is removed from both the Feed and Newsletter tabs — no refresh needed.

The Create Event screen shows a live quota bar (`X / 5 EVENTS REMAINING TODAY`) and blocks the form entirely when the daily limit is reached. The Ping button in the Feed/Newsletter floating deck shows the remaining count and is disabled at zero.

### Location

Events carry a structured `place` (name, formatted address, city, country, source) plus precise lat/lon coordinates. The Create Event screen uses a `PlaceAutocomplete` component (debounced 2 s, abort-on-keystroke) backed by the `location` microservice (port 3008) which proxies Geoapify. If no suggestion matches, users can expand a manual-coordinate form. Tapping an event's address from preview/detail opens an iOS action sheet of installed map apps (Apple Maps / Google Maps) or falls back to the web Google Maps URL.

Each user has a personal **discovery radius** (`event_discovery_radius_km`, default 20). The user's last-known coordinates are pushed via `PATCH /user/location` from the FE `LocationContext` on app foreground / 5 min interval / 200 m movement. Friend-feed and event-ping dispatch use this to filter SPONTANEOUS events: non-close friends only see/are pinged for SPONTANEOUS events within their fresh radius; close friends always see; LONG_PLAN events bypass the gate entirely. If the user's location is older than 24 h, the filter degrades open (everything is shown, no pings are sent).

### Visibility

Each event has a visibility level chosen at creation:

| Visibility | Who sees it |
|---|---|
| **FRIEND CIRCLE** | All of the creator's friends |
| **CLOSE CIRCLE** | Only friends the creator has personally marked as close friends. These events are excluded from `GET /feed/friends-events` (general feed); only the inner-circle feed surfaces them. |
| **GLOBAL BUBBLE** | All friends + featured on the Discovery tab for nearby users; restricted to Business and Influencer accounts |

### Feed tab structure

Both the **INNER** and **FEED** views include an **ALL / POSTS / EVENTS** sub-tab row. The EVENTS tab includes a cycling filter button (ALL → SPONTANEOUS → LONG-TERM → ALL) aligned to the far right.

### Group chat (coming soon)

Each event detail screen includes a **CHAT** button. Once chat is implemented, attending an event will automatically add the user to the event's group chat; leaving will remove them. Events viewed from the Discovery tab do not auto-add the viewer to the group chat.

---

## Seed data

`terraform apply` seeds the following via `terraform/environments/dev/seed/`:

**Users**: `100` (alice), `200` (bob), `300` (charlie), `999` (test user)

**Friendships**: All seeded users are friends with each other, including the test user (`999 ↔ 100, 200, 300`).

**Static events** (`events.json` — visible from their scheduled future date):
- `seed-long-001` — Rooftop drinks, by alice, visible from 2026-04-25
- `seed-long-002` — Morning run in the park, by bob, visible from 2026-04-26
- `seed-long-003` — Dinner at Lucia, by alice, visible from 2026-04-27

**Live events** (`seed.sh` — seeded with today's timestamps, immediately visible after `terraform apply`):
- Coffee at Blue Bottle — SPONTANEOUS, by alice
- Lunchtime run — SPONTANEOUS, by bob
- Evening drinks — LONG_PLAN (until 22:00 UTC), by alice

## Notification system

The app includes a minimal in-memory notification system with three components:

- **`app/context/NotificationContext.tsx`** — on mount (when the user is authenticated), calls `GET EXPO_PUBLIC_BFF_LOAD_URL` to retrieve `ws_url`, `session_token`, and an initial `notifications` array. Exposes `notifications`, `latestWsMessage`, and the latest push notification payload so the tabs layout and newsletter screen can react to `NEWSLETTER` notifications. Provider is mounted inside `AuthProvider` in `app/_layout.tsx`.
- **`app/hooks/useWebSocket.ts`** — connects to the WebSocket at `ws_url`, immediately sends `{action: "connect", token: session_token}` on open to promote the session from PENDING to ACTIVE. Exposes `latestMessage` (latest inbound JSON message).
- **`app/hooks/usePushNotifications.ts`** — requests push notification permissions, obtains the Expo push token, and registers it with the backend via `POST /user/device-token`. Permission denial is handled gracefully (null token, no crash). Requires a physical device for a real Expo push token; simulator returns null.

Notification toasts are rendered by `app/context/ToastContext.tsx` and support an optional `onPress` callback — the toast layer is notification-agnostic. `NotificationBridge` (inside `app/(tabs)/_layout.tsx`) is the only place that maps notification types to navigation actions:

- **`NEWSLETTER`** — tapping the toast navigates to the Newsletter tab, passing `newsletterId` + a `refreshNonce` so the screen loads that specific snapshot via `GET /newsletter/fetch`.
- **`EVENT_PING`** — tapping the toast fetches the event from `GET /event/details?event_id=<referenceId>` and opens `EventDetailModal` as a native modal overlay over whichever tab is active (`isParticipating` defaults to `false`). The modal is wrapped in `EventModalErrorBoundary` which resets state on render errors. `selectedEvent` state lives in `TabLayout` so the modal renders at the navigator level, above all tabs.
- All other notification types show a non-tappable toast.

Newsletter notifications use `reference_id` as the newsletter snapshot id. Receiving one clears the in-memory cache, persists the id to AsyncStorage, and (if the user taps) routes to the Newsletter tab with params `{ newsletterId, refreshNonce }` which triggers the snapshot fetch.

**Env vars required (added to `.env.local` by `terraform apply`):**
- `EXPO_PUBLIC_BFF_LOAD_URL` — full URL to the BFF load endpoint (e.g. `http://localhost:4566/_aws/execute-api/<id>/api/bff/load`)
- `EXPO_PUBLIC_WS_URL` — WebSocket URL for real-time notifications (e.g. `ws://localhost:4566/...`)

**More one the notification system at docs/superpowers/specs/2026-04-19-notification-system-design.md**
