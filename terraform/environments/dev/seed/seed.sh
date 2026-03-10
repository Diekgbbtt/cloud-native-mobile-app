#!/bin/bash

ENDPOINT="http://localhost:4566"

export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test

echo "Seeding DynamoDB tables in dev environment..."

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

echo "Seeding completed"