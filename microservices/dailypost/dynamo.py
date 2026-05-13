import boto3
import os

dynamodb = boto3.resource(
    "dynamodb",
    endpoint_url=os.getenv("DYNAMODB_ENDPOINT"),
    region_name=os.getenv("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)

s3 = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_ENDPOINT"),
    region_name=os.getenv("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)

# Presigned URLs are generated with this client.  When S3_PUBLIC_ENDPOINT is
# set (e.g. "http://localhost:4566" for browser access) it takes precedence
# over S3_ENDPOINT (which may point to an internal Docker hostname).  Falls
# back to S3_ENDPOINT when S3_PUBLIC_ENDPOINT is unset or empty.
s3_presigned = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_PUBLIC_ENDPOINT") or os.getenv("S3_ENDPOINT"),
    region_name=os.getenv("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)

# Single table — post records use PK=USER#{id}, delivery records use PK=RECIPIENT#{id}
daily_posts_table = dynamodb.Table(os.getenv("DAILY_POSTS_TABLE", "DailyPosts"))
dailypost_media_bucket = os.getenv("DAILYPOST_MEDIA_BUCKET", "dailypost-media")
media_public_base_url = os.getenv("MEDIA_PUBLIC_BASE_URL", "http://localhost:4566")
event_service_url = os.getenv("EVENT_SERVICE_URL", "http://localhost:3004")
social_service_url = os.getenv("SOCIAL_SERVICE_URL", "http://localhost:3007")
user_service_url = os.getenv("USER_SERVICE_URL", "http://localhost:3001")
