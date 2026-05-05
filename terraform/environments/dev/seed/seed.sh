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

# =====================================================
# Global Bubble events — fixed far-future start_time
# so they remain visible in search across all sessions.
# 5 inside the City of Zurich polygon, 5 outside.
# is_global is stored as string "true" because the
# GlobalEventsTimeIndex GSI hash-key AttributeType is S.
# =====================================================

echo "Seeding global events..."

# --- Inside City of Zurich ---

aws dynamodb put-item \
  --endpoint-url $ENDPOINT --table-name Events --region eu-west-3 \
  --item "{\"PK\":{\"S\":\"EVENT#glbl-zrh-001\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"glbl-zrh-001\"},\"title\":{\"S\":\"Zurich Film Festival Gala\"},\"description\":{\"S\":\"Opening night of the annual film festival at Kino Corso.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Kino Corso\"},\"formatted_address\":{\"S\":\"Kino Corso, Niederdorf, Zurich\"},\"city\":{\"S\":\"Zurich\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"manual\"}}},\"location_lat\":{\"N\":\"47.3727\"},\"location_lon\":{\"N\":\"8.5422\"},\"start_time\":{\"S\":\"2099-12-31T20:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"visibility\":{\"S\":\"GLOBAL_BUBBLE\"},\"is_global\":{\"S\":\"true\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"2026-01-01T00:00:00Z\"}}"

aws dynamodb put-item \
  --endpoint-url $ENDPOINT --table-name Events --region eu-west-3 \
  --item "{\"PK\":{\"S\":\"EVENT#glbl-zrh-002\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"glbl-zrh-002\"},\"title\":{\"S\":\"ETH AI Research Summit\"},\"description\":{\"S\":\"Open keynotes on large-scale AI deployment from ETH researchers.\"},\"place\":{\"M\":{\"name\":{\"S\":\"ETH Zurich\"},\"formatted_address\":{\"S\":\"ETH Zurich, Raemistrasse 101, 8092 Zurich\"},\"city\":{\"S\":\"Zurich\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"manual\"}}},\"location_lat\":{\"N\":\"47.3769\"},\"location_lon\":{\"N\":\"8.5480\"},\"start_time\":{\"S\":\"2099-12-31T20:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"visibility\":{\"S\":\"GLOBAL_BUBBLE\"},\"is_global\":{\"S\":\"true\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"2026-01-01T00:00:00Z\"}}"

aws dynamodb put-item \
  --endpoint-url $ENDPOINT --table-name Events --region eu-west-3 \
  --item "{\"PK\":{\"S\":\"EVENT#glbl-zrh-003\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"glbl-zrh-003\"},\"title\":{\"S\":\"Langstrasse Street Food Festival\"},\"description\":{\"S\":\"Outdoor food market celebrating local and international cuisine.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Langstrasse\"},\"formatted_address\":{\"S\":\"Langstrasse, Zurich Kreis 4, Zurich\"},\"city\":{\"S\":\"Zurich\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"manual\"}}},\"location_lat\":{\"N\":\"47.3792\"},\"location_lon\":{\"N\":\"8.5268\"},\"start_time\":{\"S\":\"2099-12-31T20:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"visibility\":{\"S\":\"GLOBAL_BUBBLE\"},\"is_global\":{\"S\":\"true\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"2026-01-01T00:00:00Z\"}}"

aws dynamodb put-item \
  --endpoint-url $ENDPOINT --table-name Events --region eu-west-3 \
  --item "{\"PK\":{\"S\":\"EVENT#glbl-zrh-004\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"glbl-zrh-004\"},\"title\":{\"S\":\"Sunrise Yoga at Lindenhuegel\"},\"description\":{\"S\":\"Community wellness session on the hill above Zurich main station.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Lindenhuegel\"},\"formatted_address\":{\"S\":\"Lindenhuegel, Zurich\"},\"city\":{\"S\":\"Zurich\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"manual\"}}},\"location_lat\":{\"N\":\"47.3779\"},\"location_lon\":{\"N\":\"8.5400\"},\"start_time\":{\"S\":\"2099-12-31T20:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"visibility\":{\"S\":\"GLOBAL_BUBBLE\"},\"is_global\":{\"S\":\"true\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"2026-01-01T00:00:00Z\"}}"

aws dynamodb put-item \
  --endpoint-url $ENDPOINT --table-name Events --region eu-west-3 \
  --item "{\"PK\":{\"S\":\"EVENT#glbl-zrh-005\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"glbl-zrh-005\"},\"title\":{\"S\":\"Technopark Startup Demo Day\"},\"description\":{\"S\":\"Pitches and demos from ten Zurich-based early-stage startups.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Technopark Zuerich\"},\"formatted_address\":{\"S\":\"Technopark, Technoparkstrasse 1, 8005 Zurich\"},\"city\":{\"S\":\"Zurich\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"manual\"}}},\"location_lat\":{\"N\":\"47.3884\"},\"location_lon\":{\"N\":\"8.5116\"},\"start_time\":{\"S\":\"2099-12-31T20:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"visibility\":{\"S\":\"GLOBAL_BUBBLE\"},\"is_global\":{\"S\":\"true\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"2026-01-01T00:00:00Z\"}}"

# --- Outside City of Zurich ---

