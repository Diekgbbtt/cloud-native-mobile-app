import boto3
import os

_region = os.getenv("AWS_REGION", "eu-west-3")
_access_key = os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED")
_secret_key = os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED")

dynamodb = boto3.resource(
    "dynamodb",
    endpoint_url=os.getenv("DYNAMODB_ENDPOINT"),
    region_name=_region,
    aws_access_key_id=_access_key,
    aws_secret_access_key=_secret_key,
)

s3 = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_ENDPOINT"),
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

# Single table — post records use PK=USER#{id}, delivery records use PK=RECIPIENT#{id}
daily_posts_table = dynamodb.Table(os.getenv("DAILY_POSTS_TABLE", "DailyPosts"))
dailypost_media_bucket = os.getenv("DAILYPOST_MEDIA_BUCKET", "dailypost-media")
media_public_base_url = os.getenv("MEDIA_PUBLIC_BASE_URL", "http://localhost:4566")
event_service_url = os.getenv("EVENT_SERVICE_URL", "http://localhost:3004")
social_service_url = os.getenv("SOCIAL_SERVICE_URL", "http://localhost:3007")
user_service_url = os.getenv("USER_SERVICE_URL", "http://localhost:3001")
events_notification_queue_url = os.getenv("EVENTS_NOTIFICATION_QUEUE_URL", "")
