#!/usr/bin/env python3
"""
Preaamble: this test does not replicate sufficiently realistically the newsletter backend system, since the lamda functions is loaded as module and executed in the scritp context hence from the guest host rather than in a localstack container.   

Backend-side E2E orchestrator for the newsletter pipeline.

Pairs with scripts/e2e_newsletter_fe_emulator.py.

Flow:
1) Read context JSON written by the FE emulator.
2) Configure Lambda environment variables to point at LocalStack.
3) Load and invoke newsletter_scheduler.lambda_handler directly.
4) Poll Newsletters table until snapshot appears for target user.
5) Load and invoke newsletter_dispatcher.lambda_handler directly.
6) Poll Notifications table until NEWSLETTER notification appears.
7) Print a structured result summary.

No freezegun. Lambdas execute at real wall-clock time. The FE emulator
writes data timestamped at "now", so the scheduler's 24h window always
covers it when both scripts run in the same session.

Usage:
  python3 scripts/e2e_newsletter_backend_orchestrator.py \\
      --context /tmp/newsletter_e2e_context.json
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import sys
import time
from pathlib import Path
from types import ModuleType
from typing import Any

import boto3
from boto3.dynamodb.conditions import Key

LOCALSTACK_URL = "http://localhost:4566"
REGION = "eu-west-3"


def _ddb_resource() -> Any:
    return boto3.resource(
        "dynamodb",
        endpoint_url=LOCALSTACK_URL,
        region_name=REGION,
        aws_access_key_id="test",
        aws_secret_access_key="test",
    )


def _sqs_client() -> Any:
    return boto3.client(
        "sqs",
        endpoint_url=LOCALSTACK_URL,
        region_name=REGION,
        aws_access_key_id="test",
        aws_secret_access_key="test",
    )


def _queue_url(name: str) -> str:
    return _sqs_client().get_queue_url(QueueName=name)["QueueUrl"]


def _load_handler(path: Path, module_name: str) -> ModuleType:
    if module_name in sys.modules:
        del sys.modules[module_name]
    spec = importlib.util.spec_from_file_location(module_name, str(path))
    if not spec or not spec.loader:
        raise RuntimeError(f"Unable to load handler from {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module


def _configure_lambda_env(newsletter_queue_url: str) -> None:
    os.environ["DYNAMODB_ENDPOINT"] = LOCALSTACK_URL
    os.environ["SQS_ENDPOINT"] = LOCALSTACK_URL
    os.environ["AWS_REGION"] = REGION
    os.environ["AWS_ACCESS_KEY_ID"] = "test"
    os.environ["AWS_SECRET_ACCESS_KEY"] = "test"
    os.environ["USERS_TABLE"] = "Users"
    os.environ["SOCIAL_GRAPH_TABLE"] = "SocialGraph"
    os.environ["DAILY_POSTS_TABLE"] = "DailyPosts"
    os.environ["EVENTS_TABLE"] = "Events"
    os.environ["NEWSLETTERS_TABLE"] = "Newsletters"
    os.environ["CONNECTIONS_TABLE"] = "Connections"
    os.environ["NOTIFICATIONS_TABLE"] = "Notifications"
    os.environ["NEWSLETTER_QUEUE_URL"] = newsletter_queue_url
    os.environ["WS_EXECUTE_API_ENDPOINT"] = os.environ.get(
        "WS_EXECUTE_API_ENDPOINT",
        "http://localhost:4566/_aws/execute-api/fake/ws",
    )


def _poll_newsletter_snapshot(user_id: str, timeout_seconds: int = 30) -> dict[str, Any] | None:
    table = _ddb_resource().Table("Newsletters")
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        response = table.query(KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"))
        items = sorted(response.get("Items", []), key=lambda x: x.get("SK", ""), reverse=True)
        if items:
            return items[0]
        time.sleep(1)
    return None


def _poll_newsletter_notification(
    user_id: str, newsletter_id: str, timeout_seconds: int = 30
) -> dict[str, Any] | None:
    table = _ddb_resource().Table("Notifications")
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        response = table.query(KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"))
        for item in response.get("Items", []):
            if item.get("type") == "NEWSLETTER" and item.get("reference_id") == newsletter_id:
                return item
        time.sleep(1)
    return None


def main() -> int:
    parser = argparse.ArgumentParser(description="Newsletter pipeline E2E orchestrator")
    parser.add_argument("--context", required=True, help="Context JSON written by e2e_newsletter_fe_emulator.py")
    args = parser.parse_args()

    context_path = Path(args.context)
    if not context_path.exists():
        raise RuntimeError(f"Context file not found: {context_path}")

    context = json.loads(context_path.read_text())
    target_user_id = str(context["target_user_id"])

    print(f"Target user: {target_user_id}")
    print(f"Post id:     {context.get('created_post_id')}")
    print(f"Event id:    {context.get('created_event_id')}")

    newsletter_queue_url = _queue_url("newsletter-queue")
    _configure_lambda_env(newsletter_queue_url)

    repo_root = Path(__file__).resolve().parents[1]
    scheduler_path = repo_root / "terraform/modules/notification_lambdas/lambda/newsletter_scheduler/handler.py"
    dispatcher_path = repo_root / "terraform/modules/notification_lambdas/lambda/newsletter_dispatcher/handler.py"

    print("\n[1/4] Loading scheduler handler …")
    scheduler = _load_handler(scheduler_path, "newsletter_scheduler_handler_e2e")

    print("[2/4] Invoking scheduler …")
    scheduler.lambda_handler({}, {})

    print("[3/4] Polling Newsletters table for snapshot …")
    snapshot = _poll_newsletter_snapshot(target_user_id)
    if not snapshot:
        raise RuntimeError(
            f"No newsletter snapshot found for user {target_user_id} after scheduler invocation. "
            "Check that the FE emulator ran successfully and that the FRIENDS relationship and daily post/event exist."
        )

    newsletter_id = snapshot.get("newsletter_id")
    if not newsletter_id:
        raise RuntimeError("Snapshot written but newsletter_id field is missing — scheduler bug.")

    items = snapshot.get("items") or snapshot.get("friends_data") or []
    print(f"    Snapshot: {newsletter_id}")
    print(f"    Friends featured: {len(items)}")
    for entry in items:
        print(f"      • {entry.get('friend_name', entry.get('friend_id', '?'))} "
              f"(post={'yes' if entry.get('daily_post') else 'no'}, "
              f"events={len(entry.get('events', []))})")

    print("\n[4/4] Loading dispatcher handler and dispatching notification …")
    dispatcher = _load_handler(dispatcher_path, "newsletter_dispatcher_handler_e2e")
    dispatcher.lambda_handler({}, {})

    print("    Polling Notifications table …")
    notification = _poll_newsletter_notification(target_user_id, newsletter_id)
    if not notification:
        raise RuntimeError(
            f"No NEWSLETTER notification found for user {target_user_id} with reference_id={newsletter_id}."
        )

    result = {
        "status": "PASS",
        "target_user_id": target_user_id,
        "newsletter_id": newsletter_id,
        "snapshot_pk": snapshot.get("PK"),
        "snapshot_sk": snapshot.get("SK"),
        "friends_featured": len(items),
        "notification_sk": notification.get("SK"),
        "notification_reference_id": notification.get("reference_id"),
    }

    print("\n=== RESULT ===")
    print(json.dumps(result, indent=2, default=str))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"\nERROR: {exc}", file=sys.stderr)
        raise
