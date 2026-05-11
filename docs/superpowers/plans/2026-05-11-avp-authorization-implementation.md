# AVP Authorization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Cedar- and AVP-backed business authorization across the backend, with direct full deployment in dev: define schema and policies, provision AVP in Terraform, add shared authorization helpers, instrument `user`, `event`, `social`, and `dailypost`, and switch `feed` to JWT-derived self-scope.

**Architecture:** Keep authentication outside AVP. Each service decodes Cognito JWT `sub`, loads domain facts from DynamoDB, and calls `verifiedpermissions.is_authorized(...)` with explicit principal/resource/entities. `feed` does not call AVP; it only derives caller identity from the token and stops trusting caller-supplied `user_id`.

**Tech Stack:** Python/FastAPI, boto3 Verified Permissions client, Cedar schema and static policies, Terraform AWS provider against LocalStack, pytest/moto-backed microservice tests.

---

### File Map

**Create:**
- `microservices/_shared/authn.py` — shared bearer-token parsing and `sub` extraction
- `microservices/_shared/authorization.py` — shared AVP client and `authorize(...)` helper
- `microservices/_shared/authorization_entities.py` — Cedar entity/value builders for `User`, `Event`, `DailyPost`, and containers
- `terraform/modules/verifiedpermissions/main.tf` — AVP policy store, schema, and policies
- `terraform/modules/verifiedpermissions/variables.tf` — module inputs
- `terraform/modules/verifiedpermissions/outputs.tf` — policy store outputs
- `terraform/modules/verifiedpermissions/schema/cedar-schema.json` — Cedar schema
- `terraform/modules/verifiedpermissions/policies/user_read.cedar`
- `terraform/modules/verifiedpermissions/policies/user_mutation.cedar`
- `terraform/modules/verifiedpermissions/policies/event_read.cedar`
- `terraform/modules/verifiedpermissions/policies/event_mutation.cedar`
- `terraform/modules/verifiedpermissions/policies/dailypost_read.cedar`
- `terraform/modules/verifiedpermissions/policies/dailypost_mutation.cedar`
- `terraform/modules/verifiedpermissions/policies/social.cedar`
- `microservices/test/test_authorization_helpers.py` — unit tests for shared authn/authz helpers

**Modify:**
- `terraform/environments/dev/main.tf` — add Verified Permissions endpoint, module wiring, and env vars
- `microservices/event/main.py` — replace local JWT helper with shared authn, add AVP enforcement
- `microservices/user/main.py` — add JWT-derived caller enforcement and AVP checks
- `microservices/social/main.py` — add JWT-derived caller enforcement and AVP checks
- `microservices/dailypost/main.py` — add JWT-derived caller enforcement and AVP checks
- `microservices/feed/main.py` — derive caller from JWT and stop trusting request `user_id`
- `microservices/test/conftest.py` — seed AVP env vars and helper auth headers
- `microservices/test/test_event_service.py` — update tests for JWT-derived caller and AVP decision boundaries
- `microservices/test/test_user_service.py`
- `microservices/test/test_social_service.py`
- `microservices/test/test_feed_service.py`
- `microservices/test/test_newsletter_service.py` — no AVP, but may share auth helpers if imported
- `README.md` — update backend auth/authorization notes and local apply expectations

### Task 1: Define The Cedar Schema

**Files:**
- Create: `terraform/modules/verifiedpermissions/schema/cedar-schema.json`
- Test: `microservices/test/test_authorization_helpers.py`

- [ ] **Step 1: Write the failing schema-shape test**

```python
import json
from pathlib import Path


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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pytest microservices/test/test_authorization_helpers.py::test_cedar_schema_defines_expected_entities_and_actions -v`

Expected: FAIL with `FileNotFoundError` for `cedar-schema.json`.

- [ ] **Step 3: Create the schema file**

```json
{
  "Bubble": {
    "entityTypes": {
      "User": {
        "shape": {
          "type": "Record",
          "attributes": {
            "account_type": { "type": "String", "required": true },
            "visibility": { "type": "String", "required": true },
            "status": { "type": "String", "required": false },
            "friends": {
              "type": "Set",
              "element": { "type": "Entity", "name": "User" },
              "required": true
            },
            "close_friends": {
              "type": "Set",
              "element": { "type": "Entity", "name": "User" },
              "required": true
            }
          }
        }
      },
      "Event": {
        "shape": {
          "type": "Record",
          "attributes": {
            "created_by": { "type": "Entity", "name": "User", "required": true },
            "visibility": { "type": "String", "required": true },
            "event_type": { "type": "String", "required": false },
            "participant_limit": { "type": "Long", "required": false },
            "participants": {
              "type": "Set",
              "element": { "type": "Entity", "name": "User" },
              "required": true
            }
          }
        }
      },
      "DailyPost": {
        "shape": {
          "type": "Record",
          "attributes": {
            "created_by": { "type": "Entity", "name": "User", "required": true },
            "expires_at": { "type": "Long", "required": false },
            "owner_visibility": { "type": "String", "required": false }
          }
        }
      },
      "EventsContainer": { "shape": { "type": "Record", "attributes": {} } },
      "DailyPostsContainer": { "shape": { "type": "Record", "attributes": {} } },
      "AdsContainer": { "shape": { "type": "Record", "attributes": {} } },
      "CategoriesContainer": { "shape": { "type": "Record", "attributes": {} } },
      "LogContainer": { "shape": { "type": "Record", "attributes": {} } }
    },
    "actions": {
      "UserRead": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["User"] } },
      "UserUpdate": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["User"] } },
      "UserDelete": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["User"] } },
      "UserUpdateLocation": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["User"] } },
      "UserUploadProfileMedia": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["User"] } },
      "EventCreate": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["EventsContainer"] } },
      "EventRead": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["Event"] } },
      "EventUpdate": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["Event"] } },
      "EventDelete": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["Event"] } },
      "EventRSVP": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["Event"] } },
      "EventUploadMedia": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["Event"] } },
      "DailyPostCreate": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["DailyPostsContainer"] } },
      "DailyPostReadOwn": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["DailyPost"] } },
      "DailyPostReadUserPost": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["DailyPost"] } },
      "DailyPostUploadMedia": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["DailyPost"] } },
      "SocialSendRequest": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["User"] } },
      "SocialAcceptRequest": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["User"] } },
      "SocialRejectRequest": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["User"] } },
      "SocialDeleteFriend": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["User"] } },
      "SocialReadFriends": { "appliesTo": { "principalTypes": ["User"], "resourceTypes": ["User"] } }
    }
  }
}
```

- [ ] **Step 4: Run the schema-shape test again**

Run: `pytest microservices/test/test_authorization_helpers.py::test_cedar_schema_defines_expected_entities_and_actions -v`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add terraform/modules/verifiedpermissions/schema/cedar-schema.json microservices/test/test_authorization_helpers.py
git commit -m "feat: add cedar schema for avp authorization"
```

### Task 2: Add The Cedar Policies

**Files:**
- Create: `terraform/modules/verifiedpermissions/policies/user_read.cedar`
- Create: `terraform/modules/verifiedpermissions/policies/user_mutation.cedar`
- Create: `terraform/modules/verifiedpermissions/policies/event_read.cedar`
- Create: `terraform/modules/verifiedpermissions/policies/event_mutation.cedar`
- Create: `terraform/modules/verifiedpermissions/policies/dailypost_read.cedar`
- Create: `terraform/modules/verifiedpermissions/policies/dailypost_mutation.cedar`
- Create: `terraform/modules/verifiedpermissions/policies/social.cedar`
- Test: `microservices/test/test_authorization_helpers.py`

- [ ] **Step 1: Write the failing policy-presence test**

```python
from pathlib import Path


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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pytest microservices/test/test_authorization_helpers.py::test_policy_files_cover_expected_rule_families -v`

Expected: FAIL because the `policies/` directory is empty or missing.

- [ ] **Step 3: Add the first policy files**

```cedar
// terraform/modules/verifiedpermissions/policies/user_read.cedar
permit (
  principal,
  action == Bubble::Action::"UserRead",
  resource
)
when { principal == resource };

permit (
  principal,
  action == Bubble::Action::"UserRead",
  resource
)
when { resource.visibility == "PUBLIC" };

permit (
  principal,
  action == Bubble::Action::"UserRead",
  resource
)
when { resource in principal.friends };
```

```cedar
// terraform/modules/verifiedpermissions/policies/event_read.cedar
permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when { resource.created_by == principal };

permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when {
  resource.visibility == "FRIEND_CIRCLE" &&
  resource.created_by in principal.friends
};

permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when {
  resource.visibility == "CLOSE_CIRCLE" &&
  resource.created_by in principal.close_friends
};

permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when { resource.visibility == "GLOBAL_BUBBLE" };
```

```cedar
// terraform/modules/verifiedpermissions/policies/dailypost_read.cedar
permit (
  principal,
  action == Bubble::Action::"DailyPostReadOwn",
  resource
)
when { resource.created_by == principal };

permit (
  principal,
  action == Bubble::Action::"DailyPostReadUserPost",
  resource
)
when { resource.created_by == principal };

permit (
  principal,
  action == Bubble::Action::"DailyPostReadUserPost",
  resource
)
when { resource.owner_visibility == "PUBLIC" };

permit (
  principal,
  action == Bubble::Action::"DailyPostReadUserPost",
  resource
)
when { resource.created_by in principal.friends };
```

```cedar
// terraform/modules/verifiedpermissions/policies/social.cedar
permit (
  principal,
  action == Bubble::Action::"SocialSendRequest",
  resource
)
when { principal != resource };

permit (
  principal,
  action in [Bubble::Action::"SocialAcceptRequest", Bubble::Action::"SocialRejectRequest"],
  resource
)
when { context.is_incoming_request };

permit (
  principal,
  action == Bubble::Action::"SocialDeleteFriend",
  resource
)
when { resource in principal.friends };

permit (
  principal,
  action == Bubble::Action::"SocialReadFriends",
  resource
)
when { principal == resource };
```

- [ ] **Step 4: Add the mutation policies**

```cedar
// terraform/modules/verifiedpermissions/policies/user_mutation.cedar
permit (
  principal,
  action in [
    Bubble::Action::"UserUpdate",
    Bubble::Action::"UserDelete",
    Bubble::Action::"UserUpdateLocation",
    Bubble::Action::"UserUploadProfileMedia"
  ],
  resource
)
when { principal == resource };
```

```cedar
// terraform/modules/verifiedpermissions/policies/event_mutation.cedar
permit (
  principal,
  action == Bubble::Action::"EventCreate",
  resource == Bubble::EventsContainer::"events"
);

forbid (
  principal,
  action == Bubble::Action::"EventCreate",
  resource == Bubble::EventsContainer::"events"
)
when {
  context.visibility == "GLOBAL_BUBBLE" &&
  !(principal.account_type in ["BUSINESS", "INFLUENCER"])
};

permit (
  principal,
  action in [
    Bubble::Action::"EventUpdate",
    Bubble::Action::"EventDelete",
    Bubble::Action::"EventUploadMedia"
  ],
  resource
)
when { resource.created_by == principal };

permit (
  principal,
  action == Bubble::Action::"EventRSVP",
  resource
)
when {
  resource.created_by != principal &&
  (
    (resource.visibility == "FRIEND_CIRCLE" && resource.created_by in principal.friends) ||
    (resource.visibility == "CLOSE_CIRCLE" && resource.created_by in principal.close_friends) ||
    resource.visibility == "GLOBAL_BUBBLE"
  )
};
```

```cedar
// terraform/modules/verifiedpermissions/policies/dailypost_mutation.cedar
permit (
  principal,
  action == Bubble::Action::"DailyPostCreate",
  resource == Bubble::DailyPostsContainer::"daily-posts"
);

permit (
  principal,
  action == Bubble::Action::"DailyPostUploadMedia",
  resource
)
when { resource.created_by == principal };
```

- [ ] **Step 5: Run the policy-presence test**

Run: `pytest microservices/test/test_authorization_helpers.py::test_policy_files_cover_expected_rule_families -v`

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add terraform/modules/verifiedpermissions/policies
git commit -m "feat: add cedar policy set for avp authorization"
```

### Task 3: Provision Verified Permissions In Terraform

**Files:**
- Create: `terraform/modules/verifiedpermissions/main.tf`
- Create: `terraform/modules/verifiedpermissions/variables.tf`
- Create: `terraform/modules/verifiedpermissions/outputs.tf`
- Modify: `terraform/environments/dev/main.tf`
- Test: `terraform/environments/dev/main.tf`

- [ ] **Step 1: Write the failing Terraform reference check**

```python
from pathlib import Path


def test_dev_terraform_wires_verifiedpermissions_module():
    text = Path("terraform/environments/dev/main.tf").read_text()

    assert 'verifiedpermissions = "http://localhost:4566"' in text
    assert 'module "verifiedpermissions"' in text
    assert "AVP_POLICY_STORE_ID" in text
    assert "AVP_ENDPOINT_URL" in text
```

- [ ] **Step 2: Run the check to verify it fails**

Run: `pytest microservices/test/test_authorization_helpers.py::test_dev_terraform_wires_verifiedpermissions_module -v`

Expected: FAIL because dev Terraform does not yet declare the endpoint/module/env vars.

- [ ] **Step 3: Create the Terraform module**

```hcl
# terraform/modules/verifiedpermissions/variables.tf
variable "policy_store_description" {
  type = string
}
```

```hcl
# terraform/modules/verifiedpermissions/main.tf
locals {
  policy_files = {
    user_read          = file("${path.module}/policies/user_read.cedar")
    user_mutation      = file("${path.module}/policies/user_mutation.cedar")
    event_read         = file("${path.module}/policies/event_read.cedar")
    event_mutation     = file("${path.module}/policies/event_mutation.cedar")
    dailypost_read     = file("${path.module}/policies/dailypost_read.cedar")
    dailypost_mutation = file("${path.module}/policies/dailypost_mutation.cedar")
    social             = file("${path.module}/policies/social.cedar")
  }
}

resource "aws_verifiedpermissions_policy_store" "this" {
  validation_settings {
    mode = "STRICT"
  }

  description = var.policy_store_description
}

resource "aws_verifiedpermissions_schema" "this" {
  policy_store_id = aws_verifiedpermissions_policy_store.this.policy_store_id

  definition {
    value = file("${path.module}/schema/cedar-schema.json")
  }
}

resource "aws_verifiedpermissions_policy" "static" {
  for_each = local.policy_files

  policy_store_id = aws_verifiedpermissions_policy_store.this.policy_store_id

  definition {
    static {
      statement = each.value
    }
  }

  depends_on = [aws_verifiedpermissions_schema.this]
}
```

```hcl
# terraform/modules/verifiedpermissions/outputs.tf
output "policy_store_id" {
  value = aws_verifiedpermissions_policy_store.this.policy_store_id
}
```

- [ ] **Step 4: Wire the module into dev Terraform**

```hcl
# terraform/environments/dev/main.tf
provider "aws" {
  region                      = "eu-west-3"
  access_key                  = "NO_CREDENTIALS_REQUIRED"
  secret_key                  = "NO_CREDENTIALS_REQUIRED"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  s3_use_path_style           = true

  endpoints {
    dynamodb           = "http://localhost:4566"
    verifiedpermissions = "http://localhost:4566"
  }
}

module "verifiedpermissions" {
  source = "../../modules/verifiedpermissions"

  policy_store_description = "Bubble AVP policy store"
}
```

```hcl
environment = {
  AVP_ENABLED         = "true"
  AVP_POLICY_STORE_ID = module.verifiedpermissions.policy_store_id
  AVP_ENDPOINT_URL    = "http://host.docker.internal:4566"
}
```

- [ ] **Step 5: Run the Terraform reference check**

Run: `pytest microservices/test/test_authorization_helpers.py::test_dev_terraform_wires_verifiedpermissions_module -v`

Expected: PASS

- [ ] **Step 6: Validate Terraform**

Run: `terraform -chdir=terraform/environments/dev fmt`

Run: `terraform -chdir=terraform/environments/dev validate`

Expected: formatting succeeds, `Success! The configuration is valid.`

- [ ] **Step 7: Commit**

```bash
git add terraform/modules/verifiedpermissions terraform/environments/dev/main.tf
git commit -m "feat: provision avp policy store in terraform"
```

### Task 4: Add Shared JWT And AVP Helpers

**Files:**
- Create: `microservices/_shared/authn.py`
- Create: `microservices/_shared/authorization.py`
- Create: `microservices/_shared/authorization_entities.py`
- Modify: `microservices/test/conftest.py`
- Test: `microservices/test/test_authorization_helpers.py`

- [ ] **Step 1: Write the failing helper tests**

```python
from _shared.authn import sub_from_bearer
from _shared.authorization_entities import user_entity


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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pytest microservices/test/test_authorization_helpers.py -v`

Expected: FAIL with `ModuleNotFoundError` for `_shared.authn`.

- [ ] **Step 3: Implement the authn helper**

```python
# microservices/_shared/authn.py
import base64
import json

from fastapi import Header, HTTPException


def sub_from_bearer(authorization: str) -> str | None:
    try:
        if not authorization.startswith("Bearer "):
            return None
        payload_b64 = authorization[7:].split(".")[1]
        padding = (4 - len(payload_b64) % 4) % 4
        payload = json.loads(base64.urlsafe_b64decode(payload_b64 + "=" * padding))
        return payload.get("sub")
    except Exception:
        return None


def get_caller_id(authorization: str = Header(..., alias="Authorization")) -> str:
    sub = sub_from_bearer(authorization)
    if not sub:
        raise HTTPException(status_code=401, detail="Invalid or missing authorization token")
    return sub
```

- [ ] **Step 4: Implement the authorization helpers**

```python
# microservices/_shared/authorization.py
import os
import boto3

from fastapi import HTTPException


def _client():
    kwargs = {"service_name": "verifiedpermissions", "region_name": os.getenv("AWS_REGION", "eu-west-3")}
    endpoint_url = os.getenv("AVP_ENDPOINT_URL")
    if endpoint_url:
      kwargs["endpoint_url"] = endpoint_url
    return boto3.client(**kwargs)


def authorize(*, principal, action, resource, entities=None, context=None) -> None:
    if os.getenv("AVP_ENABLED", "false").lower() != "true":
        return

    response = _client().is_authorized(
        policyStoreId=os.environ["AVP_POLICY_STORE_ID"],
        principal=principal,
        action={"actionType": "Bubble::Action", "actionId": action},
        resource=resource,
        **({"entities": {"entityList": entities}} if entities else {}),
        **({"context": {"contextMap": context}} if context else {}),
    )

    if response["decision"] != "ALLOW":
        raise HTTPException(status_code=403, detail="Forbidden")
```

```python
# microservices/_shared/authorization_entities.py
def _entity_ref(entity_type: str, entity_id: str) -> dict:
    return {"entityType": f"Bubble::{entity_type}", "entityId": entity_id}


def _string(value: str) -> dict:
    return {"string": value}


def _long(value: int) -> dict:
    return {"long": int(value)}


def _entity_set(entity_type: str, values: list[str]) -> dict:
    return {
        "set": [
            {"entityIdentifier": _entity_ref(entity_type, value)}
            for value in values
        ]
    }


def user_entity(user: dict) -> dict:
    user_id = user["user_id"]
    return {
        "identifier": _entity_ref("User", user_id),
        "attributes": {
            "account_type": _string(user.get("account_type", "NORMAL")),
            "visibility": _string(user.get("visibility", "PRIVATE")),
            "status": _string(user.get("status", "ENABLED")),
            "friends": _entity_set("User", user.get("friends", [])),
            "close_friends": _entity_set("User", user.get("close_friends", [])),
        },
    }
```

- [ ] **Step 5: Seed shared env defaults for tests**

```python
# microservices/test/conftest.py
os.environ.update(
    {
        "AVP_ENABLED": "false",
        "AVP_POLICY_STORE_ID": "test-policy-store",
        "AVP_ENDPOINT_URL": "http://localhost:4566",
    }
)
```

- [ ] **Step 6: Run the helper tests**

Run: `pytest microservices/test/test_authorization_helpers.py -v`

Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add microservices/_shared/authn.py microservices/_shared/authorization.py microservices/_shared/authorization_entities.py microservices/test/conftest.py microservices/test/test_authorization_helpers.py
git commit -m "feat: add shared avp authorization helpers"
```

### Task 5: Instrument `user`, `event`, `social`, And `dailypost`

**Files:**
- Modify: `microservices/user/main.py`
- Modify: `microservices/event/main.py`
- Modify: `microservices/social/main.py`
- Modify: `microservices/dailypost/main.py`
- Modify: `microservices/test/test_user_service.py`
- Modify: `microservices/test/test_event_service.py`
- Modify: `microservices/test/test_social_service.py`
- Test: `microservices/test/test_user_service.py`
- Test: `microservices/test/test_event_service.py`
- Test: `microservices/test/test_social_service.py`

- [ ] **Step 1: Write failing service auth tests**

```python
def test_profile_read_rejects_missing_bearer(user_client):
    response = user_client.get("/user/profile", params={"user_id": "u1"})
    assert response.status_code == 401


