#!/usr/bin/env python3
"""
Emulate frontend newsletter-producing interactions without launching the mobile app.

Flow:
1) Ensure seeded test user exists and authenticate in Cognito.
2) Resolve the currently logged-in user by email from Users table.
3) Create (or keep) FRIENDS relationship between seeded user and target user.
4) Create a daily post for seeded user (API mode or direct Dynamo mode).
5) Create an event for seeded user (API mode or direct Dynamo mode).
6) Write context json for backend orchestrator.

Usage:
    python3 scripts/e2e_newsletter_fe_emulator.py --logged-email you@example.com \
      --output /tmp/newsletter_e2e_context.json
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import boto3
from boto3.dynamodb.conditions import Attr, Key

LOCALSTACK_URL = "http://localhost:4566"
REGION = "eu-west-3"
SEEDED_EMAIL = "test.user@example.com"
SEEDED_PASSWORD = "TestPass123A"
SEEDED_USER_ID = "999"
DEFAULT_IMAGE_URL = "http://localhost:4566/user-media/100/photo1.jpg"


def _load_env_file() -> dict[str, str]:
    env_path = Path(__file__).resolve().parents[1] / ".env.local"
    if not env_path.exists():
        raise RuntimeError(".env.local not found. Run terraform apply and npm run sync-env first.")

    env: dict[str, str] = {}
    for raw in env_path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip()
    return env


def _infer_api_base_url() -> str:
    try:
        env = _load_env_file()
        base = env.get("EXPO_PUBLIC_API_BASE_URL")
        if base:
            return base
    except Exception:
        pass
    return f"{LOCALSTACK_URL}/_aws/execute-api/unknown/api"


def _read_cognito_client_id_from_terraform_state() -> str | None:
    state_path = Path(__file__).resolve().parents[1] / "terraform/environments/dev/terraform.tfstate"
    if not state_path.exists():
        return None

    try:
        state = json.loads(state_path.read_text())
    except Exception:
        return None

    for resource in state.get("resources", []):
        if resource.get("type") != "aws_cognito_user_pool_client":
            continue
        for instance in resource.get("instances", []):
            attributes = instance.get("attributes", {})
            client_id = attributes.get("id")
            if client_id:
                return str(client_id)
    return None


def _cognito_client() -> Any:
    return boto3.client(
        "cognito-idp",
        endpoint_url=LOCALSTACK_URL,
        region_name=REGION,
        aws_access_key_id="test",
        aws_secret_access_key="test",
    )


def _ddb_resource() -> Any:
    return boto3.resource(
        "dynamodb",
        endpoint_url=LOCALSTACK_URL,
        region_name=REGION,
        aws_access_key_id="test",
        aws_secret_access_key="test",
    )


def _authenticate_seeded_user(cognito: Any, client_id: str) -> str:
    response = cognito.initiate_auth(
        AuthFlow="USER_PASSWORD_AUTH",
        AuthParameters={"USERNAME": SEEDED_EMAIL, "PASSWORD": SEEDED_PASSWORD},
        ClientId=client_id,
    )
    return response["AuthenticationResult"]["IdToken"]


def _get_user_pool_id(cognito: Any) -> str:
    pools = cognito.list_user_pools(MaxResults=10).get("UserPools", [])
    if not pools:
        raise RuntimeError("No Cognito user pool found")
    return pools[0]["Id"]


def _ensure_seeded_cognito_user(cognito: Any, user_pool_id: str) -> None:
    try:
        cognito.admin_get_user(UserPoolId=user_pool_id, Username=SEEDED_EMAIL)
    except cognito.exceptions.UserNotFoundException:
        cognito.admin_create_user(
            UserPoolId=user_pool_id,
            Username=SEEDED_EMAIL,
            UserAttributes=[
                {"Name": "email", "Value": SEEDED_EMAIL},
                {"Name": "email_verified", "Value": "true"},
            ],
            TemporaryPassword="TempPass123A",
            MessageAction="SUPPRESS",
        )

    cognito.admin_set_user_password(
        UserPoolId=user_pool_id,
        Username=SEEDED_EMAIL,
        Password=SEEDED_PASSWORD,
        Permanent=True,
    )


def _resolve_user_id_by_email(users_table: Any, email: str) -> str:
    try:
        query = users_table.query(
            IndexName="EmailIndex",
            KeyConditionExpression=Key("email").eq(email),
        )
        items = query.get("Items", [])
        if items:
            return str(items[0].get("user_id") or items[0]["PK"].removeprefix("USER#"))
    except Exception:
        pass

    scan = users_table.scan(
        FilterExpression=Attr("email").eq(email) & Attr("SK").eq("PROFILE"),
    )
    items = scan.get("Items", [])
    if not items:
        raise RuntimeError(f"No PROFILE item found for email={email}")
    item = items[0]
    return str(item.get("user_id") or item["PK"].removeprefix("USER#"))


def _ensure_seeded_profile(users_table: Any) -> str:
    try:
        return _resolve_user_id_by_email(users_table, SEEDED_EMAIL)
    except Exception:
        pass

    users_table.put_item(
        Item={
            "PK": f"USER#{SEEDED_USER_ID}",
            "SK": "PROFILE",
            "user_id": SEEDED_USER_ID,
            "username": "test.user",
            "email": SEEDED_EMAIL,
            "first_name": "test",
            "last_name": "user",
            "location_lat": Decimal("47.3769"),
            "location_lon": Decimal("8.5417"),
            "event_discovery_radius_km": Decimal("20"),
            "account_type": "USER",
            "visibility": "public",
            "profile_picture_url": "http://localhost:4566/user-media/999/photo1.jpg",
            "created_at": "2026-03-18T00:00:00Z",
        }
    )
    return SEEDED_USER_ID


def _http_json(method: str, url: str, token: str, payload: dict[str, Any] | None = None) -> tuple[int, dict[str, Any]]:
    body = None if payload is None else json.dumps(payload).encode()
    request = Request(
        url,
        data=body,
        method=method,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}",
        },
    )
    try:
        with urlopen(request, timeout=20) as response:
            text = response.read().decode("utf-8")
            return response.status, (json.loads(text) if text else {})
    except HTTPError as exc:
        text = exc.read().decode("utf-8") if exc.fp else ""
        parsed: dict[str, Any] = {}
        if text:
            try:
                parsed = json.loads(text)
            except Exception:
                parsed = {"raw": text}
        return exc.code, parsed
    except URLError as exc:
        raise RuntimeError(f"HTTP request failed for {url}: {exc}") from exc


def _ensure_friendship(api_base: str, token: str, seeded_user_id: str, target_user_id: str) -> None:
    req_status, req_body = _http_json(
        "POST",
        f"{api_base}/social/request",
        token,
        {"from_user_id": seeded_user_id, "to_user_id": target_user_id},
    )
    if req_status not in (200, 409):
        raise RuntimeError(f"/social/request failed: status={req_status}, body={req_body}")

    accept_status, accept_body = _http_json(
        "POST",
        f"{api_base}/social/accept",
        token,
        {"user_id": target_user_id, "friend_id": seeded_user_id},
    )
    if accept_status not in (200, 404):
        raise RuntimeError(f"/social/accept failed: status={accept_status}, body={accept_body}")


def _create_daily_post(api_base: str, token: str, seeded_user_id: str) -> dict[str, Any]:
    payload = {
        "user_id": seeded_user_id,
        "post": "E2E newsletter synthetic post",
        "media_url": DEFAULT_IMAGE_URL,
        "media_type": "image",
        "events": [],
    }
    status, body = _http_json("POST", f"{api_base}/dailypost/create", token, payload)
    if status != 200:
        raise RuntimeError(f"/dailypost/create failed: status={status}, body={body}")
    return body


def _create_event_ping(api_base: str, token: str, seeded_user_id: str) -> dict[str, Any]:
    start_time = (datetime.now(timezone.utc) + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = {
        "user_id": seeded_user_id,
        "title": "E2E newsletter event",
        "description": "Synthetic event for newsletter pipeline validation",
        "location": "Zurich",
        "start_time": start_time,
        "event_type": "SPONTANEOUS",
    }
    status, body = _http_json("POST", f"{api_base}/event/ping", token, payload)
    if status != 200:
        raise RuntimeError(f"/event/ping failed: status={status}, body={body}")
    return body


def _put_friendship_direct(ddb: Any, seeded_user_id: str, target_user_id: str) -> None:
    social = ddb.Table("SocialGraph")
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    social.put_item(
        Item={
            "PK": f"USER#{seeded_user_id}",
            "SK": f"FRIEND#{target_user_id}",
            "status": "FRIENDS",
            "created_at": now,
        }
    )
    social.put_item(
        Item={
            "PK": f"USER#{target_user_id}",
            "SK": f"FRIEND#{seeded_user_id}",
            "status": "FRIENDS",
            "created_at": now,
        }
    )


def _create_daily_post_direct(ddb: Any, seeded_user_id: str) -> dict[str, Any]:
    daily_posts = ddb.Table("DailyPosts")
    created_at = datetime.now(timezone.utc)
    post_id = f"e2e-post-{int(created_at.timestamp())}"
    item = {
        "PK": f"USER#{seeded_user_id}",
        "SK": f"POST#{post_id}",
        "post_id": post_id,
        "content_id": post_id,
        "user_id": seeded_user_id,
        "post": "E2E newsletter synthetic post",
        "post_text": "E2E newsletter synthetic post",
        "media_url": DEFAULT_IMAGE_URL,
        "media_type": "image",
        "likes_count": 0,
        "created_at": created_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "expires_at": int((created_at + timedelta(hours=24)).timestamp()),
    }
    daily_posts.put_item(Item=item)
    return item


def _create_event_direct(ddb: Any, seeded_user_id: str) -> dict[str, Any]:
    events = ddb.Table("Events")
    now = datetime.now(timezone.utc)
    start_time = (now + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    event_id = f"e2e-event-{int(now.timestamp())}"
    item = {
        "PK": f"EVENT#{event_id}",
        "SK": "METADATA",
        "event_id": event_id,
        "title": "E2E newsletter event",
        "description": "Synthetic event for newsletter pipeline validation",
        "location": "Zurich",
        "location_name": "Zurich",
        "location_lat": Decimal("47.3769"),
        "location_lon": Decimal("8.5417"),
        "created_by": seeded_user_id,
        "event_type": "SPONTANEOUS",
        "start_time": start_time,
        "created_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "attendees": [],
    }
    events.put_item(Item=item)
    return item


def _parse_utc_timestamp(value: str | None) -> datetime | None:
    if not value:
        return None
    normalized = value.replace("Z", "+00:00")
    parsed = datetime.fromisoformat(normalized)
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--logged-email", required=True, help="Email of currently logged-in user")
    parser.add_argument("--output", default="/tmp/newsletter_e2e_context.json")
    parser.add_argument("--mode", choices=["direct", "api"], default="direct", help="Emulation mode: direct DynamoDB writes or API calls")
    parser.add_argument("--api-base-url", default=None, help="Optional API base URL, for example http://localhost:4566/rest/api")
    parser.add_argument("--cognito-client-id", default=None, help="Optional Cognito app client id")
    parser.add_argument("--reference-time-utc", default=None, help="Optional UTC timestamp used to backdate direct-mode content")
    args = parser.parse_args()

    api_base = args.api_base_url or _infer_api_base_url()

    cognito_client_id = args.cognito_client_id
    if not cognito_client_id:
        try:
            env = _load_env_file()
            cognito_client_id = env.get("EXPO_PUBLIC_COGNITO_CLIENT_ID")
        except Exception:
            cognito_client_id = None

    if not cognito_client_id:
        cognito_client_id = _read_cognito_client_id_from_terraform_state()

    if not cognito_client_id:
        raise RuntimeError("Cognito client id could not be resolved. Pass --cognito-client-id explicitly.")

    reference_time = _parse_utc_timestamp(args.reference_time_utc) or datetime.now(timezone.utc)
    ddb = _ddb_resource()
    users_table = ddb.Table("Users")

    seeded_user_id = _ensure_seeded_profile(users_table)
    target_user_id = _resolve_user_id_by_email(users_table, args.logged_email)

    if seeded_user_id == target_user_id:
        raise RuntimeError("Target user email resolves to seeded user; provide a different logged-in email")

    cognito = _cognito_client()
    user_pool_id = _get_user_pool_id(cognito)
    _ensure_seeded_cognito_user(cognito, user_pool_id)
    seeded_id_token = _authenticate_seeded_user(cognito, cognito_client_id)

    if args.mode == "api":
        _ensure_friendship(api_base, seeded_id_token, seeded_user_id, target_user_id)
        post_item = _create_daily_post(api_base, seeded_id_token, seeded_user_id)
        event_item = _create_event_ping(api_base, seeded_id_token, seeded_user_id)
    else:
        _put_friendship_direct(ddb, seeded_user_id, target_user_id)
        post_item = _create_daily_post_direct(ddb, seeded_user_id)
        event_item = _create_event_direct(ddb, seeded_user_id)

        # Backdate the synthetic content into the scheduler's 24h window when a
        # reference time is provided. This keeps the direct-mode emulation
        # aligned with the frozen backend clock used by the orchestrator.
        if reference_time:
            post_time = (reference_time - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%SZ")
            event_time = (reference_time - timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M:%SZ")

            ddb.Table("DailyPosts").update_item(
                Key={"PK": f"USER#{seeded_user_id}", "SK": post_item["SK"]},
                UpdateExpression="SET created_at = :created_at, expires_at = :expires_at",
                ExpressionAttributeValues={
                    ":created_at": post_time,
                    ":expires_at": int((reference_time + timedelta(hours=23)).timestamp()),
                },
            )
            ddb.Table("Events").update_item(
                Key={"PK": f"EVENT#{event_item['event_id']}", "SK": "METADATA"},
                UpdateExpression="SET created_at = :created_at, start_time = :start_time",
                ExpressionAttributeValues={
                    ":created_at": event_time,
                    ":start_time": (reference_time - timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                },
            )

    output = {
        "api_base": api_base,
        "seeded_user_id": seeded_user_id,
        "target_user_id": target_user_id,
        "target_email": args.logged_email,
        "seeded_email": SEEDED_EMAIL,
        "created_post_id": post_item.get("post_id") or post_item.get("content_id"),
        "created_event_id": event_item.get("event_id"),
        "created_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "mode": args.mode,
    }

    Path(args.output).write_text(json.dumps(output, indent=2))
    print(json.dumps(output, indent=2))
    print(f"Wrote context to {args.output}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise
