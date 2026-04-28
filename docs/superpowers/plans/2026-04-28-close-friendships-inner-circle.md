# Close Friendships / Inner Circle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `close` boolean to friendship items and use it to restrict inner-circle event feeds and event-ping notifications to close friends only, with a profile-screen toggle button for managing membership (max 25 per user).

**Architecture:** The `close` boolean is persisted on both sides of the SocialGraph friendship item. The social service exposes a new `PATCH /social/close-friendship` endpoint. The event service's `GET /event/friends-events` is rewritten to return only close-friends' upcoming events. The event ping dispatcher queries only close friendships before dispatching notifications. The profile screen friend list gains an "ADD INNER CIRCLE / REMOVE INNER CIRCLE" toggle button.

**Tech Stack:** FastAPI (Python 3.11), DynamoDB (boto3 / moto tests), AWS Lambda (Python), React Native / Expo, Terraform (API Gateway route addition)

---

## File Map

| File | Change |
|---|---|
| `microservices/test/conftest.py` | Add `social_client` fixture |
| `microservices/test/test_social_service.py` | New — PATCH endpoint tests |
| `microservices/social/main.py` | Add `ToggleCloseBody` model + `PATCH /social/close-friendship`; add `close` field to enriched-friends response |
| `microservices/test/test_event_service.py` | Replace `TestFriendsEventsRadiusFilter` class with `TestFriendsEventsCloseOnly` |
| `microservices/event/main.py` | Rewrite `friends_events()` to query close-friends only via `close=True` filter + `CreatedByTimeIndex` GSI |
| `microservices/test/test_event_ping_dispatcher.py` | Add `TestCloseOnlyDispatch` class |
| `terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/handler.py` | Replace `_get_friends()` with `_get_close_friends()`; update `lambda_handler` call site |
| `terraform/modules/apigateway/apigateway.tf` | Add `close_friendship` endpoint under `social` service |
| `app/profile.tsx` | Add `close?: boolean` to `Friend` interface; add `toggleInnerCircle()` function; replace friend list item with row containing navigation touch target + inner-circle toggle button |

---

## Task 1: conftest + failing social service tests

**Files:**
- Modify: `microservices/test/conftest.py`
- Create: `microservices/test/test_social_service.py`

- [ ] **Step 1: Add `social_client` fixture to conftest**

In `microservices/test/conftest.py`, append after the `newsletter_client` fixture (end of file):

```python
@pytest.fixture()
def social_client():
    return _make_client("social")
```

- [ ] **Step 2: Create `test_social_service.py` with failing tests**

Create `microservices/test/test_social_service.py`:

```python
import boto3
import pytest


def _seed_friendship(user_id, friend_id, close=False):
    table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
    for pk, sk in [(user_id, friend_id), (friend_id, user_id)]:
        table.put_item(Item={
            "PK": f"USER#{pk}",
            "SK": f"FRIEND#{sk}",
            "status": "FRIENDS",
            **({"close": close} if close else {}),
        })


class TestToggleCloseFriendship:
    def test_set_close_returns_close_true(self, social_client):
        _seed_friendship("u1", "u2")
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "u2", "close": True},
        )
        assert r.status_code == 200
        assert r.json()["close"] is True

    def test_both_sides_updated(self, social_client):
        _seed_friendship("u1", "u2")
        social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "u2", "close": True},
        )
        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
        item_reverse = table.get_item(
            Key={"PK": "USER#u2", "SK": "FRIEND#u1"}
        ).get("Item", {})
        assert item_reverse.get("close") is True

    def test_unset_close_returns_close_false(self, social_client):
        _seed_friendship("u1", "u2", close=True)
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "u2", "close": False},
        )
        assert r.status_code == 200
        assert r.json()["close"] is False

    def test_not_found_returns_404(self, social_client):
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "u99", "close": True},
        )
        assert r.status_code == 404

    def test_pending_friendship_returns_404(self, social_client):
        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
        table.put_item(Item={
            "PK": "USER#u1", "SK": "FRIEND#u2",
            "status": "PENDING", "initiated_by": "u1",
        })
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "u2", "close": True},
        )
        assert r.status_code == 404

    def test_max_25_limit_enforced(self, social_client):
        table = boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph")
        for i in range(25):
            _seed_friendship("u1", f"f{i}", close=True)
        _seed_friendship("u1", "f_extra")
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "f_extra", "close": True},
        )
        assert r.status_code == 422

    def test_already_close_idempotent_no_limit_error(self, social_client):
        """Setting an already-close friend to close=True must not count as a new addition."""
        for i in range(25):
            _seed_friendship("u1", f"f{i}", close=True)
        r = social_client.patch(
            "/social/close-friendship",
            json={"user_id": "u1", "friend_id": "f0", "close": True},
        )
        assert r.status_code == 200
```

