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

s3 = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_ENDPOINT") or None,
    region_name=_region,
    aws_access_key_id=_access_key,
    aws_secret_access_key=_secret_key,
)

s3_presigned = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_PUBLIC_ENDPOINT") or os.getenv("S3_ENDPOINT") or None,
    region_name=_region,
    aws_access_key_id=_access_key,
    aws_secret_access_key=_secret_key,
)

sqs_client = boto3.client(
    "sqs",
    endpoint_url=os.getenv("SQS_ENDPOINT") or None,
    region_name=_region,
    aws_access_key_id=_access_key,
    aws_secret_access_key=_secret_key,
)

users_table = dynamodb.Table(os.getenv("USERS_TABLE", "Users"))
social_graph_table = dynamodb.Table(os.getenv("SOCIAL_GRAPH_TABLE", "SocialGraph"))
events_table = dynamodb.Table(os.getenv("EVENTS_TABLE", "Events"))
daily_posts_table = dynamodb.Table(os.getenv("DAILY_POSTS_TABLE", "DailyPosts"))
event_media_bucket = os.getenv("EVENT_MEDIA_BUCKET", "event-media")
media_public_base_url = os.getenv("MEDIA_PUBLIC_BASE_URL", "http://localhost:4566")
events_notification_queue_url = os.getenv("EVENTS_NOTIFICATION_QUEUE_URL", "")