def test_event_ping_rejects_body_user_id_mismatch(event_client, valid_ping_payload, auth_header_for):
    payload = {**valid_ping_payload, "user_id": "different-user"}
    response = event_client.post("/event/ping", json=payload, headers=auth_header_for("caller-1"))
    assert response.status_code == 403
```

- [ ] **Step 2: Run the targeted tests to verify they fail**

Run: `pytest microservices/test/test_user_service.py::test_profile_read_rejects_missing_bearer microservices/test/test_event_service.py::test_event_ping_rejects_body_user_id_mismatch -v`

Expected: FAIL because these routes currently do not enforce shared JWT ownership.

- [ ] **Step 3: Replace local event auth and add AVP checks**

```python
from _shared.authn import get_caller_id
from _shared.authorization import authorize
from _shared.authorization_entities import user_entity, event_entity


def create_ping(req: PingCreateRequest, background_tasks: BackgroundTasks, caller_id: str = Depends(get_caller_id)):
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    profile = _load_user_profile(caller_id)
    authorize(
        principal={"entityType": "Bubble::User", "entityId": caller_id},
        action="EventCreate",
        resource={"entityType": "Bubble::EventsContainer", "entityId": "events"},
        entities=[user_entity(profile)],
        context={"visibility": {"string": req.visibility}},
    )
```

```python
def get_event_details(event_id: str, caller_id: str = Depends(get_caller_id)):
    event_item = _load_event(event_id)
    principal_user = _load_user_profile_with_friend_sets(caller_id)

    authorize(
        principal={"entityType": "Bubble::User", "entityId": caller_id},
        action="EventRead",
        resource={"entityType": "Bubble::Event", "entityId": event_id},
        entities=[user_entity(principal_user), event_entity(event_item)],
    )
```

- [ ] **Step 4: Instrument `user`, `social`, and `dailypost`**

```python
from _shared.authn import get_caller_id
from _shared.authorization import authorize
from _shared.authorization_entities import user_entity, daily_post_entity


def public_profile(user_id: str, caller_id: str = Depends(get_caller_id)):
    principal_user = _load_user_profile_with_friend_sets(caller_id)
    target_user = _load_user_profile_with_friend_sets(user_id)

    authorize(
        principal={"entityType": "Bubble::User", "entityId": caller_id},
        action="UserRead",
        resource={"entityType": "Bubble::User", "entityId": user_id},
        entities=[user_entity(principal_user), user_entity(target_user)],
    )
```

```python
def create_post(req: CreatePostRequest, caller_id: str = Depends(get_caller_id)):
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
```

```python
def send_friend_request(req: FriendRequestBody, caller_id: str = Depends(get_caller_id)):
    if req.from_user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
```

- [ ] **Step 5: Add auth header test helpers and rewrite expectations**

```python
def auth_header_for(sub: str) -> dict[str, str]:
    return {"Authorization": f"Bearer header.{_jwt_payload(sub)}.sig"}
```

```python
def test_get_profile(user_client, auth_header_for):
    user_client.put("/user/profile", json=_register_payload(user_id="u1"), headers=auth_header_for("u1"))
    response = user_client.get("/user/profile", params={"user_id": "u1"}, headers=auth_header_for("u1"))
    assert response.status_code == 200
```

- [ ] **Step 6: Run the service tests**

Run: `pytest microservices/test/test_user_service.py microservices/test/test_event_service.py microservices/test/test_social_service.py -v`

Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add microservices/user/main.py microservices/event/main.py microservices/social/main.py microservices/dailypost/main.py microservices/test/test_user_service.py microservices/test/test_event_service.py microservices/test/test_social_service.py
git commit -m "feat: enforce avp authorization in protected services"
```

### Task 6: Switch `feed` To JWT Self-Scope And Finish Verification

**Files:**
- Modify: `microservices/feed/main.py`
- Modify: `microservices/test/test_feed_service.py`
- Modify: `README.md`
- Test: `microservices/test/test_feed_service.py`

- [ ] **Step 1: Write the failing `feed` self-scope test**

