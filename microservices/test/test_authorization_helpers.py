import json
from pathlib import Path

from _shared.authn import sub_from_bearer
from _shared.authorization_entities import user_entity


def test_cedar_schema_defines_expected_entities_and_actions():
    schema_path = Path("terraform/modules/verifiedpermissions/schema/cedar-schema.json")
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
    policy_dir = Path("terraform/modules/verifiedpermissions/policies")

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


def test_sub_from_bearer_extracts_sub_from_unsigned_jwt():
    token = "header.eyJzdWIiOiAidTEifQ.sig"
    assert sub_from_bearer(f"Bearer {token}") == "u1"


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
    text = Path("terraform/environments/dev/main.tf").read_text()

    assert 'verifiedpermissions      = "http://localhost:4566"' in text
    assert 'module "verifiedpermissions"' in text
    assert "AVP_POLICY_STORE_ID" in text
    assert "AVP_ENDPOINT_URL" in text
