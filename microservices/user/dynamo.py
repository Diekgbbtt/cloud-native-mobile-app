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

# Client used exclusively for generating presigned URLs.
# S3_PUBLIC_ENDPOINT is the host that browsers/clients can reach (e.g. localhost:4566).
# Falls back to S3_ENDPOINT when S3_PUBLIC_ENDPOINT is not set.
s3_presigned = boto3.client(
    "s3",
    endpoint_url=os.getenv("S3_PUBLIC_ENDPOINT") or os.getenv("S3_ENDPOINT"),
    region_name=os.getenv("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)

cognito_client = boto3.client(
    "cognito-idp",
    endpoint_url=os.getenv("COGNITO_ENDPOINT"),
    region_name=os.getenv("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)

users_table = dynamodb.Table(os.getenv("USERS_TABLE", "Users"))
verification_codes_table = dynamodb.Table(os.getenv("VERIFICATION_CODES_TABLE", "VerificationCodes"))
user_media_bucket = os.getenv("USER_MEDIA_BUCKET", "user-media")
media_public_base_url = os.getenv("MEDIA_PUBLIC_BASE_URL", "http://localhost:4566")