- [ ] **Step 3: Run tests — verify all fail (RED)**

```bash
cd microservices/test
python -m pytest test_social_service.py -v 2>&1 | tail -20
```

Expected: all 7 tests fail with connection or 404 errors (endpoint does not exist yet).

---

## Task 2: Implement PATCH /social/close-friendship + enriched-friends close field

**Files:**
- Modify: `microservices/social/main.py`

- [ ] **Step 1: Add `ToggleCloseBody` model**

In `microservices/social/main.py`, after the `FriendActionBody` class (around line 44), add:

```python
class ToggleCloseBody(BaseModel):
    user_id: str
    friend_id: str
    close: bool
```

- [ ] **Step 2: Add PATCH endpoint**

After the `get_status_path` function (before the FastAPI app definition at the bottom of the router section), add:

```python
@router.patch("/close-friendship")
def toggle_close_friendship(req: ToggleCloseBody):
    item = social_graph_table.get_item(
        Key={"PK": f"USER#{req.user_id}", "SK": f"FRIEND#{req.friend_id}"}
    ).get("Item")
    if not item or item.get("status") != "FRIENDS":
        raise HTTPException(status_code=404, detail="Friendship not found")

    if req.close and not item.get("close", False):
        resp = social_graph_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{req.user_id}"),
            FilterExpression=Attr("status").eq("FRIENDS") & Attr("close").eq(True),
        )
        if len(resp.get("Items", [])) >= 25:
            raise HTTPException(status_code=422, detail="Inner circle limit of 25 reached")

    for pk_user, sk_user in [
        (req.user_id, req.friend_id),
        (req.friend_id, req.user_id),
    ]:
        social_graph_table.update_item(
            Key={"PK": f"USER#{pk_user}", "SK": f"FRIEND#{sk_user}"},
            UpdateExpression="SET close = :c",
            ExpressionAttributeValues={":c": req.close},
        )

    return {"user_id": req.user_id, "friend_id": req.friend_id, "close": req.close}
```

- [ ] **Step 3: Add `close` field to enriched-friends response**

In `get_friends_enriched`, replace the friend-ID extraction loop:

```python
        # OLD — extract friend IDs only
        friend_ids = []
        for item in items:
            try:
                sk = item.get("SK", "")
                if sk:
                    friend_id = sk.removeprefix("FRIEND#")
                    friend_ids.append(friend_id)
            except Exception as item_err:
                print(f"[SOCIAL_SVC] Error parsing item: {item_err}, item: {item}")
```

with:

```python
        # NEW — also capture close flag per friend
        friend_ids = []
        close_by_id: dict[str, bool] = {}
        for item in items:
            try:
                sk = item.get("SK", "")
                if sk:
                    friend_id = sk.removeprefix("FRIEND#")
                    friend_ids.append(friend_id)
                    close_by_id[friend_id] = bool(item.get("close", False))
            except Exception as item_err:
                print(f"[SOCIAL_SVC] Error parsing item: {item_err}, item: {item}")
```

Then in the same function, replace the `enriched_friends.append(...)` call:

```python
                    enriched_friends.append({
                        "user_id": profile.get("user_id", friend_id),
                        "username": profile.get("username", ""),
                        "first_name": profile.get("first_name", ""),
                        "last_name": profile.get("last_name", ""),
                        "profile_picture_url": profile.get("profile_picture_url") or None,
                        "created_at": profile.get("created_at"),
                    })
```

with:

```python
                    enriched_friends.append({
                        "user_id": profile.get("user_id", friend_id),
                        "username": profile.get("username", ""),
                        "first_name": profile.get("first_name", ""),
                        "last_name": profile.get("last_name", ""),
                        "profile_picture_url": profile.get("profile_picture_url") or None,
                        "created_at": profile.get("created_at"),
                        "close": close_by_id.get(friend_id, False),
                    })
```

- [ ] **Step 4: Run tests — verify all pass (GREEN)**

```bash
cd microservices/test
python -m pytest test_social_service.py -v 2>&1 | tail -20
```

Expected: 7 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add microservices/social/main.py microservices/test/conftest.py microservices/test/test_social_service.py
git commit -m "feat(social): PATCH /social/close-friendship with 25-limit; enrich close field in /enriched-friends"
```

---

## Task 3: Failing event service close-only tests

**Files:**
- Modify: `microservices/test/test_event_service.py`

- [ ] **Step 1: Replace old radius filter test class with close-only test class**

In `microservices/test/test_event_service.py`, delete the entire `TestFriendsEventsRadiusFilter` class (from `class TestFriendsEventsRadiusFilter:` through the end of its last method) and replace it with:

```python
class TestFriendsEventsCloseOnly:
    """friends-events returns only events from close friends with start_time > now."""

    _FUTURE = "2099-01-01T12:00:00+00:00"
    _PAST   = "2000-01-01T12:00:00+00:00"

    @staticmethod
    def _seed_friendship(user_id, friend_id, close: bool):
        boto3.resource("dynamodb", region_name="eu-west-3").Table("SocialGraph").put_item(Item={
            "PK": f"USER#{user_id}", "SK": f"FRIEND#{friend_id}",
            "status": "FRIENDS",
            **({"close": True} if close else {}),
        })

    @staticmethod
    def _seed_event(event_id, creator, start_time):
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": f"EVENT#{event_id}", "SK": "METADATA",
            "event_id": event_id,
            "title": "Test Event",
            "start_time": start_time,
            "event_type": "LONG_PLAN",
            "created_by": creator,
            "created_at": "2026-01-01T00:00:00+00:00",
            "visibility": "FRIEND_CIRCLE",
        })

    def test_close_friend_event_returned(self, event_client):
        self._seed_friendship("me", "f1", close=True)
        self._seed_event("ev1", "f1", self._FUTURE)
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert any(e["event_id"] == "ev1" for e in r.json()["items"])

    def test_non_close_friend_event_excluded(self, event_client):
        self._seed_friendship("me", "f2", close=False)
        self._seed_event("ev2", "f2", self._FUTURE)
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert not any(e["event_id"] == "ev2" for e in r.json()["items"])

    def test_past_event_excluded(self, event_client):
        self._seed_friendship("me", "f3", close=True)
        self._seed_event("ev3", "f3", self._PAST)
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert not any(e["event_id"] == "ev3" for e in r.json()["items"])

    def test_empty_list_when_no_close_friends(self, event_client):
        self._seed_friendship("me", "f4", close=False)
        self._seed_event("ev4", "f4", self._FUTURE)
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert r.json() == {"count": 0, "items": []}

    def test_already_rsvped_event_excluded(self, event_client):
        self._seed_friendship("me", "f5", close=True)
        self._seed_event("ev5", "f5", self._FUTURE)
        boto3.resource("dynamodb", region_name="eu-west-3").Table("Events").put_item(Item={
            "PK": "USER#me#RSVP", "SK": "EVENT#ev5", "event_id": "ev5", "response": "ATTEND",
        })
        r = event_client.get("/event/friends-events", params={"user_id": "me"})
        assert r.status_code == 200
        assert not any(e["event_id"] == "ev5" for e in r.json()["items"])
