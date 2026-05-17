# Newsletter System Design Specification
**Date**: 2026-04-23
**Status**: Approved for implementation

---

## 1. Overview

This document specifies the newsletter redesign from a legacy compile-on-demand draft to a snapshot-first architecture.

The new model is:
- scheduler Lambda assembles one daily newsletter snapshot per user,
- snapshot is persisted in DynamoDB `Newsletters`,
- dispatcher notifies clients with a `newsletter_id` reference,
- newsletter microservice becomes read-only (`/latest`, `/fetch`),
- frontend renders Layout A friend activity cards from persisted data,
- time-gating is enforced structurally by scheduler cadence + snapshot freshness + DynamoDB TTL.

This design is intentionally minimalist: reuse current services, keep contracts explicit, avoid extra helper layers, and preserve loose coupling.

---

## 2. Assumed System Context

The following existing contracts are treated as source of truth:

- Event model persists `location` as string and `created_by` as creator field.
- SocialGraph accepted relationship status is `FRIENDS`.
- Newsletter notifications are delivered by WebSocket first with push fallback.
- Frontend Newsletter tab already exists and is part of top-tab navigation.

Primary data flow target:

```text
EventBridge (08:25) -> newsletter_scheduler -> Newsletters table + SQS newsletter message
EventBridge (08:30) -> newsletter_dispatcher -> WS/push + Notifications table
Frontend tab -> newsletter microservice (/latest or /fetch) -> Newsletters table
```

---

## 3. Canonical Data Contract

One contract must be reused in scheduler payload assembly, DynamoDB item storage, microservice response serialization, and frontend types.

### 3.1 Payload

```ts
type NewsletterDailyPost = {
  post_id: string
  post: string
  media_url: string | null
  created_at: string
}

type NewsletterEvent = {
  event_id: string
  title: string
  description: string | null
  location: string
  start_time: string
  created_at: string
  cover_image_url: string | null
}

type NewsletterItem = {
  friend_user_id: string
  friend_name: string
  friend_avatar_url: string | null
  daily_post: NewsletterDailyPost | null
  events: NewsletterEvent[]
  activity_score: number
}

type NewsletterPayload = {
  newsletter_id: string
  user_id: string
  date: string
  generated_at_utc: string
  items: NewsletterItem[]
  metadata: {
    total_friends_featured: number
    total_posts: number
    total_events: number
    ttl_days: number
  }
}
```

### 3.2 Storage Pattern

- `PK = NEWSLETTER#{user_id}`
- `SK = DATE#{YYYY-MM-DD}`
- `newsletter_id = NEWSLETTER#{user_id}#{YYYY-MM-DD}`
- `ttl = epoch seconds` (2-day retention)

### 3.3 Ordering Rule within close friends or all friends if the user does not have any close

- `activity_score = (daily_post exists ? 3 : 0) + len(events)`
- sort by `activity_score desc`
- tie-break by latest activity timestamp desc
- final tie-break by `friend_user_id asc`

---

## 4. Dependency Mapping

### 4.1 Upstream Dependencies

- Users PROFILE fanout source
- SocialGraph query filtered to `status = FRIENDS`
- Daily post source: `DailyPosts` runtime data
- Event source: `Events` metadata with `created_by`, `created_at`, `location`

### 4.2 Downstream Dependencies

- `newsletter_dispatcher` message body parsing and notification payload
- `Notifications` table `reference_id` semantics
- `newsletter` microservice route surface (`/latest`, `/fetch`)
- `app/(tabs)/Newsletter.tsx` fetch strategy and rendering contract
- notification plumbing (`NotificationContext`, `usePushNotifications`)
- API Gateway route map for newsletter read endpoints

### 4.3 Infra/Schema Dependencies

- Add `Newsletters` table with TTL
- Fix event creator index drift by standardizing on `created_by` across Terraform, scheduler, and tests
- Wire `NEWSLETTERS_TABLE` env var to newsletter microservice and lambdas that need it

---

## 5. Core Components

### 5.1 newsletter_scheduler (08:25)

Responsibilities:
1. Enumerate users from profile records.
2. Resolve accepted friends from SocialGraph (`FRIENDS` only).
3. For each friend, collect:
   - latest 24h daily post (if any),
   - 24h events created by friend.
4. Build scored, ordered `items`.
5. Skip users with no friend activity.
6. Persist snapshot in `Newsletters`.
7. Send SQS message with `{ user_id, newsletter_id }`.

### 5.2 newsletter_dispatcher (08:30)

Responsibilities:
1. Drain newsletter queue.
2. Parse `{ user_id, newsletter_id }`.
3. Dispatch payload:
   - `{ type: "NEWSLETTER", reference_id: newsletter_id }`.
4. Keep current WS/push fallback behavior unchanged.
5. Persist `Notifications` row with `reference_id = newsletter_id`.

### 5.3 newsletter microservice

Responsibilities:
1. Remove compile-on-demand behavior.
2. Keep read-only access to persisted snapshots.
3. Expose:
   - `GET /newsletter/fetch?newsletter_id&user_id`
   - `GET /newsletter/latest?user_id`
4. Enforce ownership guard on `/fetch` (`newsletter_id` embedded user must match query user).
5. Convert Decimal types to native JSON-safe values.

### 5.4 Frontend newsletter screen (Layout A)

Responsibilities:
1. Remove all time-gate UI branches and bypass flags.
2. Resolve fetch mode:
   - if `newsletterId` param exists -> `/fetch`
   - else -> `/latest`
