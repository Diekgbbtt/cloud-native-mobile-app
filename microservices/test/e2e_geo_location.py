"""
End-to-end test for the geo-location system against a live LocalStack deployment.

Prereqs:
- LocalStack running with `terraform apply` completed in environments/dev
- DynamoDB tables seeded (test.user@example.com / TestPass123A available)

Reads runtime IDs from `terraform output -json` so it works after every redeploy.

Run:
    cd microservices/test && source .venv/bin/activate
    python e2e_geo_location.py
"""

import base64
import json
import subprocess
import sys
import time
import urllib.request
import urllib.parse


def run(cmd):
    return subprocess.check_output(cmd, shell=True, stderr=subprocess.STDOUT, text=True)


def tf_outputs():
    out = run("cd ../../terraform/environments/dev && terraform output -json")
    d = json.loads(out)
    return {
        "api": d["api_gateway_url"]["value"],
        "client_id": d["cognito_client_id"]["value"],
    }


def login(client_id, username="test.user@example.com", password="TestPass123A"):
    cmd = (
        f"docker exec localstack-main awslocal cognito-idp initiate-auth "
        f"--client-id {client_id} --auth-flow USER_PASSWORD_AUTH "
        f"--auth-parameters USERNAME={username},PASSWORD={password} "
        f"--region eu-west-3"
    )
    raw = run(cmd)
    return json.loads(raw)["AuthenticationResult"]["IdToken"]


def http(method, url, token, body=None):
    req = urllib.request.Request(url, method=method)
    req.add_header("Authorization", f"Bearer {token}")
    if body is not None:
        req.add_header("Content-Type", "application/json")
        data = json.dumps(body).encode()
    else:
        data = None
    try:
        with urllib.request.urlopen(req, data=data, timeout=10) as r:
            raw = r.read().decode()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        return e.code, raw


def ddb_get(table, key):
    item_json = json.dumps(key)
    raw = run(
        f"docker exec localstack-main awslocal dynamodb get-item "
        f"--table-name {table} --key '{item_json}' --region eu-west-3"
    )
    return json.loads(raw).get("Item")


def ddb_put(table, item):
    item_json = json.dumps(item)
    run(
        f"docker exec localstack-main awslocal dynamodb put-item "
        f"--table-name {table} --item '{item_json}' --region eu-west-3"
    )


def expect(label, condition, detail=""):
    mark = "PASS" if condition else "FAIL"
    print(f"  [{mark}] {label}{('  — ' + detail) if detail else ''}")
    if not condition:
        sys.exit(1)


