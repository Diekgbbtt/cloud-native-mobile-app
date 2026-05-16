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
content_table = dynamodb.Table(os.getenv("CONTENT_TABLE", "Content"))
social_graph_table = dynamodb.Table(os.getenv("SOCIAL_GRAPH_TABLE", "SocialGraph"))
events_table = dynamodb.Table(os.getenv("EVENTS_TABLE", "Events"))
daily_posts_table = dynamodb.Table(os.getenv("DAILY_POSTS_TABLE", "DailyPosts"))
affinity_tracker_table = dynamodb.Table(os.getenv("AFFINITY_TRACKER_TABLE", "AffinityTracker"))