```

- [ ] **Step 2: Run tests — verify all fail (RED)**

```bash
cd microservices/test
python -m pytest test_event_service.py::TestFriendsEventsCloseOnly -v 2>&1 | tail -15
```

Expected: 5 tests fail — the current implementation reads `is_close_friend`, not `close`.

---

## Task 4: Rewrite event service friends_events()

**Files:**
- Modify: `microservices/event/main.py:495-585`

- [ ] **Step 1: Replace the `friends_events` function**

In `microservices/event/main.py`, replace the entire `friends_events` function (from `@router.get("/friends-events")` through the closing `return` statement) with:

```python
@router.get("/friends-events")
async def friends_events(user_id: str):
    """
    Returns upcoming events from close friends (friendship close=True) that the
    calling user has not yet RSVPed to. start_time > now is enforced via the
    CreatedByTimeIndex GSI sort key.
    """
    # 1. Get event IDs the user has already responded to
    rsvp_resp = events_table.query(
        KeyConditionExpression=(
            Key("PK").eq(f"USER#{user_id}#RSVP") &
            Key("SK").begins_with("EVENT#")
        )
    )
    responded_ids: set[str] = {item["event_id"] for item in rsvp_resp.get("Items", [])}

    # 2. Get close friends only
    graph_resp = social_graph_table.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS") & Attr("close").eq(True),
    )
    close_friend_ids = [
        item["SK"].removeprefix("FRIEND#")
        for item in graph_resp.get("Items", [])
        if item.get("SK", "").startswith("FRIEND#")
    ]

    if not close_friend_ids:
        return {"count": 0, "items": []}

    # 3. Collect upcoming events from each close friend using the GSI
    now_iso = datetime.now(timezone.utc).isoformat()
    all_events: list[dict] = []

    for friend_id in close_friend_ids:
        resp = events_table.query(
            IndexName="CreatedByTimeIndex",
            KeyConditionExpression=(
                Key("created_by").eq(friend_id) &
                Key("start_time").gt(now_iso)
            ),
            FilterExpression=Attr("SK").eq("METADATA"),
        )
        for item in resp.get("Items", []):
            if item.get("event_id", "") not in responded_ids:
                all_events.append(item)

    # 4. Enrich with creator username and profile picture
    creator_ids = {item.get("created_by") for item in all_events if item.get("created_by")}
    creator_usernames: dict[str, str] = {}
    creator_pics: dict[str, str | None] = {}
    for creator_id in creator_ids:
        profile = users_table.get_item(
            Key={"PK": f"USER#{creator_id}", "SK": "PROFILE"}
        ).get("Item")
        if profile:
            creator_usernames[creator_id] = profile.get("username", creator_id)
            creator_pics[creator_id] = profile.get("profile_picture_url")

    for item in all_events:
        cid = item.get("created_by", "")
        item["created_by_username"] = creator_usernames.get(cid, cid)
        item["created_by_profile_picture_url"] = creator_pics.get(cid)

    all_events.sort(key=lambda x: x.get("start_time", ""))
    return {"count": len(all_events), "items": all_events}
```

- [ ] **Step 2: Also remove the now-unused `_filter_event_by_radius` function**

Delete the function body (lines 47–59 in the original file):

```python
def _filter_event_by_radius(event_item: dict, is_close_friend: bool, caller_lat, caller_lon, radius_km) -> bool:
    """Return True iff this event should be visible to the caller."""
    if event_item.get("event_type") == "LONG_PLAN":
        return True
    if is_close_friend:
        return True
    if "location_lat" not in event_item or "location_lon" not in event_item:
        return True  # legacy events without coords degrade open
    d = haversine_km(
        float(caller_lat), float(caller_lon),
        float(event_item["location_lat"]), float(event_item["location_lon"]),
    )
    return d <= float(radius_km)
