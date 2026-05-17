#!/usr/bin/env python3
"""
Test script to populate sample newsletter test data in LocalStack DynamoDB.
Works with existing Cognito users.
"""

import boto3
from datetime import datetime, timezone, timedelta
from decimal import Decimal
from boto3.dynamodb.conditions import Attr

# Configure boto3 for LocalStack
dynamodb = boto3.resource(
    'dynamodb',
    endpoint_url='http://localhost:4566',
    region_name='eu-west-3',
    aws_access_key_id='test',
    aws_secret_access_key='test',
)

# Get table references
users_table = dynamodb.Table('Users')
social_graph_table = dynamodb.Table('SocialGraph')
content_table = dynamodb.Table('Content')
events_table = dynamodb.Table('Events')

print("=" * 60)
print("NEWSLETTER TEST DATA SETUP")
print("=" * 60)

# Step 1: Find the Cognito user
print("\n[1/6] Finding Cognito user (test.user@example.com)...")
main_user_id = None
try:
    # Scan for the email (since we might not know the exact user_id format)
    response = users_table.scan(
        FilterExpression=Attr('email').eq('test.user@example.com')
    )
    
    if response['Items']:
        main_user = response['Items'][0]
        main_user_id = main_user.get('user_id') or main_user['PK'].replace('USER#', '')
        print(f"   ✓ Found user: {main_user_id}")
        print(f"   ✓ Email: {main_user.get('email')}")
        print(f"   ✓ Name: {main_user.get('first_name')} {main_user.get('last_name')}")
    else:
        print("   ✗ User not found. Please sign in via the app first.")
        print("   ✗ The Cognito user must exist before running this script.")
        exit(1)
except Exception as e:
    print(f"   ✗ Error searching for user: {e}")
    exit(1)

# Step 2: Verify user has timezone set
print("\n[2/6] Verifying user timezone...")
try:
    if not main_user.get('timezone'):
        print("   ⚠ User has no timezone set, updating to America/New_York...")
        users_table.update_item(
            Key={'PK': f'USER#{main_user_id}', 'SK': 'PROFILE'},
            UpdateExpression='SET timezone = :tz',
            ExpressionAttributeValues={':tz': 'America/New_York'}
        )
    print(f"   ✓ Timezone: {main_user.get('timezone', 'America/New_York')}")
except Exception as e:
    print(f"   ✗ Error updating timezone: {e}")

# Step 2: Create friend users
print("\n[2/5] Creating friend users...")
friends = []
for i in range(3):
    friend_id = f'friend-{i+1}'
    try:
        users_table.put_item(
            Item={
                'PK': f'USER#{friend_id}',
                'SK': 'PROFILE',
                'user_id': friend_id,
                'username': f'friend{i+1}',
                'email': f'friend{i+1}@example.com',
                'first_name': f'Friend {i+1}',
                'last_name': 'Buddy',
                'profile_picture_url': f'https://i.pravatar.cc/150?img={i+10}',
                'created_at': datetime.now(timezone.utc).isoformat(),
            }
        )
        friends.append(friend_id)
        print(f"   ✓ Friend {i+1} created ({friend_id})")
    except Exception as e:
        print(f"   ✗ Error creating friend {i+1}: {e}")

# Step 3: Create friend users
print("\n[3/6] Creating friend users...")
friends = []
for i in range(3):
    friend_id = f'friend-{i+1}'
    try:
        users_table.put_item(
            Item={
                'PK': f'USER#{friend_id}',
                'SK': 'PROFILE',
                'user_id': friend_id,
                'username': f'friend{i+1}',
                'email': f'friend{i+1}@example.com',
                'first_name': f'Friend {i+1}',
                'last_name': 'Buddy',
                'profile_picture_url': f'https://i.pravatar.cc/150?img={i+10}',
                'created_at': datetime.now(timezone.utc).isoformat(),
            }
        )
        friends.append(friend_id)
        print(f"   ✓ Friend {i+1} created ({friend_id})")
    except Exception as e:
        print(f"   ✗ Error creating friend {i+1}: {e}")

# Step 4: Add friends to social graph
print("\n[4/6] Adding friends to social graph...")
for friend_id in friends:
    try:
        social_graph_table.put_item(
            Item={
                'PK': f'USER#{main_user_id}',
                'SK': f'FRIEND#{friend_id}',
                'friend_id': friend_id,
                'status': 'ACCEPTED',
                'created_at': datetime.now(timezone.utc).isoformat(),
            }
        )
        print(f"   ✓ Added {friend_id} to social graph")
    except Exception as e:
        print(f"   ✗ Error adding {friend_id}: {e}")

# Step 5: Add recent posts from friends
print("\n[5/6] Adding recent posts from friends...")
now_utc = datetime.now(timezone.utc)
for i, friend_id in enumerate(friends):
    try:
        post_time = (now_utc - timedelta(hours=5 + i*2)).isoformat()
        content_table.put_item(
            Item={
                'PK': f'USER#{friend_id}',
                'SK': f'CONTENT#post-{i+1}',
                'content_id': f'post-{i+1}',
                'text': f'This is a test post from {friend_id}! 🎉 Posted at {post_time}',
                'likes_count': Decimal(str(5 + i*10)),
                'comments_count': Decimal(str(i + 1)),
                'created_at': post_time,
                'updated_at': post_time,
            }
        )
        print(f"   ✓ Post created for {friend_id}")
    except Exception as e:
        print(f"   ✗ Error creating post for {friend_id}: {e}")

# Step 6: Add recent events from friends
print("\n[6/6] Adding recent events from friends...")
for i, friend_id in enumerate(friends):
    try:
        event_time = (now_utc + timedelta(hours=2)).isoformat()
        events_table.put_item(
            Item={
                'PK': f'EVENT#event-{i+1}',
                'SK': 'METADATA',
                'event_id': f'event-{i+1}',
                'created_by': friend_id,
                'title': f'Spontaneous Coffee Meetup #{i+1}',
                'description': f'Join us for coffee at the local café!',
                'location_lat': Decimal('40.7128'),  # NYC
                'location_lon': Decimal('-74.0060'),
                'start_time': event_time,
                'end_time': (now_utc + timedelta(hours=3)).isoformat(),
                'event_type': 'SPONTANEOUS',
                'status': 'ACTIVE',
                'attendees': [friend_id],
                'created_at': now_utc.isoformat(),
            }
        )
        print(f"   ✓ Event created by {friend_id}")
    except Exception as e:
        print(f"   ✗ Error creating event: {e}")

print("\n" + "=" * 60)
print("✅ TEST DATA SETUP COMPLETE")
print("=" * 60)
print(f"\nMain User ID: {main_user_id}")
print(f"Friends Added: {len(friends)}")
print(f"Posts Added: {len(friends)}")
print(f"Events Added: {len(friends)}")
print("\nNow test the newsletter with:")
print(f"  curl -X GET 'http://localhost:4566/_aws/execute-api/9xbsupwcrx/api/newsletter/daily?user_id={main_user_id}' \\")
print("    -H 'Authorization: Bearer <valid-cognito-idtoken>'")
print("\nTo get a valid token:")
print("  1. Sign in via the app with: test.user@example.com / TestPass123A")
print("  2. Copy the IdToken from AuthContext")
print("  3. Use it in the curl command above")
print("  4. Check the Newsletter tab after 8:30 AM EDT")
print("=" * 60)
