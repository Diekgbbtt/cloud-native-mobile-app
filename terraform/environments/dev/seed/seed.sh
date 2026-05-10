#!/bin/bash

EMPTY_FILE="/tmp/empty"
touch "$EMPTY_FILE"

ENDPOINT="http://localhost:4566"

export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test

echo "Seeding DynamoDB tables in dev environment..."

# Seed empty placeholder objects so seeded media URLs resolve with HTTP 200.
seed_placeholder () {
  local bucket=$1
  local key=$2

  aws s3api put-object \
    --endpoint-url $ENDPOINT \
    --bucket "$bucket" \
    --key "$key" \
    --body "$EMPTY_FILE" \
    --content-type image/jpeg \
    --region eu-west-3 >/dev/null
}

for user_id in \
  001 002 003 004 005 006 007 008 009 010 \
  011 012 013 014 015 021 022 023 024 025 \
  031 032 033 034 035 041 042 043 044 045 \
  100 200 300; do
  seed_placeholder user-media "$user_id/photo.jpg"
done

seed_placeholder user-media "100/photo1.jpg"
seed_placeholder user-media "200/photo2.jpg"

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