```

- [ ] **Step 3: Run tests — verify pass (GREEN)**

```bash
cd microservices/test
python -m pytest test_event_service.py::TestFriendsEventsCloseOnly -v 2>&1 | tail -15
```

Expected: 5 tests PASS.

- [ ] **Step 4: Run full event test suite to check for regressions**

```bash
cd microservices/test
python -m pytest test_event_service.py -v 2>&1 | tail -20
```

Expected: all tests pass (the replaced class no longer exists).

- [ ] **Step 5: Commit**

```bash
git add microservices/event/main.py microservices/test/test_event_service.py
git commit -m "feat(event): friends-events returns close-friends-only upcoming events via close=True filter"
```

---

## Task 5: Failing event ping dispatcher tests

**Files:**
- Modify: `microservices/test/test_event_ping_dispatcher.py`

- [ ] **Step 1: Add `TestCloseOnlyDispatch` class**

Append to the end of `microservices/test/test_event_ping_dispatcher.py`:

```python
class TestCloseOnlyDispatch:
    """Dispatcher sends pings only to close friends (close=True on friendship item)."""

    def test_close_friend_receives_ping(self, epd_handler, social_graph, connections, notifications):
        social_graph.put_item(Item={
            "PK": "USER#creator1", "SK": "FRIEND#closefriend",
            "status": "FRIENDS", "close": True,
        })
        _seed_active_connection(connections, "closefriend", "conn-close")
        with patch("handler._post_to_connection", return_value=True) as mock_post:
            epd_handler.lambda_handler(
                _sqs_event([{"event_id": "e1", "creator_user_id": "creator1"}]), {}
            )
        mock_post.assert_called_once()
        all_notifs = notifications.scan()["Items"]
        assert any(n["PK"] == "USER#closefriend" for n in all_notifs)

    def test_non_close_friend_not_pinged(self, epd_handler, social_graph, connections, notifications):
        social_graph.put_item(Item={
            "PK": "USER#creator1", "SK": "FRIEND#nonfriend",
            "status": "FRIENDS",
            # no close attribute — treated as not close
        })
        _seed_active_connection(connections, "nonfriend", "conn-noncl")
        with patch("handler._post_to_connection", return_value=True) as mock_post:
            epd_handler.lambda_handler(
                _sqs_event([{"event_id": "e2", "creator_user_id": "creator1"}]), {}
            )
        mock_post.assert_not_called()
        all_notifs = notifications.scan()["Items"]
        assert not any(n["PK"] == "USER#nonfriend" for n in all_notifs)

    def test_close_false_friend_not_pinged(self, epd_handler, social_graph, connections, notifications):
        social_graph.put_item(Item={
            "PK": "USER#creator1", "SK": "FRIEND#falseclose",
            "status": "FRIENDS", "close": False,
        })
        _seed_active_connection(connections, "falseclose", "conn-fc")
        with patch("handler._post_to_connection", return_value=True) as mock_post:
            epd_handler.lambda_handler(
                _sqs_event([{"event_id": "e3", "creator_user_id": "creator1"}]), {}
            )
        mock_post.assert_not_called()
```

Note: `boto3.dynamodb.conditions` is already imported via `from boto3.dynamodb.conditions import Key, Attr` at the top of the handler; for the test file add `import boto3.dynamodb.conditions` at the top of the new class or use the existing `boto3` import.

- [ ] **Step 2: Run tests — verify fail (RED)**

```bash
cd microservices/test
python -m pytest test_event_ping_dispatcher.py::TestCloseOnlyDispatch -v 2>&1 | tail -15
```

Expected: 3 tests fail — dispatcher currently calls `_get_friends()` which fetches all FRIENDS-status items regardless of `close`.

---

## Task 6: Implement _get_close_friends() in event ping dispatcher

**Files:**
- Modify: `terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/handler.py`

- [ ] **Step 1: Replace `_get_friends` with `_get_close_friends`**

In `handler.py`, replace:

```python
def _get_friends(creator_user_id):
    resp = _social_graph.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{creator_user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS"),
    )
    return [item["SK"].removeprefix("FRIEND#") for item in resp.get("Items", [])]
```

with:

```python
def _get_close_friends(creator_user_id):
    resp = _social_graph.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{creator_user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS") & Attr("close").eq(True),
    )
    return [item["SK"].removeprefix("FRIEND#") for item in resp.get("Items", [])]
```

- [ ] **Step 2: Update the call site in `lambda_handler`**

In `lambda_handler`, replace:

```python
            elif creator_user_id:
                for friend_id in _get_friends(creator_user_id):
                    _dispatch_to_friend(friend_id, event_id, event_type, event_lat, event_lon)
```

with:

```python
            elif creator_user_id:
                for friend_id in _get_close_friends(creator_user_id):
                    _dispatch_to_friend(friend_id, event_id, event_type, event_lat, event_lon)