```python
def test_friend_circle_rejects_missing_bearer(feed_client):
    response = feed_client.get("/feed/friend-circle", params={"user_id": "u1"})
    assert response.status_code == 401


def test_friend_circle_rejects_user_id_mismatch(feed_client, auth_header_for):
    response = feed_client.get(
        "/feed/friend-circle",
        params={"user_id": "u2"},
        headers=auth_header_for("u1"),
    )
    assert response.status_code == 403
```

- [ ] **Step 2: Run the feed tests to verify they fail**

Run: `pytest microservices/test/test_feed_service.py::test_friend_circle_rejects_missing_bearer microservices/test/test_feed_service.py::test_friend_circle_rejects_user_id_mismatch -v`

Expected: FAIL because `feed` still trusts query `user_id`.

- [ ] **Step 3: Implement shared caller extraction in `feed`**

```python
from _shared.authn import get_caller_id


def _effective_user_id(requested_user_id: str | None, caller_id: str) -> str:
    if requested_user_id and requested_user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    return caller_id


@router.get("/friend-circle")
def get_friend_circle(
    user_id: str | None = None,
    caller_id: str = Depends(get_caller_id),
):
    effective_user_id = _effective_user_id(user_id, caller_id)
    friend_ids = _get_all_friends(effective_user_id)
```

- [ ] **Step 4: Update docs for direct deploy and AVP auth**

```md
## Authorization

Backend services now enforce business authorization with Amazon Verified Permissions.
Protected services derive caller identity from the Cognito JWT `sub` and deny mismatched caller-controlled `user_id` values.
The `feed` service remains self-scoped and does not call AVP directly.
```

- [ ] **Step 5: Run focused and full verification**

Run: `pytest microservices/test/test_authorization_helpers.py microservices/test/test_user_service.py microservices/test/test_event_service.py microservices/test/test_social_service.py microservices/test/test_feed_service.py -v`

Expected: PASS

Run: `terraform -chdir=terraform/environments/dev validate`

Expected: `Success! The configuration is valid.`

- [ ] **Step 6: Commit**

```bash
git add microservices/feed/main.py microservices/test/test_feed_service.py README.md
git commit -m "feat: enforce jwt self-scope in feed service"
```

### Task 7: Deploy Directly In Dev

**Files:**
- Modify: `terraform/environments/dev/main.tf`
- Verify: LocalStack environment

- [ ] **Step 1: Apply Terraform**

Run: `terraform -chdir=terraform/environments/dev apply --auto-approve`

Expected: policy store, schema, policies, and updated service task definitions are created successfully.

- [ ] **Step 2: Verify AVP resources exist in LocalStack**

Run: `awslocal verifiedpermissions list-policy-stores`

Expected: one policy store for the Bubble app.

Run: `awslocal verifiedpermissions list-policies --policy-store-id $(awslocal verifiedpermissions list-policy-stores --query 'policyStores[0].policyStoreId' --output text)`

Expected: static policies from all seven `.cedar` files.

- [ ] **Step 3: Run a smoke authorization check**

Run: `awslocal verifiedpermissions is-authorized --policy-store-id <policy-store-id> --principal entityType=Bubble::User,entityId=u1 --action actionType=Bubble::Action,actionId=UserRead --resource entityType=Bubble::User,entityId=u1`

Expected: `decision` is `ALLOW`.

- [ ] **Step 4: Commit deployment wiring**

```bash
git add terraform/environments/dev/main.tf README.md
git commit -m "chore: deploy avp authorization stack in dev"
```

### Self-Review

- Spec coverage:
  - Cedar schema: covered by Task 1
  - Cedar policies: covered by Task 2
  - Terraform + LocalStack infra: covered by Tasks 3 and 7
  - shared Python authn/authz helpers: covered by Task 4
  - `user`, `event`, `social`, `dailypost` instrumentation: covered by Task 5
  - `feed` self-scope only: covered by Task 6
  - direct development deployment: covered by Task 7
- Placeholder scan:
  - no `TODO`, `TBD`, or “similar to previous task” placeholders remain
- Type consistency:
  - Cedar namespace uses `Bubble`
  - AVP actions use string ids like `EventRead` under action type `Bubble::Action`
  - shared helper names are consistent: `get_caller_id`, `authorize`, `user_entity`

Plan complete and saved to `docs/superpowers/plans/2026-05-11-avp-authorization-implementation.md`. Two execution options:

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints

Which approach?