def main():
    print("=== Geo-location E2E ===")
    out = tf_outputs()
    api = out["api"]
    print(f"  API: {api}")
    token = login(out["client_id"])
    sub = json.loads(base64.urlsafe_b64decode(token.split(".")[1] + "==").decode())["sub"]
    print(f"  Logged in. Cognito sub={sub[:8]}…")

    # 1. Autocomplete
    print("\n[1] /location/autocomplete")
    code, body = http("GET", f"{api}/location/autocomplete?text=eth%20zurich", token)
    expect("HTTP 200", code == 200, str(code))
    expect("at least one suggestion", isinstance(body, list) and len(body) > 0)
    expect(
        "first result has normalised fields",
        all(k in body[0] for k in ("place_id", "name", "formatted_address", "city", "country", "lat", "lon")),
    )
    expect("first result is in Zurich", body[0]["city"] == "Zurich")

    # 2. PATCH location for test user (USER#999) and friend (USER#100)
    print("\n[2] PATCH /user/location for USER#999 and USER#100")
    for uid, lat, lon in [("999", 47.3769, 8.5417), ("100", 47.3770, 8.5418)]:
        code, _ = http(
            "PATCH",
            f"{api}/user/location?user_id={uid}",
            token,
            {"lat": lat, "lon": lon, "captured_at": "2026-04-28T10:00:00Z"},
        )
        expect(f"USER#{uid} → 204", code == 204, str(code))
        item = ddb_get("Users", {"PK": {"S": f"USER#{uid}"}, "SK": {"S": "PROFILE"}})
        expect(f"USER#{uid}.location_updated_at present", "location_updated_at" in (item or {}))
        expect(
            f"USER#{uid}.location_lat persisted",
            float(item["location_lat"]["N"]) == lat,
        )

    # 3. Create SPONTANEOUS event from USER#999 in Zurich
    print("\n[3] POST /event/ping — SPONTANEOUS event in Zurich by USER#999")
    code, body = http(
        "POST",
        f"{api}/event/ping",
        token,
        {
            "user_id": "999",
            "title": "E2E Test Coffee",
            "description": "End-to-end test event at ETH Zurich",
            "place": {
                "name": "ETH Zurich",
                "formatted_address": "ETH Zurich, Ramistrasse 101, 8092 Zurich",
                "city": "Zurich",
                "country": "Switzerland",
                "source": "geoapify",
            },
            "location_lat": 47.3769,
            "location_lon": 8.5417,
            "start_time": "2099-04-28T18:00:00Z",
            "event_type": "SPONTANEOUS",
            "visibility": "FRIEND_CIRCLE",
        },
    )
    expect("HTTP 200", code == 200, str(code))
    spont_event_id = body["event_id"]
    expect("event has geohash5='u0qjd'", body.get("geohash5") == "u0qjd")
    expect("event has structured place.city", body.get("place", {}).get("city") == "Zurich")
    expect("event has top-level location_lat", "location_lat" in body)
    expect("event drops legacy 'radius'", "radius" not in body)

    # Allow eventual consistency for SQS / table reads
    time.sleep(0.5)

    # 4. Friend within radius (alice = USER#100, in Zurich) sees the event
    print("\n[4] /event/friends-events for USER#100 (Zurich) — must INCLUDE event")
    code, body = http("GET", f"{api}/event/friends-events?user_id=100", token)
    expect("HTTP 200", code == 200, str(code))
    ids = [e.get("event_id") for e in body.get("items", [])]
    expect(f"event {spont_event_id[:8]}… in alice's feed (within radius)", spont_event_id in ids)

    # 5. Move alice FAR (Paris) → SPONTANEOUS event must be filtered out
    print("\n[5] Move USER#100 to Paris → SPONTANEOUS must be filtered out by radius gate")
    code, _ = http(
        "PATCH",
        f"{api}/user/location?user_id=100",
        token,
        {"lat": 48.8566, "lon": 2.3522, "captured_at": "2026-04-28T10:00:00Z"},
    )
    expect("PATCH alice→Paris 204", code == 204)
    code, body = http("GET", f"{api}/event/friends-events?user_id=100", token)
    ids = [e.get("event_id") for e in body.get("items", [])]
    expect(f"event {spont_event_id[:8]}… NOT visible to far alice", spont_event_id not in ids)

    # 6. Inject LONG_PLAN from bob (USER#200) and confirm distance bypass
    print("\n[6] Inject LONG_PLAN from USER#200 and confirm it bypasses distance gate")
    ddb_put("Events", {
        "PK": {"S": "EVENT#e2e-longplan"},
        "SK": {"S": "METADATA"},
        "event_id": {"S": "e2e-longplan"},
        "title": {"S": "E2E Long Plan"},
        "description": {"S": "Visible regardless of distance"},
        "place": {"M": {
            "name": {"S": "Sky Bar"},
            "formatted_address": {"S": "Sky Bar, Zurich"},
            "city": {"S": "Zurich"},
            "country": {"S": "Switzerland"},
            "source": {"S": "geoapify"},
        }},
        "location_lat": {"N": "47.3769"},
        "location_lon": {"N": "8.5417"},
        "geohash5": {"S": "u0qjd"},
        "start_time": {"S": "2099-04-30T19:00:00Z"},
        "event_type": {"S": "LONG_PLAN"},
        "created_by": {"S": "200"},
        "created_at": {"S": "2026-04-28T08:30:00Z"},
        "visibility": {"S": "FRIEND_CIRCLE"},
    })
    code, body = http("GET", f"{api}/event/friends-events?user_id=100", token)
    ids = [e.get("event_id") for e in body.get("items", [])]
    expect("e2e-longplan visible to far alice (LONG_PLAN bypasses gate)", "e2e-longplan" in ids)

    # 7. Stale-location degrades open: caller without fresh coords sees everything
    print("\n[7] Stale location → degrade open (caller sees all friend events)")
    # Manually mark alice's location as old
    ddb_put("Users", {
        "PK": {"S": "USER#100"}, "SK": {"S": "PROFILE"},
        "username": {"S": "alice"}, "email": {"S": "alice@test.com"},
        "location_lat": {"N": "48.8566"}, "location_lon": {"N": "2.3522"},
        "location_updated_at": {"S": "2020-01-01T00:00:00Z"},
        "event_discovery_radius_km": {"N": "20"},
        "account_type": {"S": "USER"}, "visibility": {"S": "public"},
        "profile_picture_url": {"S": "http://localhost:4566/user-media/100/photo1.jpg"},
        "created_at": {"S": "2026-03-05T10:00:00Z"},
    })
    code, body = http("GET", f"{api}/event/friends-events?user_id=100", token)
    ids = [e.get("event_id") for e in body.get("items", [])]
    expect(f"SPONTANEOUS {spont_event_id[:8]}… visible again (degrade open)", spont_event_id in ids)

    print("\n=== All E2E geo-location assertions passed ===")


if __name__ == "__main__":
    main()
