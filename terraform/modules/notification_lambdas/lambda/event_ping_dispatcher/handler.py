import json, math, os, time, urllib.request, boto3
from datetime import datetime, timedelta, timezone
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

STALE_THRESHOLD_HOURS = 24


def _haversine_km(lat1, lon1, lat2, lon2):
    R = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlam / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def _is_stale(iso_ts):
    if not iso_ts:
        return True
    try:
        ts = datetime.fromisoformat(str(iso_ts).replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return True
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - ts > timedelta(hours=STALE_THRESHOLD_HOURS)


def _within_radius(friend_id, event_lat, event_lon):
    """Returns True if friend's last known coords are fresh and within their discovery radius."""
    prof = _users.get_item(Key={"PK": f"USER#{friend_id}", "SK": "PROFILE"}).get("Item", {})
    if _is_stale(prof.get("location_updated_at")):
        return False
    f_lat = prof.get("location_lat")
    f_lon = prof.get("location_lon")
    if f_lat is None or f_lon is None:
        return False
    radius = float(prof.get("event_discovery_radius_km", 20))
    return _haversine_km(float(f_lat), float(f_lon), float(event_lat), float(event_lon)) <= radius


def _get_close_friends(creator_user_id):
    resp = _social_graph.query(
        KeyConditionExpression=Key("PK").eq(f"USER#{creator_user_id}"),
        FilterExpression=Attr("status").eq("FRIENDS") & Attr("close").eq(True),
    )
    return [item["SK"].removeprefix("FRIEND#") for item in resp.get("Items", [])]


def _get_all_friends(creator_user_id):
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
    for platform in ("ios", "android"):
        resp = _users.get_item(Key={"PK": f"USER#{user_id}", "SK": f"DEVICE_TOKEN#{platform}"})
        token = resp.get("Item", {}).get("expo_token")
        if token:
            return token
    return None


def _post_to_connection(connection_id, data):
    client = boto3.client("apigatewaymanagementapi", endpoint_url=_WS_EXECUTE_API_ENDPOINT, **_creds_kw)
    try:
        client.post_to_connection(ConnectionId=connection_id, Data=json.dumps(data).encode())
        return True
    except ClientError as e:
        if e.response["Error"]["Code"] in ("GoneException", "410"):
            return False
        raise


_PUSH_COPY = {
    "EVENT_PING":      ("New Event", "A friend just posted a new event"),
    "EVENT_UPDATED":   ("Event Updated", "An event you're attending has been updated"),
    "EVENT_CANCELLED": ("Event Cancelled", "An event you were attending has been cancelled"),
    "EVENT_RSVP":      ("New RSVP!", "Someone is attending your event"),
    "DAILY_POST":      ("New Post", "A friend just shared their daily post"),
}


def _send_push(expo_token, data, title, body):
    payload = json.dumps({
        "to": expo_token,
        "title": title,
        "body": body,
        "data": data,
        "sound": "default",
    }).encode()
    req = urllib.request.Request(
        "https://exp.host/--/api/v2/push/send",
        data=payload,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=10) as r:  # nosec B310
        return json.loads(r.read()).get("data", {}).get("id")


def _dispatch_to_user(user_id, event_id, notification_type):
    """Send a notification directly to a user — no radius or friend checks."""
    ts = int(time.time() * 1000)
    data = {"type": notification_type, "reference_id": event_id}
    title, body = _PUSH_COPY.get(notification_type, ("Notification", "You have a new notification"))
    receipt_id = None
    connections = _get_active_connections(user_id)
    if connections:
        _post_to_connection(connections[0], data)
    else:
        expo_token = _get_device_token(user_id)
        if expo_token:
            try:
                receipt_id = _send_push(expo_token, data, title, body)
            except Exception:
                pass
    notif = {"PK": f"USER#{user_id}", "SK": f"NOTIF#{ts}", "type": notification_type, "reference_id": event_id}
    if receipt_id:
        notif["receipt_id"] = receipt_id
        notif["delivery_verified"] = False
    _notifications.put_item(Item=notif)


def _dispatch_to_friend(friend_id, event_id, notification_type="EVENT_PING", event_type=None, event_lat=None, event_lon=None, skip_radius_check=False):
    # Distance gate: only applied for CLOSE_CIRCLE spontaneous pings to nearby inner-circle friends.
    # FRIEND_CIRCLE events skip the gate — all friends should be notified regardless of location.
    if (
        not skip_radius_check
        and event_type == "SPONTANEOUS"
        and event_lat is not None
        and event_lon is not None
    ):
        if not _within_radius(friend_id, event_lat, event_lon):
            return
    _dispatch_to_user(friend_id, event_id, notification_type)


def lambda_handler(event, context):
    for record in event.get("Records", []):
        try:
            body = json.loads(record["body"])
            event_id = body.get("event_id")
            notification_type = body.get("notification_type", "EVENT_PING")
            creator_user_id = body.get("creator_user_id")
            target_friend_id = body.get("target_friend_id")
            target_user_id = body.get("target_user_id")
            event_type = body.get("event_type")
            event_lat = body.get("location_lat")
            event_lon = body.get("location_lon")
            if not event_id:
                continue
            visibility = body.get("visibility", "CLOSE_CIRCLE")
            # Direct dispatch to a specific user (EVENT_RSVP, EVENT_UPDATED, EVENT_CANCELLED)
            if target_user_id:
                _dispatch_to_user(target_user_id, event_id, notification_type)
            elif target_friend_id:
                skip = visibility != "CLOSE_CIRCLE"
                _dispatch_to_friend(target_friend_id, event_id, notification_type, event_type, event_lat, event_lon, skip_radius_check=skip)
            elif creator_user_id:
                if visibility == "CLOSE_CIRCLE":
                    friends = _get_close_friends(creator_user_id)
                    for friend_id in friends:
                        _dispatch_to_friend(friend_id, event_id, notification_type, event_type, event_lat, event_lon, skip_radius_check=False)
                else:
                    # FRIEND_CIRCLE / GLOBAL_BUBBLE — notify all friends, no radius gate
                    friends = _get_all_friends(creator_user_id)
                    for friend_id in friends:
                        _dispatch_to_friend(friend_id, event_id, notification_type, event_type, event_lat, event_lon, skip_radius_check=True)
        except Exception:
            pass
    return {"statusCode": 200}