aws dynamodb put-item \
  --endpoint-url $ENDPOINT --table-name Events --region eu-west-3 \
  --item "{\"PK\":{\"S\":\"EVENT#glbl-out-001\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"glbl-out-001\"},\"title\":{\"S\":\"Winterthur Jazz Festival\"},\"description\":{\"S\":\"Three-day outdoor jazz programme in the old town of Winterthur.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Winterthur Altstadt\"},\"formatted_address\":{\"S\":\"Winterthur, Switzerland\"},\"city\":{\"S\":\"Winterthur\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"manual\"}}},\"location_lat\":{\"N\":\"47.5024\"},\"location_lon\":{\"N\":\"8.7237\"},\"start_time\":{\"S\":\"2099-12-31T20:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"visibility\":{\"S\":\"GLOBAL_BUBBLE\"},\"is_global\":{\"S\":\"true\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"2026-01-01T00:00:00Z\"}}"

aws dynamodb put-item \
  --endpoint-url $ENDPOINT --table-name Events --region eu-west-3 \
  --item "{\"PK\":{\"S\":\"EVENT#glbl-out-002\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"glbl-out-002\"},\"title\":{\"S\":\"Bern Federal Run\"},\"description\":{\"S\":\"Annual charity run across the Swiss capital arcaded boulevards.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Bern Bundesplatz\"},\"formatted_address\":{\"S\":\"Bundesplatz, 3011 Bern, Switzerland\"},\"city\":{\"S\":\"Bern\"},\"country\":{\"S\":\"Switzerland\"},\"source\":{\"S\":\"manual\"}}},\"location_lat\":{\"N\":\"46.9480\"},\"location_lon\":{\"N\":\"7.4474\"},\"start_time\":{\"S\":\"2099-12-31T20:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"visibility\":{\"S\":\"GLOBAL_BUBBLE\"},\"is_global\":{\"S\":\"true\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"2026-01-01T00:00:00Z\"}}"

aws dynamodb put-item \
  --endpoint-url $ENDPOINT --table-name Events --region eu-west-3 \
  --item "{\"PK\":{\"S\":\"EVENT#glbl-out-003\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"glbl-out-003\"},\"title\":{\"S\":\"Munich Craft Beer Open\"},\"description\":{\"S\":\"Independent brewers showcase in the Glockenbachviertel.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Glockenbachviertel\"},\"formatted_address\":{\"S\":\"Glockenbachviertel, Munich, Germany\"},\"city\":{\"S\":\"Munich\"},\"country\":{\"S\":\"Germany\"},\"source\":{\"S\":\"manual\"}}},\"location_lat\":{\"N\":\"48.1351\"},\"location_lon\":{\"N\":\"11.5820\"},\"start_time\":{\"S\":\"2099-12-31T20:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"visibility\":{\"S\":\"GLOBAL_BUBBLE\"},\"is_global\":{\"S\":\"true\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"2026-01-01T00:00:00Z\"}}"

aws dynamodb put-item \
  --endpoint-url $ENDPOINT --table-name Events --region eu-west-3 \
  --item "{\"PK\":{\"S\":\"EVENT#glbl-out-004\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"glbl-out-004\"},\"title\":{\"S\":\"Milan Design Week After-Party\"},\"description\":{\"S\":\"Furniture and fashion industry networking evening in the Navigli district.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Navigli\"},\"formatted_address\":{\"S\":\"Naviglio Grande, Milan, Italy\"},\"city\":{\"S\":\"Milan\"},\"country\":{\"S\":\"Italy\"},\"source\":{\"S\":\"manual\"}}},\"location_lat\":{\"N\":\"45.4529\"},\"location_lon\":{\"N\":\"9.1736\"},\"start_time\":{\"S\":\"2099-12-31T20:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"visibility\":{\"S\":\"GLOBAL_BUBBLE\"},\"is_global\":{\"S\":\"true\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"2026-01-01T00:00:00Z\"}}"

aws dynamodb put-item \
  --endpoint-url $ENDPOINT --table-name Events --region eu-west-3 \
  --item "{\"PK\":{\"S\":\"EVENT#glbl-out-005\"},\"SK\":{\"S\":\"METADATA\"},\"event_id\":{\"S\":\"glbl-out-005\"},\"title\":{\"S\":\"Amsterdam Canal Light Run\"},\"description\":{\"S\":\"Night running event along the illuminated Herengracht.\"},\"place\":{\"M\":{\"name\":{\"S\":\"Herengracht\"},\"formatted_address\":{\"S\":\"Herengracht, Amsterdam, Netherlands\"},\"city\":{\"S\":\"Amsterdam\"},\"country\":{\"S\":\"Netherlands\"},\"source\":{\"S\":\"manual\"}}},\"location_lat\":{\"N\":\"52.3676\"},\"location_lon\":{\"N\":\"4.9041\"},\"start_time\":{\"S\":\"2099-12-31T20:00:00Z\"},\"event_type\":{\"S\":\"LONG_PLAN\"},\"visibility\":{\"S\":\"GLOBAL_BUBBLE\"},\"is_global\":{\"S\":\"true\"},\"created_by\":{\"S\":\"100\"},\"created_at\":{\"S\":\"2026-01-01T00:00:00Z\"}}"

echo "Seeding completed"