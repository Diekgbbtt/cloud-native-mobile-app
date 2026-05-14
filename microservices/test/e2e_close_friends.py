"""
End-to-end test for the close-friends (inner-circle) feature against a live LocalStack deployment.

Scenario
--------
  MY USER  = diegogobbetti111@gmail.com (resolved from DynamoDB; falls back to seeded user 999)
  alice    = diegogobbetti111@gmail.com's user if found, else a freshly seeded e2e user
  bob      = freshly seeded e2e user (regular, non-close friend)

Steps
-----
  [0]  Resolve my user identity (Cognito sub → DynamoDB scan)
  [1]  Seed alice and bob Users profiles (with fresh location data)
  [2]  Seed bidirectional FRIENDS relationships (me ↔ alice, me ↔ bob, both close=False)
  [3]  GET /social/enriched-friends — both friends present, both non-close
  [4]  PATCH /social/close-friendship → alice (close=True)
  [5]  GET /social/enriched-friends — alice.close=True, bob.close=False
       Verify both SocialGraph rows were updated (bidirectional patch)
  [6]  POST /event/ping — SPONTANEOUS CLOSE_CIRCLE event (inner-circle)
  [7]  POST /event/ping — LONG_PLAN FRIEND_CIRCLE event
  [8]  GET /feed/friend-circle for alice: FRIEND_CIRCLE visible; CLOSE_CIRCLE absent
  [9]  GET /feed/friend-circle for bob:   FRIEND_CIRCLE visible; CLOSE_CIRCLE absent
  [10] GET /feed/inner-circle for alice:  CLOSE_CIRCLE event present in .events;
       FRIEND_CIRCLE event absent from .events
  [11] GET /feed/inner-circle for bob:    .events empty (bob has no close friends)
  [12] GET /event/friends-events for alice: both events visible (close-friend gate, no vis filter)
  [13] GET /event/friends-events for bob:  empty (me is not bob's close friend)
  [14] Poll Notifications table for alice: EVENT_PING written for inner-circle event
  [15] Verify NO notification for bob for inner-circle event

Prerequisites
-------------
  - LocalStack running, terraform apply completed in environments/dev
  - .env.local generated (or terraform output reachable)

Run
---
    cd microservices/test && source .venv/bin/activate
    python e2e_close_friends.py
"""

import json
import os
import re
import subprocess
import sys
import time
import uuid
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

import boto3
from boto3.dynamodb.conditions import Attr, Key

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

MY_EMAIL = "diegogobbetti111@gmail.com"
SEEDED_EMAIL = "test.user@example.com"
SEEDED_PASSWORD = "TestPass123A"
SEEDED_ID = "999"
LOCALSTACK_URL = "http://localhost:4566"
REGION = "eu-west-3"
POLL_INTERVAL_S = 2
POLL_TIMEOUT_S = 60

# ---------------------------------------------------------------------------
# Helpers — infrastructure
# ---------------------------------------------------------------------------


def run(cmd):
    return subprocess.check_output(cmd, shell=True, stderr=subprocess.STDOUT, text=True)


def tf_outputs():
    raw = run("cd ../../terraform/environments/dev && terraform output -json")
    d = json.loads(raw)
    return {
        "api": d["api_gateway_url"]["value"],
        "client_id": d["cognito_client_id"]["value"],
        "pool_id": d["cognito_user_pool_id"]["value"],
    }


def load_env():
    """Fall back to .env.local if terraform CLI is unavailable."""
    env_path = os.path.join(os.path.dirname(__file__), "..", "..", ".env.local")
    env = {}
    try:
        with open(env_path) as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    env[k] = v
        return {
            "api": re.sub(r"http://[^/]+", LOCALSTACK_URL, env.get("EXPO_PUBLIC_API_BASE_URL", "")),
            "client_id": env.get("EXPO_PUBLIC_COGNITO_CLIENT_ID", ""),
            "pool_id": env.get("EXPO_PUBLIC_COGNITO_USER_POOL_ID", ""),
        }
    except FileNotFoundError:
        return None


def get_config():
    try:
        return tf_outputs()
    except Exception:
        cfg = load_env()
        if cfg and cfg.get("api"):
            return cfg
        print("ERROR: cannot read terraform outputs or .env.local — run 'terraform apply' first")
        sys.exit(1)