```

- [ ] **Step 3: Run tests — verify pass (GREEN)**

```bash
cd microservices/test
python -m pytest test_event_ping_dispatcher.py::TestCloseOnlyDispatch -v 2>&1 | tail -15
```

Expected: 3 tests PASS.

- [ ] **Step 4: Run full dispatcher test suite**

```bash
cd microservices/test
python -m pytest test_event_ping_dispatcher.py -v 2>&1 | tail -20
```

Expected: all tests pass (existing `_seed_friend` helper seeds without `close`, matching the `_get_close_friends` filter; those tests use `target_friend_id` to bypass the social graph lookup, so they are unaffected).

- [ ] **Step 5: Commit**

```bash
git add terraform/modules/notification_lambdas/lambda/event_ping_dispatcher/handler.py microservices/test/test_event_ping_dispatcher.py
git commit -m "feat(lambda): event ping dispatcher sends only to close friends (close=True)"
```

---

## Task 7: API Gateway — add PATCH /social/close-friendship route

**Files:**
- Modify: `terraform/modules/apigateway/apigateway.tf`

- [ ] **Step 1: Add the new endpoint to the `social` service block**

In `terraform/modules/apigateway/apigateway.tf`, inside the `social.endpoints` map (after the `status` entry), add:

```hcl
        close_friendship = {
          path    = "close-friendship"
          methods = ["PATCH"]
        }
```

The `social` block should now end with:

```hcl
        status = {
          path    = "status"
          methods = ["GET"]
        }
        close_friendship = {
          path    = "close-friendship"
          methods = ["PATCH"]
        }
      }
    }
```

- [ ] **Step 2: Format and validate**

```bash
cd terraform/modules/apigateway
terraform fmt
terraform validate
```

Expected: `Success! The configuration is valid.`

- [ ] **Step 3: Commit**

```bash
git add terraform/modules/apigateway/apigateway.tf
git commit -m "feat(terraform): register PATCH /social/close-friendship in API Gateway route map"
```

---

## Task 8: Profile screen — inner circle toggle button

**Files:**
- Modify: `app/profile.tsx`

- [ ] **Step 1: Add `close` to the `Friend` interface**

Replace:

```typescript
interface Friend {
    user_id: string;
    first_name: string;
    last_name: string;
    profile_picture_url?: string;
    username?: string;
}
```

with:

```typescript
interface Friend {
    user_id: string;
    first_name: string;
    last_name: string;
    profile_picture_url?: string;
    username?: string;
    close?: boolean;
}
```

- [ ] **Step 2: Add `toggleInnerCircle` function**

After the `fetchFriendRequests` function (around line 265), add:

```typescript
    async function toggleInnerCircle(friendId: string, currentlyClose: boolean) {
        if (!user?.user_id || !user?.token) return;
        setFriends(prev => prev.map(f =>
            f.user_id === friendId ? { ...f, close: !currentlyClose } : f
        ));
        try {
            await authenticatedFetch(
                '/social/close-friendship',
                user.token,
                {
                    method: 'PATCH',
                    body: JSON.stringify({ user_id: user.user_id, friend_id: friendId, close: !currentlyClose }),
                }
            );
        } catch (e: any) {
            setFriends(prev => prev.map(f =>
                f.user_id === friendId ? { ...f, close: currentlyClose } : f
            ));
            Alert.alert('Error', e.message?.includes('422') ? 'Inner circle is full (max 25)' : 'Failed to update');
        }
    }
```

- [ ] **Step 3: Replace the friend list item with a row that includes the toggle button**

Replace the entire `friends.map((friend) => (...))` block:

```tsx
                                    friends.map((friend) => (
                                        <TouchableOpacity
                                            key={friend.user_id}
                                            style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.cardDark, borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: COLORS.borderColor }}
                                            onPress={() => router.push(`/user/${friend.user_id}`)}
                                        >
                                            {friend.profile_picture_url ? (
                                                <Image
                                                    source={{ uri: friend.profile_picture_url }}
                                                    style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12, resizeMode: 'cover' }}
                                                />
                                            ) : (
                                                <View style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12, backgroundColor: COLORS.background, borderWidth: 1, borderColor: COLORS.borderColor, justifyContent: 'center', alignItems: 'center' }}>
                                                    <Ionicons name="person" size={22} color={COLORS.lightText} />
                                                </View>
                                            )}
                                            <Text style={{ flex: 1, color: COLORS.white, fontSize: 14, fontWeight: '900', letterSpacing: 0.3 }}>
                                                @{friend.username}
                                            </Text>
                                            <Ionicons name="chevron-forward" size={16} color={COLORS.purple} />
                                        </TouchableOpacity>
                                    ))
