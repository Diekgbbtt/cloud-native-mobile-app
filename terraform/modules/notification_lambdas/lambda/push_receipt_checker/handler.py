import json, os, urllib.request, boto3
from boto3.dynamodb.conditions import Attr

_ddb_kw = dict(
    endpoint_url=os.environ.get("DYNAMODB_ENDPOINT") or None,
    region_name=os.environ.get("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.environ.get("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)
_sqs_kw = dict(
    endpoint_url=os.environ.get("SQS_ENDPOINT") or None,
    region_name=os.environ.get("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.environ.get("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)
_dynamodb = boto3.resource("dynamodb", **_ddb_kw)
_sqs = boto3.client("sqs", **_sqs_kw)
_notifications = _dynamodb.Table(os.environ.get("NOTIFICATIONS_TABLE", "Notifications"))
_EVENTS_QUEUE_URL = os.environ.get("EVENTS_QUEUE_URL", "")

def lambda_handler(event, context):
    resp = _notifications.scan(
        FilterExpression=Attr("receipt_id").exists() & Attr("delivery_verified").ne(True),
    )
    pending = resp.get("Items", [])
    if not pending:
        return {"statusCode": 200}

    receipt_ids = [item["receipt_id"] for item in pending if "receipt_id" in item]
    if not receipt_ids:
        return {"statusCode": 200}

    payload = json.dumps({"ids": receipt_ids}).encode()
    req = urllib.request.Request(
        "https://exp.host/--/api/v2/push/getReceipts",
        data=payload,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as r:  # nosec B310
            receipts_data = json.loads(r.read()).get("data", {})
    except Exception:
        return {"statusCode": 500}

    receipt_to_item = {item["receipt_id"]: item for item in pending if "receipt_id" in item}

    for receipt_id, receipt in receipts_data.items():
        item = receipt_to_item.get(receipt_id)
        if not item:
            continue
        if receipt.get("status") == "ok":
            _notifications.update_item(
                Key={"PK": item["PK"], "SK": item["SK"]},
                UpdateExpression="SET delivery_verified = :t",
                ExpressionAttributeValues={":t": True},
            )
        else:
            user_id = item["PK"].removeprefix("USER#")
            _sqs.send_message(
                QueueUrl=_EVENTS_QUEUE_URL,
                MessageBody=json.dumps({
                    "event_id": item.get("reference_id", ""),
                    "target_friend_id": user_id,
                }),
            )
    return {"statusCode": 200}
