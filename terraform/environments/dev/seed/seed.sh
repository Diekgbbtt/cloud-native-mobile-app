#!/bin/bash

EMPTY_FILE="/tmp/empty"
touch "$EMPTY_FILE"

ENDPOINT="http://localhost:4566"

export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test

echo "Seeding DynamoDB tables in dev environment..."

# Seed empty placeholder objects so seeded URLs resolve with HTTP 200.
aws s3api put-object \
  --endpoint-url $ENDPOINT \
  --bucket user-media \
  --key 100/photo1.jpg \
  --body "$EMPTY_FILE" \
  --content-type image/jpeg \
  --region eu-west-3 >/dev/null

aws s3api put-object \
  --endpoint-url $ENDPOINT \
  --bucket user-media \
  --key 200/photo2.jpg \
  --body "$EMPTY_FILE" \
  --content-type image/jpeg \
  --region eu-west-3 >/dev/null

aws s3api put-object \
  --endpoint-url $ENDPOINT \
  --bucket event-media \
  --key 987/photo1.jpg \
  --body "$EMPTY_FILE" \
  --content-type image/jpeg \
  --region eu-west-3 >/dev/null

aws s3api put-object \
  --endpoint-url $ENDPOINT \
  --bucket event-media \
  --key 987/thumb1.jpg \
  --body "$EMPTY_FILE" \
  --content-type image/jpeg \
  --region eu-west-3 >/dev/null

aws s3api put-object \
  --endpoint-url $ENDPOINT \
  --bucket dailypost-media \
  --key 100/sample-post.jpg \
  --body "$EMPTY_FILE" \
  --content-type image/jpeg \
  --region eu-west-3 >/dev/null

seed_table () {
  TABLE=$1
  FILE=$2

  echo "Seeding $TABLE..."

  while read -r item; do
    aws dynamodb put-item \
      --endpoint-url $ENDPOINT \
      --table-name $TABLE \
      --item "$item" \
      --region eu-west-3
  done < $FILE
}

seed_table Users /seed/data/users.json
seed_table SocialGraph /seed/data/friendships.json
seed_table Events /seed/data/events.json
seed_table Content /seed/data/dailyplans.json
seed_table Chat /seed/data/chats.json
seed_table DailyPosts /seed/data/dailyposts.json
seed_table DailyPosts /seed/data/dailypost_deliveries.json

# =====================================================
# Live events — dynamic timestamps so they are
# immediately visible in the feed after seeding.
# SPONTANEOUS: created_at = 08:30 UTC today (window start).
# LONG_PLAN:   start_time = 22:00 UTC today, visible all day.
# Created by user 100 (alice) and user 200 (bob) who are
# friends with user 300 (charlie) and with the test user
# (friendships added in seed_cognito_test_user in seed.tf).
# =====================================================

TODAY=$(date -u +%Y-%m-%d)
NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
WINDOW_START="${TODAY}T08:30:00Z"

echo "Seeding live events for $TODAY..."

aws dynamodb put-item \
  --endpoint-url $ENDPOINT \
  --table-name Events \
  --item "{\"PK\":{\"S\":\"EVENT#live-spont-001\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"live-spont-001\"},\"title\":{\"S\":\"Coffee at Blue Bottle\"},\"description\":{\"S\":\"Quick catch-up before work, who's in?\"},\"place\":{\"M\":{\"name\":{\"S\":\"Blue Bottle Coffee\"},\"formatted_address\":{\"S\":\"Blue Bottle Coffee, Langstrasse, Zurich\"},\"city\":{\"S\":\"Zurich\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"geoapify\"}}},\"location_lat\":{\"N\":\"47.3780\"},\"location_lon\":{\"N\":\"8.5360\"},\"geohash5\":{\"S\":\"u0qjd\"},\"start_time\":{\"S\":\"${TODAY}T10:00:00Z\"},\"event_type\":{\"S\":\"SPONTANEOUS\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"$WINDOW_START\"},\"visibility\":{\"S\":\"FRIEND_CIRCLE\"}}" \
  --region eu-west-3

aws dynamodb put-item \
  --endpoint-url $ENDPOINT \
  --table-name Events \
  --item "{\"PK\":{\"S\":\"EVENT#live-spont-002\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"live-spont-002\"},\"title\":{\"S\":\"Lunchtime run\"},\"description\":{\"S\":\"30 min easy pace along the river. Meet at the bridge.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Limmat River\"},\"formatted_address\":{\"S\":\"Limmat River, Zurich\"},\"city\":{\"S\":\"Zurich\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"geoapify\"}}},\"location_lat\":{\"N\":\"47.3760\"},\"location_lon\":{\"N\":\"8.5400\"},\"geohash5\":{\"S\":\"u0qjd\"},\"start_time\":{\"S\":\"${TODAY}T12:00:00Z\"},\"event_type\":{\"S\":\"SPONTANEOUS\"},\"created_by\":{\"S\":\"200\"},\"created_at\":{\"S\":\"$WINDOW_START\"},\"visibility\":{\"S\":\"FRIEND_CIRCLE\"}}" \
  --region eu-west-3

aws dynamodb put-item \
  --endpoint-url $ENDPOINT \
  --table-name Events \
  --item "{\"PK\":{\"S\":\"EVENT#live-long-001\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"live-long-001\"},\"title\":{\"S\":\"Evening drinks\"},\"description\":{\"S\":\"Unwinding after a long week. All welcome.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Hiltl Bar\"},\"formatted_address\":{\"S\":\"Hiltl Bar, Zurich\"},\"city\":{\"S\":\"Zurich\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"geoapify\"}}},\"location_lat\":{\"N\":\"47.3768\"},\"location_lon\":{\"N\":\"8.5395\"},\"geohash5\":{\"S\":\"u0qjd\"},\"start_time\":{\"S\":\"${TODAY}T22:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"$WINDOW_START\"},\"visibility\":{\"S\":\"FRIEND_CIRCLE\"}}" \
  --region eu-west-3

echo "Seeding completed"