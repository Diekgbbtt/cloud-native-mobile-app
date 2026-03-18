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

users_table = dynamodb.Table(os.getenv("USERS_TABLE", "Users"))
social_graph_table = dynamodb.Table(os.getenv("SOCIAL_GRAPH_TABLE", "SocialGraph"))
events_table = dynamodb.Table(os.getenv("EVENTS_TABLE", "Events"))
event_media_bucket = os.getenv("EVENT_MEDIA_BUCKET", "event-media")
media_public_base_url = os.getenv("MEDIA_PUBLIC_BASE_URL", "http://localhost:4566")
