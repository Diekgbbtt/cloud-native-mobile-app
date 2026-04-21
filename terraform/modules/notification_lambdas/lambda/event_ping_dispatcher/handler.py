import json, os, time, urllib.request, boto3
from boto3.dynamodb.conditions import Key, Attr
from botocore.exceptions import ClientError

_ddb_kw = dict(
    endpoint_url=os.environ.get("DYNAMODB_ENDPOINT") or None,
    region_name=os.environ.get("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.environ.get("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)
_creds_kw = {k: v for k, v in _ddb_kw.items() if k != "endpoint_url"}
_dynamodb = boto3.resource("dynamodb", **_ddb_kw)
_social_graph = _dynamodb.Table(os.environ.get("SOCIAL_GRAPH_TABLE", "SocialGraph"))
_connections = _dynamodb.Table(os.environ.get("CONNECTIONS_TABLE", "Connections"))
_users = _dynamodb.Table(os.environ.get("USERS_TABLE", "Users"))
_notifications = _dynamodb.Table(os.environ.get("NOTIFICATIONS_TABLE", "Notifications"))
_WS_EXECUTE_API_ENDPOINT = os.environ.get("WS_EXECUTE_API_ENDPOINT") or None


def _get_friends(creator_user_id):
    resp = _social_graph.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{creator_user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS"),
    )
    return [item["SK"].removeprefix("FRIEND#") for item in resp.get("Items", [])]


def _get_active_connections(user_id):
    resp = _connections.query(
        IndexName="UserConnectionsIndex",
        KeyConditionExpression=Key("SK").eq(f"USER#{user_id}"),
        FilterExpression=Attr("status").eq("ACTIVE"),
    )
    return [item["PK"].removeprefix("CONNECTION#") for item in resp.get("Items", [])]


def _get_device_token(user_id):
    resp = _users.get_item(Key={"PK": f"USER#{user_id}", "SK": "DEVICE_TOKEN#ios"})
    return resp.get("Item", {}).get("expo_token")


def _post_to_connection(connection_id, data):
    client = boto3.client("apigatewaymanagementapi", endpoint_url=_WS_EXECUTE_API_ENDPOINT, **_creds_kw)
    try:
        client.post_to_connection(ConnectionId=connection_id, Data=json.dumps(data).encode())
        return True
    except ClientError as e:
        if e.response["Error"]["Code"] in ("GoneException", "410"):
            return False
        raise


def _send_push(expo_token, data):
    payload = json.dumps({"to": expo_token, "data": data, "sound": "default"}).encode()
    req = urllib.request.Request(
        "https://exp.host/--/api/v2/push/send",
        data=payload,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read()).get("data", {}).get("id")


def _dispatch_to_friend(friend_id, event_id):
    ts = int(time.time() * 1000)
    data = {"type": "EVENT_PING", "reference_id": event_id}
    receipt_id = None
    connections = _get_active_connections(friend_id)
    if connections:
        _post_to_connection(connections[0], data)
    else:
        expo_token = _get_device_token(friend_id)
        if expo_token:
            try:
                receipt_id = _send_push(expo_token, data)
            except Exception:
                pass
    notif = {"PK": f"USER#{friend_id}", "SK": f"NOTIF#{ts}", "type": "EVENT_PING", "reference_id": event_id}
    if receipt_id:
        notif["receipt_id"] = receipt_id
        notif["delivery_verified"] = False
    _notifications.put_item(Item=notif)


def lambda_handler(event, context):
    for record in event.get("Records", []):
        try:
            body = json.loads(record["body"])
            event_id = body.get("event_id")
            creator_user_id = body.get("creator_user_id")
            target_friend_id = body.get("target_friend_id")
            if not event_id:
                continue
            if target_friend_id:
                _dispatch_to_friend(target_friend_id, event_id)
            elif creator_user_id:
                for friend_id in _get_friends(creator_user_id):
                    _dispatch_to_friend(friend_id, event_id)
        except Exception:
            pass
    return {"statusCode": 200}
