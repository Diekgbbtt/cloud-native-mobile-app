#!/usr/bin/env bash
set -euo pipefail

# Bulk-create test users in LocalStack:
# - Cognito user (confirmed with permanent password)
# - DynamoDB Users profile
#
# Usage:
#   ./scripts/seed-test-users-localstack.sh
#   ./scripts/seed-test-users-localstack.sh 30 1200
#
# Args:
#   1) count (default: 30)
#   2) start_id (default: 1000)

COUNT="${1:-30}"
START_ID="${2:-1000}"

if ! [[ "$COUNT" =~ ^[0-9]+$ ]] || ! [[ "$START_ID" =~ ^[0-9]+$ ]]; then
  echo "COUNT and START_ID must be integers"
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TF_DIR="$ROOT_DIR/terraform/environments/dev"

if ! command -v docker >/dev/null 2>&1; then
  echo "docker is required"
  exit 1
fi

if ! docker ps --format '{{.Names}}' | grep -q '^localstack-main$'; then
  echo "localstack-main container is not running"
  exit 1
fi

if [ ! -d "$TF_DIR" ]; then
  echo "Terraform dev environment not found: $TF_DIR"
  exit 1
fi

POOL_ID="$(cd "$TF_DIR" && terraform output -raw cognito_user_pool_id)"
if [ -z "$POOL_ID" ]; then
  echo "Could not resolve cognito_user_pool_id from terraform outputs"
  exit 1
fi

echo "Creating $COUNT users starting from ID $START_ID in pool $POOL_ID..."

for ((i = 0; i < COUNT; i++)); do
  USER_ID=$((START_ID + i))
  INDEX=$(printf "%03d" "$i")

  USERNAME="loaduser${INDEX}"
  EMAIL="loaduser${INDEX}@example.com"
  PASSWORD="TestPass123A"
  CREATED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

  # 1) Ensure Cognito user exists and is confirmed.
  docker exec localstack-main bash -lc "
    set -euo pipefail

    awslocal cognito-idp admin-create-user \
      --region eu-west-3 \
      --user-pool-id '$POOL_ID' \
      --username '$EMAIL' \
      --user-attributes Name=email,Value='$EMAIL' Name=email_verified,Value=true Name=name,Value='$USERNAME' \
      --temporary-password TempPass123A \
      --message-action SUPPRESS >/dev/null 2>&1 || true

    awslocal cognito-idp admin-set-user-password \
      --region eu-west-3 \
      --user-pool-id '$POOL_ID' \
      --username '$EMAIL' \
      --password '$PASSWORD' \
      --permanent >/dev/null
  "

  # 2) Upsert profile row in Users table.
  docker exec localstack-main bash -lc "
    set -euo pipefail

    awslocal dynamodb put-item \
      --region eu-west-3 \
      --table-name Users \
      --item '{
        \"PK\":{\"S\":\"USER#$USER_ID\"},
        \"SK\":{\"S\":\"PROFILE\"},
        \"username\":{\"S\":\"$USERNAME\"},
        \"email\":{\"S\":\"$EMAIL\"},
        \"first_name\":{\"S\":\"Load\"},
        \"last_name\":{\"S\":\"User$INDEX\"},
        \"location_lat\":{\"N\":\"47.3769\"},
        \"location_lon\":{\"N\":\"8.5417\"},
        \"location_updated_at\":{\"S\":\"$CREATED_AT\"},
        \"event_discovery_radius_km\":{\"N\":\"20\"},
        \"account_type\":{\"S\":\"USER\"},
        \"visibility\":{\"S\":\"public\"},
        \"profile_picture_url\":{\"S\":\"http://localhost:4566/user-media/$USER_ID/photo1.jpg\"},
        \"created_at\":{\"S\":\"$CREATED_AT\"}
      }' >/dev/null
  "

  # 3) Seed placeholder media object so profile URLs return 200.
  docker exec localstack-main bash -lc "
    set -euo pipefail
    EMPTY_FILE=/tmp/seed-empty
    touch \"\$EMPTY_FILE\"
    awslocal s3api put-object \
      --region eu-west-3 \
      --bucket user-media \
      --key '$USER_ID/photo1.jpg' \
      --body \"\$EMPTY_FILE\" \
      --content-type image/jpeg >/dev/null
  "

done

echo "Done. Created/updated $COUNT users."
echo "Sample login: loaduser000@example.com / TestPass123A"
