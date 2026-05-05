#!/usr/bin/env python3
"""
e2e_global_event_search.py — End-to-end test for the global-event search feature.

Simulates the React Native frontend flow:
  1. Login via Cognito (USER_PASSWORD_AUTH)
  2. Autocomplete "zurich" → pick Zurich city place_id
  3. Cold search with the Zurich place_id  → cache miss  → measure latency
  4. Warm search with the same place_id    → cache hit   → measure latency
  5. Assert inside-events appear in results, outside-events don't
  6. Report absolute latency and the cache speedup factor

Prerequisites:
  - LocalStack running and terraform apply completed (environments/dev)
  - Global events seeded by terraform/environments/dev/seed/seed.sh
    (10 events: glbl-zrh-001..005 inside Zurich, glbl-out-001..005 outside)

Run:
  cd microservices/test
  source .venv/bin/activate
  python e2e_global_event_search.py [options]

Options (all have sensible defaults):
  --api-url URL           API Gateway base URL
                          (default: `terraform output api_gateway_url`)
  --client-id ID          Cognito app client ID
                          (default: `terraform output cognito_client_id`)
  --username EMAIL        Cognito login (default: test.user003@example.com)
  --password PASS         Cognito password (default: TestPass123A)
  --search-text TEXT      Free-text used for autocomplete (default: zurich)
  --limit N               Page size passed to global-search (default: 50)
"""

import argparse
import json
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

# ---------------------------------------------------------------------------
# Expected event IDs — must match seed.sh
# ---------------------------------------------------------------------------

EVENTS_INSIDE = [
    {"event_id": "glbl-zrh-001", "title": "Zurich Film Festival Gala"},
    {"event_id": "glbl-zrh-002", "title": "ETH AI Research Summit"},
    {"event_id": "glbl-zrh-003", "title": "Langstrasse Street Food Festival"},
    {"event_id": "glbl-zrh-004", "title": "Sunrise Yoga at Lindenhuegel"},
    {"event_id": "glbl-zrh-005", "title": "Technopark Startup Demo Day"},
]

EVENTS_OUTSIDE = [
    {"event_id": "glbl-out-001", "title": "Winterthur Jazz Festival"},
    {"event_id": "glbl-out-002", "title": "Bern Federal Run"},
    {"event_id": "glbl-out-003", "title": "Munich Craft Beer Open"},
    {"event_id": "glbl-out-004", "title": "Milan Design Week After-Party"},
    {"event_id": "glbl-out-005", "title": "Amsterdam Canal Light Run"},
]

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _run(cmd: str) -> str:
    return subprocess.check_output(cmd, shell=True, stderr=subprocess.STDOUT, text=True)


def _tf_outputs() -> dict:
    raw = _run("cd ../../terraform/environments/dev && terraform output -json")
    d = json.loads(raw)
    return {
        "api": d["api_gateway_url"]["value"],
        "client_id": d["cognito_client_id"]["value"],
    }


def _login(client_id: str, username: str, password: str) -> str:
    cmd = (
        f"docker exec localstack-main awslocal cognito-idp initiate-auth "
        f"--client-id {client_id} --auth-flow USER_PASSWORD_AUTH "
        f"--auth-parameters USERNAME={username},PASSWORD={password} "
        f"--region eu-west-3"
    )
    raw = _run(cmd)
    return json.loads(raw)["AuthenticationResult"]["IdToken"]


def _http(method: str, url: str, token: str, body: dict | None = None) -> tuple[int, Any]:
    req = urllib.request.Request(url, method=method)
    req.add_header("Authorization", f"Bearer {token}")
    data = None
    if body is not None:
        req.add_header("Content-Type", "application/json")
        data = json.dumps(body).encode()
    try:
        with urllib.request.urlopen(req, data=data, timeout=15) as r:
            raw = r.read().decode()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        return e.code, raw


def _http_timed(method: str, url: str, token: str) -> tuple[int, Any, float]:
    t0 = time.perf_counter()
    status, body = _http(method, url, token)
    elapsed = time.perf_counter() - t0
    return status, body, elapsed