3. Render per-friend self-contained card (Layout A):
   - hero daily post visual block
   - black metadata strips with white typography
   - event list below
4. Show skeleton card placeholders while loading.
5. Show empty-state message when no snapshot exists: `Nothing from your circle today`.

### 5.5 Frontend lifecycle reliability

Notification tap navigation is deferred; lifecycle consistency is mandatory now.

**Persistence layer**: `@react-native-async-storage/async-storage`, key `@bubble/newsletter_id`.

**Refresh protocol on WS NEWSLETTER notification:**
1. `clearNewsletterSnapshotCache()` — clears in-memory Map immediately.
2. `setPersistentNewsletterId(reference_id)` — writes new `newsletter_id` to AsyncStorage.
3. Show toast banner only — no navigation.

**Tab open / `useFocusEffect` load sequence:**
1. Read `@bubble/newsletter_id` from AsyncStorage.
2. If found: check in-memory Map for that `newsletter_id` → return on hit (no network call).
3. If found but not in memory: call `GET /newsletter/fetch?newsletter_id=<id>` → cache in memory → return.
4. If not found: call `GET /newsletter/latest` → if `newsletter_id` non-empty, write to AsyncStorage + cache in memory → return. If empty, show empty-state.

This prevents needless refetches across restarts while ensuring a WS notification always causes exactly one fresh fetch on the next tab open.

---

## 6. Time-Gating Model (Structural, Not UI-Branch)

Explicit UI gate is removed.

Time control is enforced by infrastructure and data lifecycle:
- scheduler runs once daily at fixed time,
- only generated snapshots are served,
- TTL removes old snapshots,
- frontend uses latest `newsletter_id` and daily date semantics for consistency.

Result: no hardcoded 8:30 check in screen/service rendering paths, but behavior remains naturally day-bounded.

---

## 7. Edge Cases and Failure Semantics

Mandatory cases:
1. User has no friends.
2. User has friends, none with 24h activity.
3. Friend has only post.
4. Friend has only events.
5. Tie in activity_score.
6. `/fetch` with mismatched user/newsletter ownership -> 403.
7. `/fetch` missing item -> 404.
8. `/latest` no snapshot -> 200 with empty payload (`newsletter_id = ""`, `items = []`, zero metadata counts).
9. Notification received before auth context fully ready.
10. Dispatcher push failure must still write notification record.

---

## 8. Soundness Assessment

### 8.1 Grey Points and Status

1. Data contract alignment: resolved.
2. Event index drift (`creator_id` vs `created_by`): mandatory fix across Terraform, scheduler, and tests.
3. Notification reference semantics: must switch to `newsletter_id`.
4. Frontend lifecycle: must persist/invalidate/rewrite by newsletter reference key.
5. Time gating: remove explicit branching, keep structural gating via scheduler + TTL + id semantics.

### 8.2 E2E Feasibility

The mechanism is sound end-to-end if and only if:
- creator index drift is fixed,
- queue payload uses newsletter_id,
- microservice read routes replace legacy daily compile route,
- frontend aligns to read-only snapshot lifecycle.

---

## 9. Testing Strategy (Current Scope)

Unit and integration tests are implemented. E2E scripts exist but have known issues — **do not use the e2e scripts as-is without reviewing current state**.

### 9.1 Scheduler unit tests

- profile fanout behaviour (SKIndex PROFILE enumeration)
- FRIENDS filter correctness
- DailyPosts + Events 24 h window selection by `created_at` (not `start_time`)
- ordered snapshot shape and activity_score calculation
- queue payload includes `{ user_id, newsletter_id }`
- skip users with no friend activity
- Note: freezegun is **not** used for E2E; scheduler is invoked at real wall-clock time during integration runs

### 9.2 Dispatcher unit tests

- parse `{ user_id, newsletter_id }` from SQS body
- delivery payload contains `reference_id = newsletter_id`, `type = "NEWSLETTER"`
- Notifications row stores the same reference_id
- per-message failure isolation preserved

### 9.3 Newsletter microservice unit tests

- `/fetch` 403 on user/newsletter_id ownership mismatch
- `/fetch` 404 missing newsletter
- `/fetch` 200 success
- `/latest` 200 with empty payload when no snapshot exists (`newsletter_id = ""`)
- `/latest` 200 returns most recent snapshot

### 9.4 Frontend unit tests

- `loadNewsletterSnapshot` checks AsyncStorage before network call
- WS NEWSLETTER notification clears in-memory cache and writes new id to AsyncStorage
- empty-state rendered when `newsletter_id` is empty string
- `fetchNewsletterSnapshot` used when newsletter_id is available from AsyncStorage

### 9.5 E2E scripts (⚠ review before use)

Two scripts exist: `scripts/e2e_newsletter_fe_emulator.py` and `scripts/e2e_newsletter_backend_orchestrator.py`. They invoke scheduler and dispatcher Lambdas directly (no freezegun; real wall-clock time used). The emulator writes `created_at = now()` so the scheduler's 24 h window always covers the synthetic data. Both scripts have been partially updated but should be reviewed and validated before relying on their output.

---

## 11. Acceptance Criteria

1. One canonical newsletter payload contract is used everywhere.
2. No stale `creator_id` usage remains.
3. Notification `reference_id` equals persisted `newsletter_id`.
4. Newsletter tab has no explicit time-gate branch and still respects structural day-bounded behavior.
5. Unit/integration tests pass for scheduler, dispatcher, and newsletter read routes. `/latest` returns HTTP 200 (never 404) with empty payload when no snapshot exists.
6. Documentation is updated for all changed modules.
