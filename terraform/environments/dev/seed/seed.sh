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

echo "Seeding completed"