```

with:

```tsx
                                    friends.map((friend) => (
                                        <View
                                            key={friend.user_id}
                                            style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.cardDark, borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: friend.close ? COLORS.purple : COLORS.borderColor }}
                                        >
                                            <TouchableOpacity
                                                style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
                                                onPress={() => router.push(`/user/${friend.user_id}`)}
                                            >
                                                {friend.profile_picture_url ? (
                                                    <Image
                                                        source={{ uri: friend.profile_picture_url }}
                                                        style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12, resizeMode: 'cover' }}
                                                    />
                                                ) : (
                                                    <View style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12, backgroundColor: COLORS.background, borderWidth: 1, borderColor: COLORS.borderColor, justifyContent: 'center', alignItems: 'center' }}>
                                                        <Ionicons name="person" size={22} color={COLORS.lightText} />
                                                    </View>
                                                )}
                                                <Text style={{ flex: 1, color: COLORS.white, fontSize: 14, fontWeight: '900', letterSpacing: 0.3 }}>
                                                    @{friend.username}
                                                </Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                onPress={() => toggleInnerCircle(friend.user_id, !!friend.close)}
                                                style={{
                                                    paddingHorizontal: 10,
                                                    paddingVertical: 5,
                                                    borderRadius: 8,
                                                    backgroundColor: friend.close ? COLORS.purple : 'transparent',
                                                    borderWidth: 1,
                                                    borderColor: COLORS.purple,
                                                    marginLeft: 8,
                                                }}
                                            >
                                                <Text style={{ color: friend.close ? COLORS.white : COLORS.purple, fontSize: 10, fontWeight: '900' }}>
                                                    {friend.close ? 'INNER ✓' : '+ INNER'}
                                                </Text>
                                            </TouchableOpacity>
                                        </View>
                                    ))
```

- [ ] **Step 4: Run lint**

```bash
cd /path/to/project && npm run lint
```

Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add app/profile.tsx
git commit -m "feat(fe): inner circle toggle button on friend list items in profile screen"
```

---

## Task 9: E2E validation

- [ ] **Step 1: Apply Terraform dev environment**

```bash
cd terraform/environments/dev
terraform apply -auto-approve 2>&1 | tail -30
```

Expected: apply completes, new API Gateway route `PATCH /social/close-friendship` is registered.

- [ ] **Step 2: Run all microservice tests**

```bash
cd microservices/test
python -m pytest -v 2>&1 | tail -30
```

Expected: all suites green.

- [ ] **Step 3: Manual app validation checklist**

Launch the iOS simulator: `npm run ios`

1. Log in as the seeded test user (`test.user@example.com` / `TestPass123A`).
2. Navigate to the **Profile** tab → **CIRCLE** sub-tab.
3. Verify each friend item shows a `+ INNER` button (purple outline).
4. Tap `+ INNER` on a friend — button should flip to `INNER ✓` (solid purple) and card border turns purple.
5. Tap `INNER ✓` on the same friend — button reverts to `+ INNER`.
6. Add 25 friends to inner circle; tapping `+ INNER` on the 26th should show an "Inner circle is full (max 25)" alert.
7. Navigate to **Feed** tab → **INNER / EVENTS** — only close-friends' upcoming events should appear.
8. Remove a friend from inner circle; their events should no longer appear on next feed refresh.

- [ ] **Step 4: Final commit with README updates**

Update the following READMEs:
- `microservices/README.md` — document new `PATCH /social/close-friendship` endpoint and `close` field on friendship items
- `terraform/modules/apigateway/README.md` — add `PATCH /social/close-friendship` to the social service route table
- `terraform/modules/notification_lambdas/README.md` — note that event ping dispatcher now targets only close friends

```bash
git add microservices/README.md terraform/modules/apigateway/README.md terraform/modules/notification_lambdas/README.md
git commit -m "docs: close friendships / inner circle — update READMEs for social service, API gateway, and notification lambdas"
```
