import os

import boto3
from fastapi import HTTPException


def _client():
    kwargs = {
        "service_name": "verifiedpermissions",
        "region_name": os.getenv("AWS_REGION", "eu-west-3"),
    }
    endpoint_url = os.getenv("AVP_ENDPOINT_URL")
    if endpoint_url:
        kwargs["endpoint_url"] = endpoint_url
    return boto3.client(**kwargs)


def authorize(*, principal: dict, action: str, resource: dict, entities: list[dict] | None = None, context: dict | None = None) -> None:
    if os.getenv("AVP_ENABLED", "false").lower() != "true":
        return

    request = {
        "policyStoreId": os.environ["AVP_POLICY_STORE_ID"],
        "principal": principal,
        "action": {
            "actionType": "Bubble::Action",
            "actionId": action,
        },
        "resource": resource,
    }
    if entities:
        request["entities"] = {"entityList": entities}
    if context:
        request["context"] = {"contextMap": context}

    response = _client().is_authorized(**request)
    if response["decision"] != "ALLOW":
        raise HTTPException(status_code=403, detail="Forbidden")