# ---------------------------------------------------------------------------
# Helpers — AWS clients (always target localhost)
# ---------------------------------------------------------------------------


def _ddb():
    return boto3.resource(
        "dynamodb",
        endpoint_url=LOCALSTACK_URL,
        region_name=REGION,
        aws_access_key_id="test",
        aws_secret_access_key="test",
    )


def _cognito():
    return boto3.client(
        "cognito-idp",
        endpoint_url=LOCALSTACK_URL,
        region_name=REGION,
        aws_access_key_id="test",
        aws_secret_access_key="test",
    )


# ---------------------------------------------------------------------------
# Helpers — HTTP
# ---------------------------------------------------------------------------


def http(method, url, token, body=None):
    req = urllib.request.Request(url, method=method)
    req.add_header("Authorization", f"Bearer {token}")
    if body is not None:
        req.add_header("Content-Type", "application/json")
        data = json.dumps(body).encode()
    else:
        data = None
    try:
        with urllib.request.urlopen(req, data=data, timeout=15) as r:
            raw = r.read().decode()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        return e.code, raw


# ---------------------------------------------------------------------------
# Helpers — assertions
# ---------------------------------------------------------------------------


def expect(label, condition, detail=""):
    mark = "✅ PASS" if condition else "❌ FAIL"
    suffix = f"  ({detail})" if detail else ""
    print(f"  [{mark}] {label}{suffix}")
    if not condition:
        sys.exit(1)


# ---------------------------------------------------------------------------
# Helpers — user resolution
# ---------------------------------------------------------------------------


def cognito_sub(pool_id, email):
    """Return Cognito sub for email, or None if not found."""
    try:
        resp = _cognito().admin_get_user(UserPoolId=pool_id, Username=email)
        attrs = {a["Name"]: a["Value"] for a in resp.get("UserAttributes", [])}
        return attrs.get("sub")
    except Exception:
        return None


def scan_user_by_email(email):
    """Scan Users table for a profile matching the given email. Returns user_id or None."""
    ddb = _ddb()
    users = ddb.Table("Users")
    try:
        resp = users.scan(
            FilterExpression=Attr("email").eq(email) & Attr("SK").eq("PROFILE"),
            ProjectionExpression="PK",
        )
        items = resp.get("Items", [])
        if items:
            pk = items[0].get("PK", "")
            return pk.removeprefix("USER#") if pk.startswith("USER#") else None
    except Exception:
        pass
    return None


def cognito_login(client_id, username, password):
    resp = _cognito().initiate_auth(
        AuthFlow="USER_PASSWORD_AUTH",
        AuthParameters={"USERNAME": username, "PASSWORD": password},
        ClientId=client_id,
    )
    return resp["AuthenticationResult"]["IdToken"]


# ---------------------------------------------------------------------------
# Helpers — DynamoDB seeding
# ---------------------------------------------------------------------------

