import boto3
import os

dynamodb = boto3.resource(
    "dynamodb",
    endpoint_url=os.getenv("DYNAMODB_ENDPOINT"),
    region_name=os.getenv("AWS_REGION", "eu-west-3"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "NO_CREDENTIALS_REQUIRED"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "NO_CREDENTIALS_REQUIRED"),
)

social_graph_table = dynamodb.Table(os.getenv("SOCIAL_GRAPH_TABLE", "SocialGraph"))
users_table = dynamodb.Table(os.getenv("USERS_TABLE", "Users"))
connections_table = dynamodb.Table(os.getenv("CONNECTIONS_TABLE", "Connections"))
notifications_table = dynamodb.Table(os.getenv("NOTIFICATIONS_TABLE", "Notifications"))
