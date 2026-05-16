import boto3
import os

_region = os.getenv("AWS_REGION", "eu-west-3")
_access_key = os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED")
_secret_key = os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED")

dynamodb = boto3.resource(
    "dynamodb",
    endpoint_url=os.getenv("DYNAMODB_ENDPOINT") or None,
    region_name=_region,
    aws_access_key_id=_access_key,
    aws_secret_access_key=_secret_key,
)

users_table = dynamodb.Table(os.getenv("USERS_TABLE", "Users"))
chats_table = dynamodb.Table(os.getenv("CHATS_TABLE", "Chats"))
messages_table = dynamodb.Table(os.getenv("MESSAGES_TABLE", "Messages"))
affinity_tracker_table = dynamodb.Table(os.getenv("AFFINITY_TRACKER_TABLE", "AffinityTracker"))

# Legacy reference for backward compatibility
chat_table = dynamodb.Table(os.getenv("CHAT_TABLE", "Chat"))