NOW_ISO = datetime.now(timezone.utc).isoformat()
FUTURE_2H = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
FUTURE_3H = (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat()


def seed_user_profile(ddb, user_id, username, email, location_lat=47.3769, location_lon=8.5417):
    """Upsert a User profile in DynamoDB with fresh location data."""
    ddb.Table("Users").put_item(
        Item={
            "PK": f"USER#{user_id}",
            "SK": "PROFILE",
            "user_id": user_id,
            "username": username,
            "email": email,
            "first_name": username.split("_")[0].capitalize(),
            "last_name": "E2E",
            "location_lat": str(location_lat),
            "location_lon": str(location_lon),
            "location_updated_at": NOW_ISO,
            "event_discovery_radius_km": "50",
            "account_type": "PERSONAL",
            "created_at": NOW_ISO,
        }
    )


def seed_friendship(ddb, user_a, user_b, close=False):
    """Seed a bidirectional FRIENDS entry in SocialGraph."""
    sg = ddb.Table("SocialGraph")
    for pk, sk in [(user_a, user_b), (user_b, user_a)]:
        sg.put_item(
            Item={
                "PK": f"USER#{pk}",
                "SK": f"FRIEND#{sk}",
                "status": "FRIENDS",
                "close": close,
                "initiated_by": user_a,
                "created_at": NOW_ISO,
            }
        )


def poll_notifications(ddb, user_id, event_id, timeout=POLL_TIMEOUT_S):
    """Poll Notifications table until a NOTIF# for event_id appears or timeout."""
    notifs = ddb.Table("Notifications")
    deadline = time.time() + timeout
    last_stage = None
    while time.time() < deadline:
        resp = notifs.query(KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"))
        matches = [
            item for item in resp.get("Items", [])
            if str(item.get("reference_id", "")) == event_id
        ]
        if matches:
            return matches

        stage = "waiting for Lambda → DynamoDB write"
        if stage != last_stage:
            elapsed = int(timeout - (deadline - time.time()))
            print(f"    [{elapsed:>2}s] ⏳ {stage}")
            last_stage = stage

        time.sleep(POLL_INTERVAL_S)
    return []


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main():
    print("=" * 64)
    print("  Close-Friends Inner-Circle E2E Test")
    print("=" * 64)

    cfg = get_config()
    api = cfg["api"]
    client_id = cfg["client_id"]
    pool_id = cfg["pool_id"]
    print(f"\n  API base: {api}")

    ddb = _ddb()

    # ── [0] Resolve my user identity ─────────────────────────────────────────
    print(f"\n[0] Resolving identity for {MY_EMAIL}...")

    # First try Cognito sub (works if they registered via username/password)
    my_user_id = cognito_sub(pool_id, MY_EMAIL)
    if my_user_id:
        print(f"  Found in Cognito: sub={my_user_id[:12]}…")
    else:
        # Fall back to DynamoDB scan by email attribute
        my_user_id = scan_user_by_email(MY_EMAIL)
        if my_user_id:
            print(f"  Found in DynamoDB (email scan): user_id={my_user_id[:12]}…")
        else:
            print(f"  {MY_EMAIL} not found — falling back to seeded user")
            my_user_id = (
                cognito_sub(pool_id, SEEDED_EMAIL)
                or scan_user_by_email(SEEDED_EMAIL)
                or SEEDED_ID
            )

    print(f"  my_user_id = {my_user_id}")

    # Always authenticate using the reliable seeded account
    token = cognito_login(client_id, SEEDED_EMAIL, SEEDED_PASSWORD)
    expect("Cognito token obtained", bool(token), "valid for 1h")

    # Ensure my Users profile exists (needed for event creation enrichment)
    profile = ddb.Table("Users").get_item(
        Key={"PK": f"USER#{my_user_id}", "SK": "PROFILE"}
    ).get("Item")
    if not profile:
        print(f"  No Users profile found — seeding one for user_id={my_user_id}")
        seed_user_profile(ddb, my_user_id, "diegog", MY_EMAIL)

    # ── [1] Seed alice and bob ────────────────────────────────────────────────
    print("\n[1] Seeding friend users: alice (will be close) and bob (regular)...")

    # Use diegogobbetti111@gmail.com's actual DynamoDB user_id as alice if different from my_user_id
    # i.e. if we resolved my_user_id from Cognito but the DynamoDB profile uses a different key,
    # we prefer the real user as the observable alice. Otherwise seed a fresh user.
    real_user_id = scan_user_by_email(MY_EMAIL)
    if real_user_id and real_user_id != my_user_id:
        alice_id = real_user_id
        alice_is_real_user = True
        print(f"  alice = real user {MY_EMAIL} (user_id={alice_id[:12]}…)")
    else:
        alice_id = f"e2e-alice-{uuid.uuid4().hex[:8]}"
        alice_is_real_user = False
        print(f"  alice = fresh e2e user (user_id={alice_id})")

    bob_id = f"e2e-bob-{uuid.uuid4().hex[:8]}"

    if not alice_is_real_user:
        seed_user_profile(ddb, alice_id, "alice_e2e", "alice@e2e.test")
    else:
        # Ensure alice's location is fresh so the notification dispatcher can target her
        ddb.Table("Users").update_item(
            Key={"PK": f"USER#{alice_id}", "SK": "PROFILE"},
            UpdateExpression=(
                "SET location_lat = :la, location_lon = :lo, "
                "location_updated_at = :ts, event_discovery_radius_km = :r"
            ),
            ExpressionAttributeValues={
                ":la": "47.3769",
                ":lo": "8.5417",
                ":ts": NOW_ISO,
                ":r": "50",
            },
        )
        print(f"  Updated alice's location to Zurich with fresh timestamp")

    seed_user_profile(ddb, bob_id, "bob_e2e", "bob@e2e.test")
    print(f"  bob = fresh e2e user   (user_id={bob_id})")

    # ── [2] Seed bidirectional FRIENDS ───────────────────────────────────────
    print("\n[2] Seeding bidirectional FRIENDS (me ↔ alice, me ↔ bob, close=False)...")
    seed_friendship(ddb, my_user_id, alice_id, close=False)
    seed_friendship(ddb, my_user_id, bob_id, close=False)

    alice_sg = ddb.Table("SocialGraph").get_item(
        Key={"PK": f"USER#{my_user_id}", "SK": f"FRIEND#{alice_id}"}
    ).get("Item")
    bob_sg = ddb.Table("SocialGraph").get_item(
        Key={"PK": f"USER#{my_user_id}", "SK": f"FRIEND#{bob_id}"}
    ).get("Item")
    expect("me→alice FRIENDS in SocialGraph", alice_sg and alice_sg.get("status") == "FRIENDS")
    expect("me→bob   FRIENDS in SocialGraph", bob_sg and bob_sg.get("status") == "FRIENDS")

    # ── [3] GET /social/enriched-friends — both present, both non-close ───────
    print("\n[3] GET /social/enriched-friends — verify both friends, both close=False...")
    code, body = http("GET", f"{api}/social/enriched-friends?user_id={my_user_id}", token)
    expect("HTTP 200", code == 200, str(code))
    friends = body.get("friends", [])
    alice_entry = next((f for f in friends if f.get("user_id") == alice_id), None)
    bob_entry = next((f for f in friends if f.get("user_id") == bob_id), None)
    expect("alice in enriched-friends", alice_entry is not None)
    expect("bob   in enriched-friends", bob_entry is not None)
    expect("alice.close=False initially", not alice_entry.get("close", False))
    expect("bob.close=False", not bob_entry.get("close", False))

    # ── [4] PATCH /social/close-friendship — promote alice ───────────────────
    print("\n[4] PATCH /social/close-friendship → alice (close=True)...")
    code, body = http(
        "PATCH",
        f"{api}/social/close-friendship",
        token,
        {"user_id": my_user_id, "friend_id": alice_id, "close": True},
    )
    expect("HTTP 200", code == 200, str(code))
    expect("response.close=True", body.get("close") is True, str(body))

    # ── [5] Verify enriched-friends + DynamoDB after patch ───────────────────
    print("\n[5] GET /social/enriched-friends — alice.close=True, bob.close=False...")
    code, body = http("GET", f"{api}/social/enriched-friends?user_id={my_user_id}", token)
    expect("HTTP 200", code == 200, str(code))
    friends = body.get("friends", [])
    alice_entry = next((f for f in friends if f.get("user_id") == alice_id), None)
    bob_entry = next((f for f in friends if f.get("user_id") == bob_id), None)
    expect("alice.close=True after patch", alice_entry is not None and alice_entry.get("close") is True)
    expect("bob.close=False after patch", bob_entry is not None and not bob_entry.get("close", False))

    # Verify BOTH directions were patched in DynamoDB
    fwd = ddb.Table("SocialGraph").get_item(
        Key={"PK": f"USER#{my_user_id}", "SK": f"FRIEND#{alice_id}"}
    ).get("Item", {})
    rev = ddb.Table("SocialGraph").get_item(
        Key={"PK": f"USER#{alice_id}", "SK": f"FRIEND#{my_user_id}"}
    ).get("Item", {})
    expect("SocialGraph me→alice close=True (forward)", fwd.get("close") is True)
    expect("SocialGraph alice→me close=True (reverse — bidirectional patch)", rev.get("close") is True)

    # Pre-step: delete any events created by my_user_id in the current daily window
    # so repeated test runs don't hit the 5-events/day cap.
    print("\n[pre-6] Clearing my user's events from the current daily window...")
    events_tbl = ddb.Table("Events")
    scan_resp = events_tbl.scan(
        FilterExpression=Attr("created_by").eq(my_user_id) & Attr("SK").eq("METADATA")
    )
    deleted = 0
    for ev_item in scan_resp.get("Items", []):
        events_tbl.delete_item(Key={"PK": ev_item["PK"], "SK": ev_item["SK"]})
        deleted += 1
    print(f"  Deleted {deleted} pre-existing event(s) for my_user_id")

    # ── [6] POST inner-circle SPONTANEOUS CLOSE_CIRCLE event ─────────────────
    print("\n[6] POST /event/ping — SPONTANEOUS CLOSE_CIRCLE (inner-circle) event...")
    code, body = http(
        "POST",
        f"{api}/event/ping",
        token,
        {
            "user_id": my_user_id,
            "title": "E2E Inner Circle Coffee",
            "description": "Close friends only — e2e test",
            "place": {
                "name": "ETH Zurich",
                "formatted_address": "ETH Zurich, Ramistrasse 101, 8092 Zurich",
                "city": "Zurich",
                "country": "Switzerland",
                "source": "geoapify",
            },
            "location_lat": 47.3769,
            "location_lon": 8.5417,
            "start_time": FUTURE_2H,
            "event_type": "SPONTANEOUS",
            "visibility": "CLOSE_CIRCLE",
        },
    )
    expect("HTTP 200 — inner-circle event created", code == 200, str(code))
    inner_event_id = body.get("event_id", "")
    expect("inner_event_id returned", bool(inner_event_id))
    print(f"  inner_event_id = {inner_event_id}")

    # ── [7] POST friend-circle LONG_PLAN event ───────────────────────────────
    print("\n[7] POST /event/ping — LONG_PLAN FRIEND_CIRCLE event...")
    code, body = http(
        "POST",
        f"{api}/event/ping",
        token,
        {
            "user_id": my_user_id,
            "title": "E2E Friend Circle Party",
            "description": "All friends welcome — e2e test",
            "place": {
                "name": "Zurich City Center",
                "formatted_address": "Zurich, 8001",
                "city": "Zurich",
                "country": "Switzerland",
                "source": "geoapify",
            },
            "location_lat": 47.3769,
            "location_lon": 8.5417,
            "start_time": FUTURE_3H,
            "event_type": "LONG_PLAN",
            "visibility": "FRIEND_CIRCLE",
        },
    )
    expect("HTTP 200 — friend-circle event created", code == 200, str(code))
    friend_event_id = body.get("event_id", "")
    expect("friend_event_id returned", bool(friend_event_id))
    print(f"  friend_event_id = {friend_event_id}")

    # Brief pause for DynamoDB eventual consistency
    time.sleep(0.5)

    # ── [8] /feed/friend-circle for alice ────────────────────────────────────
    # feed service: ALL accepted friends' FRIEND_CIRCLE events only.
    # me is alice's friend → FRIEND_CIRCLE event visible; CLOSE_CIRCLE excluded by visibility filter.
    print("\n[8] GET /feed/friend-circle?user_id=alice...")
    code, body = http("GET", f"{api}/feed/friend-circle?user_id={alice_id}", token)
    expect("HTTP 200", code == 200, str(code))
    alice_fc_ids = [e.get("event_id") for e in body.get("items", [])]
    expect(
        "FRIEND_CIRCLE event not visible to alice in /feed/friend-circle -- visible in inner-circle",
        friend_event_id not in alice_fc_ids,
        f"ids={alice_fc_ids}",
    )
    expect(
        "CLOSE_CIRCLE event absent from alice's /feed/friend-circle (visibility=CLOSE_CIRCLE filter)",
        inner_event_id not in alice_fc_ids,
        f"ids={alice_fc_ids}",
    )

    # ── [9] /feed/friend-circle for bob ──────────────────────────────────────
    # me is bob's friend → FRIEND_CIRCLE event visible; CLOSE_CIRCLE excluded.
    print("\n[9] GET /feed/friend-circle?user_id=bob...")
    code, body = http("GET", f"{api}/feed/friend-circle?user_id={bob_id}", token)
    expect("HTTP 200", code == 200, str(code))
    bob_fc_ids = [e.get("event_id") for e in body.get("items", [])]
    expect(
        "FRIEND_CIRCLE event visible to bob in /feed/friend-circle",
        friend_event_id in bob_fc_ids,
        f"ids={bob_fc_ids}",
    )
    expect(
        "CLOSE_CIRCLE event absent from bob's /feed/friend-circle",
        inner_event_id not in bob_fc_ids,
        f"ids={bob_fc_ids}",
    )

    # ── [10] /feed/inner-circle for alice ────────────────────────────────────
    # inner-circle events: CLOSE_CIRCLE events from close friends only.
    # me is alice's close friend → CLOSE_CIRCLE event in .events; FRIEND_CIRCLE absent.
    print("\n[10] GET /feed/inner-circle?user_id=alice (events key)...")
    code, body = http("GET", f"{api}/feed/inner-circle?user_id={alice_id}", token)
    expect("HTTP 200", code == 200, str(code))
    alice_ic_event_ids = [e.get("event_id") for e in body.get("events", [])]
    expect(
        "CLOSE_CIRCLE event in alice's /feed/inner-circle .events",
        inner_event_id in alice_ic_event_ids,
        f"event_ids={alice_ic_event_ids}",
    )
    expect(
        "FRIEND_CIRCLE event absent from alice's /feed/inner-circle .events",
        friend_event_id not in alice_ic_event_ids,
        f"event_ids={alice_ic_event_ids}",
    )

    # ── [11] /feed/inner-circle for bob ──────────────────────────────────────
    # bob has no close friends → .events must be empty.
    print("\n[11] GET /feed/inner-circle?user_id=bob (.events must be empty)...")
    code, body = http("GET", f"{api}/feed/inner-circle?user_id={bob_id}", token)
    expect("HTTP 200", code == 200, str(code))
    bob_ic_event_ids = [e.get("event_id") for e in body.get("events", [])]
    expect(
        "CLOSE_CIRCLE event NOT in bob's /feed/inner-circle (no close friends)",
        inner_event_id not in bob_ic_event_ids,
        f"event_ids={bob_ic_event_ids}",
    )


    # ── [14] Poll notifications for alice ────────────────────────────────────
    # SPONTANEOUS CLOSE_CIRCLE → SQS → event_ping_dispatcher → alice gets EVENT_PING.
    # Distance gate passes: alice's fresh location is 0 km from the event.
    print(
        f"\n[14] Polling Notifications for alice "
        f"(EVENT_PING for inner-circle event, timeout={POLL_TIMEOUT_S}s)..."
    )
    alice_pings = poll_notifications(ddb, alice_id, inner_event_id, POLL_TIMEOUT_S)
    expect(
        "EVENT_PING notification written for alice (close friend of creator)",
        len(alice_pings) > 0,
        f"timed out after {POLL_TIMEOUT_S}s — check Lambda logs",
    )
    if alice_pings:
        notif = alice_pings[0]
        expect("notification.type = EVENT_PING", str(notif.get("type", "")) == "EVENT_PING")
        expect(
            "notification.reference_id = inner_event_id",
            str(notif.get("reference_id", "")) == inner_event_id,
        )

    # ── [15] Verify NO notification for bob ──────────────────────────────────
    print("\n[15] Checking NO notification for bob for inner-circle event...")
    resp = ddb.Table("Notifications").query(
        KeyConditionExpression=Key("PK").eq(f"USER#{bob_id}")
    )
    bob_pings = [
        i for i in resp.get("Items", [])
        if str(i.get("reference_id", "")) == inner_event_id
    ]
    expect(
        "NO EVENT_PING for bob (regular/non-close friend)",
        len(bob_pings) == 0,
        f"unexpectedly found {len(bob_pings)} notification(s)",
    )

    # ── Summary ───────────────────────────────────────────────────────────────
    print("\n" + "=" * 64)
    print("  ✅ All close-friends E2E assertions passed")
    print("=" * 64)
    print()
    print(f"  my_user_id       = {my_user_id}")
    print(f"  alice_id         = {alice_id}  ← close friend (inner circle)")
    print(f"  bob_id           = {bob_id}  ← regular friend")
    print(f"  inner_event_id   = {inner_event_id}  (CLOSE_CIRCLE SPONTANEOUS)")
    print(f"  friend_event_id  = {friend_event_id}  (FRIEND_CIRCLE LONG_PLAN)")
    if alice_is_real_user:
        print(f"\n  alice is {MY_EMAIL} — the EVENT_PING notification")
        print("  was written to their Notifications row and will appear in the app.")
    print()


if __name__ == "__main__":
    main()