def _check(label: str, condition: bool, detail: str = "") -> None:
    mark = "PASS" if condition else "FAIL"
    suffix = f"  —  {detail}" if detail else ""
    print(f"  [{mark}] {label}{suffix}")
    if not condition:
        sys.exit(1)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> None:
    parser = argparse.ArgumentParser(
        description="E2E test for global event search (Zurich-focused)",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--api-url", default="", help="API Gateway base URL")
    parser.add_argument("--client-id", default="", help="Cognito app client ID")
    parser.add_argument("--username", default="test.user003@example.com")
    parser.add_argument("--password", default="TestPass123A")
    parser.add_argument("--search-text", default="zurich",
                        help="Free-text for autocomplete to resolve Zurich place_id")
    parser.add_argument("--limit", type=int, default=50,
                        help="Page size for global-search (default: 50)")
    args = parser.parse_args()

    print("=" * 60)
    print("  Global Event Search — E2E Test")
    print("=" * 60)

    # ------------------------------------------------------------------
    # Step 0 — resolve runtime config
    # ------------------------------------------------------------------
    print("\n[0] Resolving runtime config …")
    if args.api_url and args.client_id:
        api = args.api_url.rstrip("/")
        client_id = args.client_id
        print(f"  Using provided values. API: {api}")
    else:
        outputs = _tf_outputs()
        api = outputs["api"].rstrip("/")
        client_id = outputs["client_id"]
        print(f"  Loaded from terraform output. API: {api}")

    # ------------------------------------------------------------------
    # Step 1 — authenticate
    # ------------------------------------------------------------------
    print(f"\n[1] Authenticating as {args.username} …")
    token = _login(client_id, args.username, args.password)
    print("  Authenticated OK.")

    # ------------------------------------------------------------------
    # Step 2 — autocomplete to resolve Zurich place_id
    # ------------------------------------------------------------------
    print(f"\n[2] Autocomplete '{args.search_text}' → resolve Zurich city place_id …")
    encoded_text = urllib.parse.quote(args.search_text)
    code, body = _http("GET", f"{api}/location/autocomplete?text={encoded_text}", token)
    _check("autocomplete HTTP 200", code == 200, str(code))
    _check("autocomplete returns a list", isinstance(body, list) and len(body) > 0,
           f"got: {type(body)}")
    _check(
        "each suggestion has required fields",
        all(k in body[0] for k in ("place_id", "name", "formatted_address", "city", "country")),
        str(body[0].keys()),
    )

    # Pick the first result whose city is "Zurich" — most prominent match
    zurich_place: dict | None = None
    for suggestion in body:
        city = (suggestion.get("city") or "").strip().lower()
        country = (suggestion.get("country") or "").strip()
        if city in ("zurich", "zürich"):
            zurich_place = suggestion
            break
        # Fallback: any Swiss result with "zurich" in the name
        if "zurich" in (suggestion.get("name") or "").lower() and country == "Switzerland":
            zurich_place = suggestion
            break

    _check("found a Zurich result in autocomplete", zurich_place is not None,
           f"suggestions: {[s.get('city') for s in body]}")
    place_id: str = zurich_place["place_id"]
    print(f"  place_id  : {place_id}")
    print(f"  name      : {zurich_place.get('name')}")
    print(f"  city      : {zurich_place.get('city')}")
    print(f"  lat/lon   : {zurich_place.get('lat')}, {zurich_place.get('lon')}")

    # ------------------------------------------------------------------
    # Step 3 — cold search (cache miss)
    # ------------------------------------------------------------------
    search_url = (
        f"{api}/event/global-search"
        f"?place_id={urllib.parse.quote(place_id)}"
        f"&offset=0&limit={args.limit}"
    )
    print(f"\n[3] Cold search (cache miss expected) …")
    print(f"  URL: {search_url}")
    code_cold, body_cold, t_cold = _http_timed("GET", search_url, token)
    _check("cold search HTTP 200", code_cold == 200, str(code_cold))
    _check("response has 'items' list", isinstance(body_cold.get("items"), list),
           str(type(body_cold)))
    print(f"  cold latency : {t_cold * 1000:.1f} ms  |  "
          f"count={body_cold.get('count')}  total={body_cold.get('total')}")

    # ------------------------------------------------------------------
    # Step 4 — warm search (cache hit — identical place_id)
    # ------------------------------------------------------------------
    print(f"\n[4] Warm search (cache hit expected) …")
    code_warm, body_warm, t_warm = _http_timed("GET", search_url, token)
    _check("warm search HTTP 200", code_warm == 200, str(code_warm))
    print(f"  warm latency : {t_warm * 1000:.1f} ms  |  "
          f"count={body_warm.get('count')}  total={body_warm.get('total')}")

    speedup = t_cold / t_warm if t_warm > 0 else float("inf")
    print(f"\n  Latency delta : {(t_cold - t_warm) * 1000:.1f} ms")
    print(f"  Speedup factor: {speedup:.1f}x  (warm / cold)")
    # Conservative lower bound — catches cache regressions without being flaky.
    _check(
        "warm search is faster than cold (cache speedup > 1.2x)",
        speedup > 1.2,
        f"speedup={speedup:.2f}x — cold={t_cold*1000:.1f}ms warm={t_warm*1000:.1f}ms",
    )

    # ------------------------------------------------------------------
    # Step 5 — result correctness assertions
    # ------------------------------------------------------------------
    print(f"\n[5] Verifying result correctness …")
    returned_ids: set[str] = {item.get("event_id") for item in body_warm.get("items", [])}

    print("  Inside Zurich events (expect: present)")
    for event in EVENTS_INSIDE:
        eid = event["event_id"]
        _check(
            f"  {eid} ({event['title'][:35]}) — INSIDE, must appear",
            eid in returned_ids,
            f"returned_ids={sorted(returned_ids)}",
        )

    print("  Outside Zurich events (expect: absent)")
    for event in EVENTS_OUTSIDE:
        eid = event["event_id"]
        _check(
            f"  {eid} ({event['title'][:35]}) — OUTSIDE, must be absent",
            eid not in returned_ids,
            "event appeared in results but should be outside Zurich polygon",
        )

    # ------------------------------------------------------------------
    # Step 6 — pagination sanity
    # ------------------------------------------------------------------
    print(f"\n[6] Pagination sanity …")
    total = body_warm.get("total", 0)
    page_size = min(2, total)
    if total > 0 and page_size > 0:
        page_url = (
            f"{api}/event/global-search"
            f"?place_id={urllib.parse.quote(place_id)}"
            f"&offset=0&limit={page_size}"
        )
        code_p, body_p = _http("GET", page_url, token)
        _check("paginated HTTP 200", code_p == 200, str(code_p))
        _check(
            f"page returns <= {page_size} items",
            len(body_p.get("items", [])) <= page_size,
        )
        _check("total is stable across pages", body_p.get("total") == total,
               f"{body_p.get('total')} != {total}")
        print(f"  page(offset=0, limit={page_size}) → {len(body_p.get('items', []))} items, total={body_p.get('total')}")
    else:
        print("  No results to paginate — skipping.")

    # ------------------------------------------------------------------
    # Summary
    # ------------------------------------------------------------------
    print("\n" + "=" * 60)
    print("  All assertions passed.")
    print(f"  Cold (Geoapify roundtrip) : {t_cold * 1000:.1f} ms")
    print(f"  Warm (in-process cache)   : {t_warm * 1000:.1f} ms")
    print(f"  Speedup                   : {speedup:.1f}x")
    print(f"  Events matched (inside)   : {len(EVENTS_INSIDE)}/{len(EVENTS_INSIDE)}")
    print(f"  Events excluded (outside) : {len(EVENTS_OUTSIDE)}/{len(EVENTS_OUTSIDE)}")
    print("=" * 60)


if __name__ == "__main__":
    main()
