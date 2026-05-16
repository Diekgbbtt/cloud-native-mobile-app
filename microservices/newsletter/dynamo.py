import boto3
import os

dynamodb = boto3.resource(
    "dynamodb",
    endpoint_url=os.getenv("DYNAMODB_ENDPOINT"),
    region_name=os.getenv("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)

users_table = dynamodb.Table(os.getenv("USERS_TABLE", "Users"))
social_graph_table = dynamodb.Table(os.getenv("SOCIAL_GRAPH_TABLE", "SocialGraph"))
content_table = dynamodb.Table(os.getenv("CONTENT_TABLE", "Content"))
events_table = dynamodb.Table(os.getenv("EVENTS_TABLE", "Events"))
newsletters_table = dynamodb.Table(os.getenv("NEWSLETTERS_TABLE", "Newsletters"))
