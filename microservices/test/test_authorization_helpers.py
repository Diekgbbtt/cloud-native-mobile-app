import json
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi import HTTPException

from _shared.authn import get_caller_id
from _shared.authorization_entities import user_entity

_REPO_ROOT = Path(__file__).parent.parent.parent


def test_cedar_schema_defines_expected_entities_and_actions():
    schema_path = _REPO_ROOT / "terraform/modules/verifiedpermissions/schema/cedar-schema.json"
    schema = json.loads(schema_path.read_text())

    namespace = schema["Bubble"]

    assert "User" in namespace["entityTypes"]
    assert "Event" in namespace["entityTypes"]
    assert "DailyPost" in namespace["entityTypes"]
    assert "EventsContainer" in namespace["entityTypes"]
    assert "DailyPostsContainer" in namespace["entityTypes"]

    user_attrs = namespace["entityTypes"]["User"]["shape"]["attributes"]
    assert user_attrs["friends"]["type"] == "Set"
    assert user_attrs["close_friends"]["type"] == "Set"

    actions = namespace["actions"]
    for action in (
        "UserRead",
        "UserUpdate",
        "EventCreate",
        "EventRead",
        "EventRSVP",
        "DailyPostReadUserPost",
        "SocialSendRequest",
    ):
        assert action in actions


def test_policy_files_cover_expected_rule_families():
    policy_dir = _REPO_ROOT / "terraform/modules/verifiedpermissions/policies"

    expected = {
        "user_read.cedar",
        "user_mutation.cedar",
        "event_read.cedar",
        "event_mutation.cedar",
        "dailypost_read.cedar",
        "dailypost_mutation.cedar",
        "social.cedar",
    }

    assert expected.issubset({path.name for path in policy_dir.glob("*.cedar")})


def test_get_caller_id_rejects_missing_bearer_prefix():
    with pytest.raises(HTTPException) as exc_info:
        get_caller_id("not-a-bearer-token")
    assert exc_info.value.status_code == 401


def test_get_caller_id_rejects_token_without_sub():
    import base64
    payload = base64.urlsafe_b64encode(b'{"not_sub": "u1"}').decode().rstrip("=")
    no_sub_token = f"Bearer header.{payload}.fakesig"
    with pytest.raises(HTTPException) as exc_info:
        get_caller_id(no_sub_token)
    assert exc_info.value.status_code == 401


def test_user_entity_emits_friend_sets_as_entity_identifiers():
    entity = user_entity(
        {
            "user_id": "u1",
            "account_type": "NORMAL",
            "visibility": "PUBLIC",
            "status": "ENABLED",
            "friends": ["u2"],
            "close_friends": ["u3"],
        }
    )

    attrs = entity["attributes"]
    assert attrs["friends"]["set"][0]["entityIdentifier"]["entityId"] == "u2"
    assert attrs["close_friends"]["set"][0]["entityIdentifier"]["entityId"] == "u3"


def test_dev_terraform_wires_verifiedpermissions_module():
    text = (_REPO_ROOT / "terraform/environments/dev/main.tf").read_text()

    assert 'verifiedpermissions' in text and '"http://localhost:4566"' in text
    assert 'module "verifiedpermissions"' in text
    assert "AVP_POLICY_STORE_ID" in text
    assert "AVP_ENDPOINT_URL" in text
