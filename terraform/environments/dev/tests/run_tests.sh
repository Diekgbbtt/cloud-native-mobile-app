#!/usr/bin/env bash
# =============================================================================
# Bubble Infrastructure Integration Test Suite
# Target: LocalStack Pro (container: localstack-main)
# Run from: anywhere — uses absolute paths derived from script location
# Usage: bash terraform/environments/dev/tests/run_tests.sh
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEV_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${DEV_DIR}/../../.." && pwd)"

LS_ENDPOINT="http://localhost:4566"
AWS_CLI="docker exec localstack-main awslocal --region eu-west-3"

# ---------------------------------------------------------------------------
# Counters
# ---------------------------------------------------------------------------
TOTAL=0
PASSED=0
FAILED=0
FAILURES=""

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
pass() {
  local desc="$1"
  TOTAL=$((TOTAL + 1))
  PASSED=$((PASSED + 1))
  printf "  ASSERT [PASS]: %s\n" "$desc"
}

fail() {
  local desc="$1"
  local expected="$2"
  local actual="$3"
  TOTAL=$((TOTAL + 1))
  FAILED=$((FAILED + 1))
  printf "  ASSERT [FAIL]: %s\n    Expected: %s\n    Actual:   %s\n" "$desc" "$expected" "$actual"
  FAILURES="${FAILURES}\n  - ${desc} | expected=${expected} actual=${actual}"
}

assert_eq() {
  local desc="$1"
  local expected="$2"
  local actual="$3"
  if [[ "$actual" == "$expected" ]]; then
    pass "$desc"
  else
    fail "$desc" "$expected" "$actual"
  fi
}

assert_nonempty() {
  local desc="$1"
  local actual="$2"
  if [[ -n "$actual" ]]; then
    pass "$desc"
  else
    fail "$desc" "<non-empty string>" "<empty>"
  fi
}

assert_contains() {
  local desc="$1"
  local needle="$2"
  local haystack="$3"
  if echo "$haystack" | grep -q "$needle"; then
    pass "$desc"
  else
    fail "$desc" "contains:${needle}" "$haystack"
  fi
}

assert_http_status() {
  local desc="$1"
  local expected_status="$2"
  local url="$3"
  shift 3
  local actual_status
  actual_status=$(curl -s -o /dev/null -w "%{http_code}" "$@" "$url")
  assert_eq "$desc" "$expected_status" "$actual_status"
}

run_block() {
  printf "\n### RUN BLOCK: %s\n" "$1"
}

section() {
  printf "\n## %s\n" "$1"
}

# ---------------------------------------------------------------------------
# Phase 1 — Pre-flight: verify LocalStack is up
# ---------------------------------------------------------------------------
section "PHASE 1 — PRE-FLIGHT"

if ! docker ps --format '{{.Names}}' | grep -q '^localstack-main$'; then
  echo "FATAL: LocalStack container 'localstack-main' is not running. Start it first."
  exit 1
fi
pass "LocalStack container localstack-main is running"

# ---------------------------------------------------------------------------
# Phase 2 — Terraform apply
# ---------------------------------------------------------------------------
section "PHASE 2 — TERRAFORM APPLY"

printf "Running terraform apply in %s ...\n" "$DEV_DIR"
cd "$DEV_DIR"

if ! terraform init -upgrade -input=false > /tmp/tf_init.log 2>&1; then
  echo "FATAL: terraform init failed. See /tmp/tf_init.log"
  cat /tmp/tf_init.log
  exit 1
fi
pass "terraform init succeeded"

if ! terraform apply -auto-approve -input=false > /tmp/tf_apply.log 2>&1; then
  echo "FATAL: terraform apply failed. See /tmp/tf_apply.log"
  tail -40 /tmp/tf_apply.log
  exit 1
fi
pass "terraform apply succeeded"

# ---------------------------------------------------------------------------
# Phase 3 — Read terraform outputs (ground truth)
# ---------------------------------------------------------------------------
section "PHASE 3 — TERRAFORM OUTPUTS"

TF_COGNITO_USER_POOL_ID=$(terraform output -raw cognito_user_pool_id)
TF_COGNITO_CLIENT_ID=$(terraform output -raw cognito_client_id)
TF_COGNITO_DOMAIN=$(terraform output -raw cognito_domain)
TF_COGNITO_AUTHORIZER_ID=$(terraform output -raw cognito_authorizer_id)
TF_API_GATEWAY_URL=$(terraform output -raw api_gateway_url)
TF_MEDIA_BASE_URL=$(terraform output -raw media_public_base_url)
TF_USER_MEDIA_BUCKET=$(terraform output -raw user_media_bucket)
TF_EVENT_MEDIA_BUCKET=$(terraform output -raw event_media_bucket)
TF_USER_MEDIA_URL_PATTERN=$(terraform output -raw user_media_url_pattern)
TF_EVENT_MEDIA_URL_PATTERN=$(terraform output -raw event_media_url_pattern)

assert_nonempty "cognito_user_pool_id output is non-empty" "$TF_COGNITO_USER_POOL_ID"
assert_nonempty "cognito_client_id output is non-empty" "$TF_COGNITO_CLIENT_ID"
assert_nonempty "cognito_domain output is non-empty" "$TF_COGNITO_DOMAIN"
assert_nonempty "cognito_authorizer_id output is non-empty" "$TF_COGNITO_AUTHORIZER_ID"
assert_nonempty "api_gateway_url output is non-empty" "$TF_API_GATEWAY_URL"
assert_nonempty "media_public_base_url output is non-empty" "$TF_MEDIA_BASE_URL"
assert_eq "user_media_bucket output matches expected name" "user-media" "$TF_USER_MEDIA_BUCKET"
assert_eq "event_media_bucket output matches expected name" "event-media" "$TF_EVENT_MEDIA_BUCKET"
assert_eq "media_public_base_url matches LocalStack endpoint" "http://localhost:4566" "$TF_MEDIA_BASE_URL"
assert_contains "user_media_url_pattern contains user-media bucket" "user-media" "$TF_USER_MEDIA_URL_PATTERN"
assert_contains "event_media_url_pattern contains event-media bucket" "event-media" "$TF_EVENT_MEDIA_URL_PATTERN"

printf "\n  Resolved outputs:\n"
printf "    cognito_user_pool_id   = %s\n" "$TF_COGNITO_USER_POOL_ID"
printf "    cognito_client_id      = %s\n" "$TF_COGNITO_CLIENT_ID"
printf "    cognito_domain         = %s\n" "$TF_COGNITO_DOMAIN"
printf "    api_gateway_url        = %s\n" "$TF_API_GATEWAY_URL"
printf "    media_public_base_url  = %s\n" "$TF_MEDIA_BASE_URL"

# Derive the host-accessible API Gateway base URL from the REST API ID.
# LocalStack exposes REST APIs at:
#   http://localhost:4566/restapis/{api_id}/{stage}/_user_request_/{path}
# The execute-api hostname only resolves inside Docker, not from the host.
_TF_REST_API_ID=$($AWS_CLI apigateway get-rest-apis 2>/dev/null \
  | python3 -c "
import sys,json
d=json.load(sys.stdin)
apis=d.get('items',[])
mvp=[a for a in apis if a.get('name')=='mvp-api']
print(mvp[0]['id'] if mvp else '')
" 2>/dev/null || echo "")
# Stage name is always 'api' (from Terraform variable)
API_BASE="http://localhost:4566/restapis/${_TF_REST_API_ID}/api/_user_request_"

# ---------------------------------------------------------------------------
# SECTION A — DYNAMODB RESOURCE EXISTENCE TESTS
# ---------------------------------------------------------------------------
section "SECTION A — DYNAMODB"

EXPECTED_TABLES=("Users" "SocialGraph" "Events" "Content" "Chat" "Notifications")

for TABLE in "${EXPECTED_TABLES[@]}"; do
  run_block "dynamodb_table_exists_${TABLE}"

  TABLE_DESC=$($AWS_CLI dynamodb describe-table --table-name "$TABLE" 2>/dev/null || echo "NOT_FOUND")

  assert_contains "Table ${TABLE} exists in LocalStack" "TableName" "$TABLE_DESC"

  # Billing mode
  BILLING=$(echo "$TABLE_DESC" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('Table',{}).get('BillingModeSummary',{}).get('BillingMode','PAY_PER_REQUEST'))" 2>/dev/null || echo "")
  # LocalStack may omit BillingModeSummary for PAY_PER_REQUEST; presence of table is sufficient
  # but we verify key schema explicitly.

  PK_ATTR=$(echo "$TABLE_DESC" | python3 -c "
import sys,json
d=json.load(sys.stdin)
ks=d.get('Table',{}).get('KeySchema',[])
pk=[x for x in ks if x['KeyType']=='HASH']
print(pk[0]['AttributeName'] if pk else '')
" 2>/dev/null || echo "")
  assert_eq "Table ${TABLE} partition key is PK" "PK" "$PK_ATTR"

  SK_ATTR=$(echo "$TABLE_DESC" | python3 -c "
import sys,json
d=json.load(sys.stdin)
ks=d.get('Table',{}).get('KeySchema',[])
sk=[x for x in ks if x['KeyType']=='RANGE']
print(sk[0]['AttributeName'] if sk else '')
" 2>/dev/null || echo "")
  assert_eq "Table ${TABLE} sort key is SK" "SK" "$SK_ATTR"
done

# Events table GSI
run_block "dynamodb_events_gsi"
EVENTS_DESC=$($AWS_CLI dynamodb describe-table --table-name Events 2>/dev/null)
GSI_NAME=$(echo "$EVENTS_DESC" | python3 -c "
import sys,json
d=json.load(sys.stdin)
gsi=d.get('Table',{}).get('GlobalSecondaryIndexes',[])
print(gsi[0]['IndexName'] if gsi else '')
" 2>/dev/null || echo "")
assert_eq "Events table has GSI named EventScopeStartIndex" "EventScopeStartIndex" "$GSI_NAME"

GSI_HASH=$(echo "$EVENTS_DESC" | python3 -c "
import sys,json
d=json.load(sys.stdin)
gsi=d.get('Table',{}).get('GlobalSecondaryIndexes',[])
if gsi:
  ks=gsi[0].get('KeySchema',[])
  hk=[x for x in ks if x['KeyType']=='HASH']
  print(hk[0]['AttributeName'] if hk else '')
" 2>/dev/null || echo "")
assert_eq "Events GSI hash key is event_scope" "event_scope" "$GSI_HASH"

GSI_RANGE=$(echo "$EVENTS_DESC" | python3 -c "
import sys,json
d=json.load(sys.stdin)
gsi=d.get('Table',{}).get('GlobalSecondaryIndexes',[])
if gsi:
  ks=gsi[0].get('KeySchema',[])
  sk=[x for x in ks if x['KeyType']=='RANGE']
  print(sk[0]['AttributeName'] if sk else '')
" 2>/dev/null || echo "")
assert_eq "Events GSI range key is start_time" "start_time" "$GSI_RANGE"

# ---------------------------------------------------------------------------
# SECTION B — DYNAMODB SEED DATA TESTS
# ---------------------------------------------------------------------------
section "SECTION B — DYNAMODB SEED DATA"

run_block "seed_user_alice_exists"
ALICE=$($AWS_CLI dynamodb get-item \
  --table-name Users \
  --key '{"PK":{"S":"USER#100"},"SK":{"S":"PROFILE"}}' \
  2>/dev/null)
assert_contains "Seeded user alice (USER#100) exists" "alice" "$ALICE"
ALICE_EMAIL=$(echo "$ALICE" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('Item',{}).get('email',{}).get('S',''))" 2>/dev/null || echo "")
assert_eq "User alice has correct email" "alice@test.com" "$ALICE_EMAIL"

run_block "seed_user_bob_exists"
BOB=$($AWS_CLI dynamodb get-item \
  --table-name Users \
  --key '{"PK":{"S":"USER#200"},"SK":{"S":"PROFILE"}}' \
  2>/dev/null)
assert_contains "Seeded user bob (USER#200) exists" "bob" "$BOB"

run_block "seed_test_user_exists"
TEST_USER=$($AWS_CLI dynamodb get-item \
  --table-name Users \
  --key '{"PK":{"S":"USER#999"},"SK":{"S":"PROFILE"}}' \
  2>/dev/null)
assert_contains "Seeded test user (USER#999) exists" "test.user" "$TEST_USER"
TEST_USER_EMAIL=$(echo "$TEST_USER" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('Item',{}).get('email',{}).get('S',''))" 2>/dev/null || echo "")
assert_eq "Test user has correct email test.user@example.com" "test.user@example.com" "$TEST_USER_EMAIL"

run_block "seed_event_987_metadata"
EVENT_987=$($AWS_CLI dynamodb get-item \
  --table-name Events \
  --key '{"PK":{"S":"EVENT#987"},"SK":{"S":"METADATA"}}' \
  2>/dev/null)
assert_contains "Seeded event 987 metadata exists" "Drinks tonight" "$EVENT_987"
EVENT_SCOPE=$(echo "$EVENT_987" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('Item',{}).get('event_scope',{}).get('S',''))" 2>/dev/null || echo "")
assert_eq "Event 987 scope is PERSONAL" "PERSONAL" "$EVENT_SCOPE"

run_block "seed_chat_321_metadata"
CHAT_321=$($AWS_CLI dynamodb get-item \
  --table-name Chat \
  --key '{"PK":{"S":"CHAT#321"},"SK":{"S":"METADATA"}}' \
  2>/dev/null)
assert_contains "Seeded chat 321 metadata exists" "CHAT#321" "$CHAT_321"

# ---------------------------------------------------------------------------
# SECTION C — S3 RESOURCE EXISTENCE AND CONFIGURATION TESTS
# ---------------------------------------------------------------------------
section "SECTION C — S3 BUCKETS"

run_block "s3_user_media_bucket_exists"
USER_BUCKET_LOC=$($AWS_CLI s3api get-bucket-location --bucket user-media 2>/dev/null || echo "NOT_FOUND")
assert_contains "S3 bucket user-media exists" "LocationConstraint" "$USER_BUCKET_LOC"

run_block "s3_event_media_bucket_exists"
EVENT_BUCKET_LOC=$($AWS_CLI s3api get-bucket-location --bucket event-media 2>/dev/null || echo "NOT_FOUND")
assert_contains "S3 bucket event-media exists" "LocationConstraint" "$EVENT_BUCKET_LOC"

run_block "s3_user_media_cors_config"
USER_CORS=$($AWS_CLI s3api get-bucket-cors --bucket user-media 2>/dev/null || echo "NOT_FOUND")
assert_contains "user-media CORS allows GET" "GET" "$USER_CORS"
assert_contains "user-media CORS allows PUT" "PUT" "$USER_CORS"
assert_contains "user-media CORS allows HEAD" "HEAD" "$USER_CORS"
assert_contains "user-media CORS exposes ETag header" "ETag" "$USER_CORS"

run_block "s3_event_media_cors_config"
EVENT_CORS=$($AWS_CLI s3api get-bucket-cors --bucket event-media 2>/dev/null || echo "NOT_FOUND")
assert_contains "event-media CORS allows GET" "GET" "$EVENT_CORS"
assert_contains "event-media CORS allows PUT" "PUT" "$EVENT_CORS"
assert_contains "event-media CORS exposes ETag header" "ETag" "$EVENT_CORS"

run_block "s3_user_media_public_read_policy"
USER_POLICY=$($AWS_CLI s3api get-bucket-policy --bucket user-media 2>/dev/null || echo "NOT_FOUND")
assert_contains "user-media has public read policy with s3:GetObject" "GetObject" "$USER_POLICY"

run_block "s3_event_media_public_read_policy"
EVENT_POLICY=$($AWS_CLI s3api get-bucket-policy --bucket event-media 2>/dev/null || echo "NOT_FOUND")
assert_contains "event-media has public read policy with s3:GetObject" "GetObject" "$EVENT_POLICY"

run_block "s3_seeded_objects_exist_and_publicly_readable"
# Seeded by seed.sh: user-media/100/photo1.jpg, event-media/987/photo1.jpg
HTTP_STATUS_USER_MEDIA=$(curl -s -o /dev/null -w "%{http_code}" "${LS_ENDPOINT}/user-media/100/photo1.jpg")
assert_eq "Seeded user-media/100/photo1.jpg is publicly readable (HTTP 200)" "200" "$HTTP_STATUS_USER_MEDIA"

HTTP_STATUS_EVENT_MEDIA=$(curl -s -o /dev/null -w "%{http_code}" "${LS_ENDPOINT}/event-media/987/photo1.jpg")
assert_eq "Seeded event-media/987/photo1.jpg is publicly readable (HTTP 200)" "200" "$HTTP_STATUS_EVENT_MEDIA"

# ---------------------------------------------------------------------------
# SECTION D — COGNITO RESOURCE TESTS
# ---------------------------------------------------------------------------
section "SECTION D — COGNITO"

run_block "cognito_user_pool_exists"
POOL_DESC=$($AWS_CLI cognito-idp describe-user-pool --user-pool-id "$TF_COGNITO_USER_POOL_ID" 2>/dev/null || echo "NOT_FOUND")
assert_contains "Cognito user pool ${TF_COGNITO_USER_POOL_ID} exists" "mvp-users-pool" "$POOL_DESC"

POOL_NAME=$(echo "$POOL_DESC" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('UserPool',{}).get('Name',''))" 2>/dev/null || echo "")
assert_eq "Cognito user pool name is mvp-users-pool" "mvp-users-pool" "$POOL_NAME"

MFA_CONFIG=$(echo "$POOL_DESC" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('UserPool',{}).get('MfaConfiguration',''))" 2>/dev/null || echo "")
assert_eq "Cognito MFA configuration is OPTIONAL" "OPTIONAL" "$MFA_CONFIG"

run_block "cognito_client_exists_and_auth_flows"
CLIENT_DESC=$($AWS_CLI cognito-idp describe-user-pool-client \
  --user-pool-id "$TF_COGNITO_USER_POOL_ID" \
  --client-id "$TF_COGNITO_CLIENT_ID" 2>/dev/null || echo "NOT_FOUND")
assert_contains "Cognito app client ${TF_COGNITO_CLIENT_ID} exists" "mvp-users-client" "$CLIENT_DESC"

# Verify auth flows
for FLOW in "ALLOW_USER_PASSWORD_AUTH" "ALLOW_REFRESH_TOKEN_AUTH" "ALLOW_USER_SRP_AUTH"; do
  assert_contains "Cognito client has auth flow ${FLOW}" "$FLOW" "$CLIENT_DESC"
done

# Token validity
ACCESS_TTL=$(echo "$CLIENT_DESC" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('UserPoolClient',{}).get('AccessTokenValidity',''))" 2>/dev/null || echo "")
assert_eq "Cognito access token validity is 1 hour" "1" "$ACCESS_TTL"

REFRESH_TTL=$(echo "$CLIENT_DESC" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('UserPoolClient',{}).get('RefreshTokenValidity',''))" 2>/dev/null || echo "")
assert_eq "Cognito refresh token validity is 30 days" "30" "$REFRESH_TTL"

run_block "cognito_test_user_seeded"
TEST_USER_COGNITO=$($AWS_CLI cognito-idp admin-get-user \
  --user-pool-id "$TF_COGNITO_USER_POOL_ID" \
  --username "test.user@example.com" 2>/dev/null || echo "NOT_FOUND")
assert_contains "Cognito test user test.user@example.com exists" "test.user@example.com" "$TEST_USER_COGNITO"

USER_STATUS=$(echo "$TEST_USER_COGNITO" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('UserStatus',''))" 2>/dev/null || echo "")
assert_eq "Cognito test user status is CONFIRMED" "CONFIRMED" "$USER_STATUS"

# ---------------------------------------------------------------------------
# SECTION E — ECS RESOURCE TESTS
# ---------------------------------------------------------------------------
section "SECTION E — ECS"

run_block "ecs_cluster_exists"
CLUSTER_DESC=$($AWS_CLI ecs describe-clusters --clusters dev-local-cluster 2>/dev/null || echo "NOT_FOUND")
assert_contains "ECS cluster dev-local-cluster exists" "dev-local-cluster" "$CLUSTER_DESC"

SERVICES_MAP=(
  "user:3001"
  "feed:3002"
  "newsletter:3003"
  "event:3004"
  "chat:3005"
)

for SVC_PORT in "${SERVICES_MAP[@]}"; do
  SVC_NAME="${SVC_PORT%%:*}"
  SVC_PORT_NUM="${SVC_PORT##*:}"

  run_block "ecs_service_${SVC_NAME}"

  SVC_DESC=$($AWS_CLI ecs describe-services \
    --cluster dev-local-cluster \
    --services "$SVC_NAME" 2>/dev/null || echo "NOT_FOUND")
  assert_contains "ECS service ${SVC_NAME} exists in cluster" "$SVC_NAME" "$SVC_DESC"

  DESIRED=$(echo "$SVC_DESC" | python3 -c "
import sys,json
d=json.load(sys.stdin)
svcs=d.get('services',[])
print(svcs[0].get('desiredCount','') if svcs else '')
" 2>/dev/null || echo "")
  assert_eq "ECS service ${SVC_NAME} desired count is 1" "1" "$DESIRED"

  # Task definition - verify CPU and memory from module README contract (256 CPU / 512 MB)
  TASK_DEF_ARN=$(echo "$SVC_DESC" | python3 -c "
import sys,json
d=json.load(sys.stdin)
svcs=d.get('services',[])
print(svcs[0].get('taskDefinition','') if svcs else '')
" 2>/dev/null || echo "")

  if [[ -n "$TASK_DEF_ARN" ]]; then
    TASK_DEF=$($AWS_CLI ecs describe-task-definition --task-definition "$TASK_DEF_ARN" 2>/dev/null || echo "NOT_FOUND")
    CPU=$(echo "$TASK_DEF" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('taskDefinition',{}).get('cpu',''))" 2>/dev/null || echo "")
    assert_eq "ECS task definition ${SVC_NAME} CPU is 256" "256" "$CPU"
    MEMORY=$(echo "$TASK_DEF" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('taskDefinition',{}).get('memory',''))" 2>/dev/null || echo "")
    assert_eq "ECS task definition ${SVC_NAME} memory is 512" "512" "$MEMORY"
  fi
done

# ---------------------------------------------------------------------------
# SECTION F — ECS TASK DEFINITION ENV VAR ALIGNMENT TESTS
# ---------------------------------------------------------------------------
section "SECTION F — ECS TASK ENV VAR ALIGNMENT"

_get_env_var() {
  local service="$1"
  local var_name="$2"
  local task_def_json="$3"
  echo "$task_def_json" | python3 -c "
import sys,json
d=json.load(sys.stdin)
containers=d.get('taskDefinition',{}).get('containerDefinitions',[])
if containers:
  env_list=containers[0].get('environment',[])
  for e in env_list:
    if e['name']=='${var_name}':
      print(e['value'])
      break
" 2>/dev/null || echo ""
}

for SVC_PORT in "${SERVICES_MAP[@]}"; do
  SVC_NAME="${SVC_PORT%%:*}"
  SVC_PORT_NUM="${SVC_PORT##*:}"

  run_block "ecs_env_vars_${SVC_NAME}"

  SVC_TASK_ARN=$($AWS_CLI ecs describe-services \
    --cluster dev-local-cluster \
    --services "$SVC_NAME" 2>/dev/null \
    | python3 -c "import sys,json; d=json.load(sys.stdin); svcs=d.get('services',[]); print(svcs[0].get('taskDefinition','') if svcs else '')" 2>/dev/null || echo "")

  if [[ -z "$SVC_TASK_ARN" ]]; then
    fail "ECS service ${SVC_NAME} task definition is resolvable" "<arn>" "<empty>"
    continue
  fi

  TASK_JSON=$($AWS_CLI ecs describe-task-definition --task-definition "$SVC_TASK_ARN" 2>/dev/null || echo "{}")

  DYNAMODB_EP=$(_get_env_var "$SVC_NAME" "DYNAMODB_ENDPOINT" "$TASK_JSON")
  assert_eq "${SVC_NAME} DYNAMODB_ENDPOINT is http://host.docker.internal:4566" \
    "http://host.docker.internal:4566" "$DYNAMODB_EP"

  AWS_REGION_VAL=$(_get_env_var "$SVC_NAME" "AWS_REGION" "$TASK_JSON")
  assert_eq "${SVC_NAME} AWS_REGION is eu-west-3" "eu-west-3" "$AWS_REGION_VAL"

  SERVICE_PORT_VAL=$(_get_env_var "$SVC_NAME" "SERVICE_PORT" "$TASK_JSON")
  assert_eq "${SVC_NAME} SERVICE_PORT matches expected port ${SVC_PORT_NUM}" "$SVC_PORT_NUM" "$SERVICE_PORT_VAL"
done

# Verify service-specific table name env vars
run_block "ecs_env_specific_table_wiring"

USER_TASK_ARN=$($AWS_CLI ecs describe-services --cluster dev-local-cluster --services user 2>/dev/null \
  | python3 -c "import sys,json; d=json.load(sys.stdin); svcs=d.get('services',[]); print(svcs[0].get('taskDefinition','') if svcs else '')" 2>/dev/null || echo "")
if [[ -n "$USER_TASK_ARN" ]]; then
  USER_TASK_JSON=$($AWS_CLI ecs describe-task-definition --task-definition "$USER_TASK_ARN" 2>/dev/null || echo "{}")
  assert_eq "user service USERS_TABLE is Users" "Users" "$(_get_env_var user USERS_TABLE "$USER_TASK_JSON")"
  assert_eq "user service USER_MEDIA_BUCKET is user-media" "user-media" "$(_get_env_var user USER_MEDIA_BUCKET "$USER_TASK_JSON")"
  assert_eq "user service MEDIA_PUBLIC_BASE_URL is http://localhost:4566" "http://localhost:4566" "$(_get_env_var user MEDIA_PUBLIC_BASE_URL "$USER_TASK_JSON")"
  assert_eq "user service S3_ENDPOINT is http://host.docker.internal:4566" "http://host.docker.internal:4566" "$(_get_env_var user S3_ENDPOINT "$USER_TASK_JSON")"
fi

FEED_TASK_ARN=$($AWS_CLI ecs describe-services --cluster dev-local-cluster --services feed 2>/dev/null \
  | python3 -c "import sys,json; d=json.load(sys.stdin); svcs=d.get('services',[]); print(svcs[0].get('taskDefinition','') if svcs else '')" 2>/dev/null || echo "")
if [[ -n "$FEED_TASK_ARN" ]]; then
  FEED_TASK_JSON=$($AWS_CLI ecs describe-task-definition --task-definition "$FEED_TASK_ARN" 2>/dev/null || echo "{}")
  assert_eq "feed service USERS_TABLE is Users" "Users" "$(_get_env_var feed USERS_TABLE "$FEED_TASK_JSON")"
  assert_eq "feed service CONTENT_TABLE is Content" "Content" "$(_get_env_var feed CONTENT_TABLE "$FEED_TASK_JSON")"
fi

EVENT_TASK_ARN=$($AWS_CLI ecs describe-services --cluster dev-local-cluster --services event 2>/dev/null \
  | python3 -c "import sys,json; d=json.load(sys.stdin); svcs=d.get('services',[]); print(svcs[0].get('taskDefinition','') if svcs else '')" 2>/dev/null || echo "")
if [[ -n "$EVENT_TASK_ARN" ]]; then
  EVENT_TASK_JSON=$($AWS_CLI ecs describe-task-definition --task-definition "$EVENT_TASK_ARN" 2>/dev/null || echo "{}")
  assert_eq "event service EVENTS_TABLE is Events" "Events" "$(_get_env_var event EVENTS_TABLE "$EVENT_TASK_JSON")"
  assert_eq "event service EVENT_MEDIA_BUCKET is event-media" "event-media" "$(_get_env_var event EVENT_MEDIA_BUCKET "$EVENT_TASK_JSON")"
fi

CHAT_TASK_ARN=$($AWS_CLI ecs describe-services --cluster dev-local-cluster --services chat 2>/dev/null \
  | python3 -c "import sys,json; d=json.load(sys.stdin); svcs=d.get('services',[]); print(svcs[0].get('taskDefinition','') if svcs else '')" 2>/dev/null || echo "")
if [[ -n "$CHAT_TASK_ARN" ]]; then
  CHAT_TASK_JSON=$($AWS_CLI ecs describe-task-definition --task-definition "$CHAT_TASK_ARN" 2>/dev/null || echo "{}")
  assert_eq "chat service CHAT_TABLE is Chat" "Chat" "$(_get_env_var chat CHAT_TABLE "$CHAT_TASK_JSON")"
fi

# ---------------------------------------------------------------------------
# SECTION G — API GATEWAY RESOURCE TESTS
# ---------------------------------------------------------------------------
section "SECTION G — API GATEWAY"

run_block "apigateway_rest_api_exists"
REST_API_ID="${_TF_REST_API_ID}"
assert_nonempty "API Gateway REST API mvp-api exists" "$REST_API_ID"

run_block "apigateway_stage_api_exists"
STAGES=$($AWS_CLI apigateway get-stages --rest-api-id "$REST_API_ID" 2>/dev/null || echo "NOT_FOUND")
assert_contains "API Gateway stage 'api' exists" "\"api\"" "$STAGES"

run_block "apigateway_cognito_authorizer_exists"
AUTHORIZERS=$($AWS_CLI apigateway get-authorizers --rest-api-id "$REST_API_ID" 2>/dev/null || echo "NOT_FOUND")
assert_contains "Cognito authorizer of type COGNITO_USER_POOLS exists" "COGNITO_USER_POOLS" "$AUTHORIZERS"
assert_contains "Cognito authorizer identity source is Authorization header" "Authorization" "$AUTHORIZERS"

# Verify route count — from apigateway.tf locals:
# user: 5 endpoints x 1 method each = 5
# feed: 4 endpoints = 4
# newsletter: 3 = 3
# event: 3 = 3
# chat: 2 = 2
# Total = 17 routes
run_block "apigateway_route_count"
RESOURCES=$($AWS_CLI apigateway get-resources --rest-api-id "$REST_API_ID" 2>/dev/null || echo "NOT_FOUND")
RESOURCE_COUNT=$(echo "$RESOURCES" | python3 -c "import sys,json; d=json.load(sys.stdin); print(len(d.get('items',[])))" 2>/dev/null || echo "0")
# Count must be >= 17 (leaf resources) + parent resources + root
# We verify > 15 as a lower bound
if [[ "$RESOURCE_COUNT" -ge 15 ]]; then
  pass "API Gateway has sufficient resources (>= 15, got ${RESOURCE_COUNT})"
else
  fail "API Gateway has sufficient resources (>= 15)" ">=15" "$RESOURCE_COUNT"
fi

# ---------------------------------------------------------------------------
# SECTION H — COGNITO AUTH — OBTAIN JWT FOR INTEGRATION TESTS
# ---------------------------------------------------------------------------
section "SECTION H — COGNITO AUTH TOKEN ACQUISITION"

run_block "cognito_auth_user_password_flow"
AUTH_JSON=$(curl -s -X POST "${LS_ENDPOINT}" \
  -H "Content-Type: application/x-amz-json-1.1" \
  -H "X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth" \
  -d "{\"AuthFlow\":\"USER_PASSWORD_AUTH\",\"ClientId\":\"${TF_COGNITO_CLIENT_ID}\",\"AuthParameters\":{\"USERNAME\":\"test.user@example.com\",\"PASSWORD\":\"TestPass123A\"}}")

ACCESS_TOKEN=$(echo "$AUTH_JSON" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('AuthenticationResult',{}).get('AccessToken',''))" 2>/dev/null || echo "")
ID_TOKEN=$(echo "$AUTH_JSON" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('AuthenticationResult',{}).get('IdToken',''))" 2>/dev/null || echo "")
REFRESH_TOKEN=$(echo "$AUTH_JSON" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('AuthenticationResult',{}).get('RefreshToken',''))" 2>/dev/null || echo "")
TOKEN_TYPE=$(echo "$AUTH_JSON" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('AuthenticationResult',{}).get('TokenType',''))" 2>/dev/null || echo "")

assert_nonempty "Cognito InitiateAuth returns AccessToken" "$ACCESS_TOKEN"
assert_nonempty "Cognito InitiateAuth returns IdToken" "$ID_TOKEN"
assert_nonempty "Cognito InitiateAuth returns RefreshToken" "$REFRESH_TOKEN"
assert_eq "Cognito TokenType is Bearer" "Bearer" "$TOKEN_TYPE"

run_block "cognito_refresh_token_flow"
if [[ -n "$REFRESH_TOKEN" ]]; then
  REFRESH_JSON=$(curl -s -X POST "${LS_ENDPOINT}" \
    -H "Content-Type: application/x-amz-json-1.1" \
    -H "X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth" \
    -d "{\"AuthFlow\":\"REFRESH_TOKEN_AUTH\",\"ClientId\":\"${TF_COGNITO_CLIENT_ID}\",\"AuthParameters\":{\"REFRESH_TOKEN\":\"${REFRESH_TOKEN}\"}}")
  NEW_ACCESS=$(echo "$REFRESH_JSON" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('AuthenticationResult',{}).get('AccessToken',''))" 2>/dev/null || echo "")
  assert_nonempty "REFRESH_TOKEN_AUTH flow returns new AccessToken" "$NEW_ACCESS"
fi

# Use ID token for API Gateway calls (as documented in cognito README section 5.4)
AUTH_HEADER="Authorization: Bearer ${ID_TOKEN}"

# ---------------------------------------------------------------------------
# SECTION I — API GATEWAY AUTH GUARD TESTS (Negative tests)
# ---------------------------------------------------------------------------
section "SECTION I — API GATEWAY AUTH GUARD (NEGATIVE)"

PROTECTED_ROUTES=(
  "GET:${API_BASE}/user/profile?user_id=100"
  "GET:${API_BASE}/user/search?username=alice"
  "POST:${API_BASE}/user/social"
  "GET:${API_BASE}/feed/main?user_id=100"
  "GET:${API_BASE}/feed/search?username=alice"
  "POST:${API_BASE}/feed/like"
  "POST:${API_BASE}/feed/comment"
  "GET:${API_BASE}/newsletter/daily?user_id=100"
  "POST:${API_BASE}/newsletter/select-friends"
  "GET:${API_BASE}/newsletter/settings?user_id=100"
  "POST:${API_BASE}/event/create"
  "GET:${API_BASE}/event/details?event_id=987"
  "POST:${API_BASE}/chat/send"
  "GET:${API_BASE}/chat/history?chat_id=321"
)

for METHOD_URL in "${PROTECTED_ROUTES[@]}"; do
  METHOD="${METHOD_URL%%:*}"
  URL="${METHOD_URL#*:}"
  SHORT_PATH=$(echo "$URL" | sed 's|.*localstack.cloud:[0-9]*/api||')

  run_block "auth_guard_no_token_${METHOD}_${SHORT_PATH// /_}"

  if [[ "$METHOD" == "GET" ]]; then
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X GET "$URL" || echo "000")
  else
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$URL" \
      -H "Content-Type: application/json" -d '{}' || echo "000")
  fi
  # API Gateway returns 401 for missing token on Cognito-protected routes
  assert_eq "Protected route ${METHOD} ${SHORT_PATH} returns 401 without Bearer token" "401" "$STATUS"
done

# ---------------------------------------------------------------------------
# SECTION J — PUBLIC ROUTES (No-auth required)
# ---------------------------------------------------------------------------
section "SECTION J — PUBLIC ROUTES (NO AUTH)"

run_block "public_route_user_register_post"
# POST /user/register is public - should NOT return 401
REG_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
  -X POST "${API_BASE}/user/register" \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "test-pub-check",
    "username": "pubcheck",
    "email": "pubcheck@test.com",
    "location_lat": 47.3769,
    "location_lon": 8.5417,
    "event_discovery_radius_km": 20,
    "account_type": "USER",
    "profile_picture_url": "http://localhost:4566/user-media/test-pub-check/avatar.jpg",
    "phone": "+41 000-000-0001"
  }')
# Should be 200 (success) or 4xx from service logic — but NOT 401 (auth gate)
if [[ "$REG_STATUS" != "401" ]]; then
  pass "POST /user/register is public route (not blocked by auth gate, status=${REG_STATUS})"
else
  fail "POST /user/register is a public route (must not return 401)" "not 401" "$REG_STATUS"
fi

run_block "public_route_user_media_profile_upload_url_post"
UPLOAD_URL_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
  -X POST "${API_BASE}/user/media/profile-upload-url" \
  -H "Content-Type: application/json" \
  -d '{"user_id":"100","file_name":"avatar.jpg","content_type":"image/jpeg"}')
if [[ "$UPLOAD_URL_STATUS" != "401" ]]; then
  pass "POST /user/media/profile-upload-url is public route (not blocked by auth gate, status=${UPLOAD_URL_STATUS})"
else
  fail "POST /user/media/profile-upload-url is a public route (must not return 401)" "not 401" "$UPLOAD_URL_STATUS"
fi

# ---------------------------------------------------------------------------
# SECTION K — API GATEWAY <-> MICROSERVICE INTEGRATION TESTS
# (Authenticated routes — require JWT from Section H)
# ---------------------------------------------------------------------------
section "SECTION K — API GATEWAY <-> MICROSERVICE INTEGRATION"

if [[ -z "$ID_TOKEN" ]]; then
  echo "  WARN: No ID token available — skipping authenticated integration tests"
else

  # --- USER SERVICE ---
  run_block "integration_user_register"
  REG_RESP=$(curl -s -w "\n%{http_code}" \
    -X POST "${API_BASE}/user/register" \
    -H "Content-Type: application/json" \
    -d '{
      "user_id": "777",
      "username": "testintegration",
      "email": "testintegration@test.com",
      "location_lat": 47.3769,
      "location_lon": 8.5417,
      "event_discovery_radius_km": 25,
      "account_type": "USER",
      "profile_picture_url": "http://localhost:4566/user-media/777/avatar.jpg",
      "phone": "+41 111-222-3333"
    }')
  REG_BODY=$(echo "$REG_RESP" | sed '$d')
  REG_STATUS=$(echo "$REG_RESP" | tail -n 1)
  assert_eq "POST /user/register returns 200" "200" "$REG_STATUS"

  # Verify DynamoDB was written
  USER_777=$($AWS_CLI dynamodb get-item \
    --table-name Users \
    --key '{"PK":{"S":"USER#777"},"SK":{"S":"PROFILE"}}' 2>/dev/null || echo "")
  assert_contains "POST /user/register wrote USER#777 to DynamoDB Users table" "testintegration" "$USER_777"

  run_block "integration_user_profile_get"
  PROFILE_RESP=$(curl -s -w "\n%{http_code}" \
    -H "$AUTH_HEADER" \
    "${API_BASE}/user/profile?user_id=100")
  PROFILE_BODY=$(echo "$PROFILE_RESP" | sed '$d')
  PROFILE_STATUS=$(echo "$PROFILE_RESP" | tail -n 1)
  assert_eq "GET /user/profile?user_id=100 returns 200" "200" "$PROFILE_STATUS"
  assert_contains "GET /user/profile response contains username alice" "alice" "$PROFILE_BODY"

  run_block "integration_user_search"
  SEARCH_RESP=$(curl -s -w "\n%{http_code}" \
    -H "$AUTH_HEADER" \
    "${API_BASE}/user/search?username=alice")
  SEARCH_BODY=$(echo "$SEARCH_RESP" | sed '$d')
  SEARCH_STATUS=$(echo "$SEARCH_RESP" | tail -n 1)
  assert_eq "GET /user/search?username=alice returns 200" "200" "$SEARCH_STATUS"
  assert_contains "GET /user/search response contains alice" "alice" "$SEARCH_BODY"

  run_block "integration_user_social_create_friendship"
  SOCIAL_RESP=$(curl -s -w "\n%{http_code}" \
    -X POST "${API_BASE}/user/social" \
    -H "$AUTH_HEADER" \
    -H "Content-Type: application/json" \
    -d '{"action":"create","user_id":"100","friend_id":"200","status":"PENDING"}')
  SOCIAL_BODY=$(echo "$SOCIAL_RESP" | sed '$d')
  SOCIAL_STATUS=$(echo "$SOCIAL_RESP" | tail -n 1)
  assert_eq "POST /user/social create returns 200" "200" "$SOCIAL_STATUS"

  # Verify friendship written to SocialGraph
  FRIENDSHIP=$($AWS_CLI dynamodb get-item \
    --table-name SocialGraph \
    --key '{"PK":{"S":"USER#100"},"SK":{"S":"FRIEND#200"}}' 2>/dev/null || echo "")
  assert_contains "POST /user/social wrote friendship USER#100 FRIEND#200 to SocialGraph" "USER#100" "$FRIENDSHIP"

  run_block "integration_user_media_profile_upload_url"
  MEDIA_UPLOAD_RESP=$(curl -s -w "\n%{http_code}" \
    -X POST "${API_BASE}/user/media/profile-upload-url" \
    -H "Content-Type: application/json" \
    -d '{"user_id":"100","file_name":"avatar.jpg","content_type":"image/jpeg"}')
  MEDIA_UPLOAD_BODY=$(echo "$MEDIA_UPLOAD_RESP" | sed '$d')
  MEDIA_UPLOAD_STATUS=$(echo "$MEDIA_UPLOAD_RESP" | tail -n 1)
  assert_eq "POST /user/media/profile-upload-url returns 200" "200" "$MEDIA_UPLOAD_STATUS"
  assert_contains "profile-upload-url response contains upload_url" "upload_url" "$MEDIA_UPLOAD_BODY"
  assert_contains "profile-upload-url response contains public_url" "public_url" "$MEDIA_UPLOAD_BODY"
  assert_contains "profile-upload-url response bucket is user-media" "user-media" "$MEDIA_UPLOAD_BODY"
  assert_contains "profile-upload-url response object_key pattern is user_id/filename" "100/avatar.jpg" "$MEDIA_UPLOAD_BODY"

  # Extract and test presigned PUT URL
  PRESIGNED_PUT_URL=$(echo "$MEDIA_UPLOAD_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('upload_url',''))" 2>/dev/null || echo "")
  if [[ -n "$PRESIGNED_PUT_URL" ]]; then
    PUT_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
      -X PUT "$PRESIGNED_PUT_URL" \
      -H "Content-Type: image/jpeg" \
      --data-binary "fake-image-bytes")
    assert_eq "Presigned PUT URL for user-media is usable (HTTP 200)" "200" "$PUT_STATUS"
  fi

  # --- FEED SERVICE ---
  run_block "integration_feed_main"
  FEED_RESP=$(curl -s -w "\n%{http_code}" \
    -H "$AUTH_HEADER" \
    "${API_BASE}/feed/main?user_id=100")
  FEED_BODY=$(echo "$FEED_RESP" | sed '$d')
  FEED_STATUS=$(echo "$FEED_RESP" | tail -n 1)
  assert_eq "GET /feed/main?user_id=100 returns 200" "200" "$FEED_STATUS"

  run_block "integration_feed_search"
  FEED_SEARCH_RESP=$(curl -s -w "\n%{http_code}" \
    -H "$AUTH_HEADER" \
    "${API_BASE}/feed/search?username=alice")
  FEED_SEARCH_BODY=$(echo "$FEED_SEARCH_RESP" | sed '$d')
  FEED_SEARCH_STATUS=$(echo "$FEED_SEARCH_RESP" | tail -n 1)
  assert_eq "GET /feed/search?username=alice returns 200" "200" "$FEED_SEARCH_STATUS"

  run_block "integration_feed_like"
  LIKE_RESP=$(curl -s -w "\n%{http_code}" \
    -X POST "${API_BASE}/feed/like" \
    -H "$AUTH_HEADER" \
    -H "Content-Type: application/json" \
    -d '{"content_id":"CONTENT#test-like","user_id":"100"}')
  LIKE_STATUS=$(echo "$LIKE_RESP" | tail -n 1)
  assert_eq "POST /feed/like returns 200" "200" "$LIKE_STATUS"

  run_block "integration_feed_comment"
  COMMENT_RESP=$(curl -s -w "\n%{http_code}" \
    -X POST "${API_BASE}/feed/comment" \
    -H "$AUTH_HEADER" \
    -H "Content-Type: application/json" \
    -d '{"content_id":"CONTENT#test-comment","user_id":"100","text":"Great post!"}')
  COMMENT_STATUS=$(echo "$COMMENT_RESP" | tail -n 1)
  assert_eq "POST /feed/comment returns 200" "200" "$COMMENT_STATUS"

  # --- NEWSLETTER SERVICE ---
  run_block "integration_newsletter_daily"
  NEWSLETTER_RESP=$(curl -s -w "\n%{http_code}" \
    -H "$AUTH_HEADER" \
    "${API_BASE}/newsletter/daily?user_id=100")
  NEWSLETTER_BODY=$(echo "$NEWSLETTER_RESP" | sed '$d')
  NEWSLETTER_STATUS=$(echo "$NEWSLETTER_RESP" | tail -n 1)
  assert_eq "GET /newsletter/daily?user_id=100 returns 200" "200" "$NEWSLETTER_STATUS"

  run_block "integration_newsletter_settings"
  SETTINGS_RESP=$(curl -s -w "\n%{http_code}" \
    -H "$AUTH_HEADER" \
    "${API_BASE}/newsletter/settings?user_id=100")
  SETTINGS_STATUS=$(echo "$SETTINGS_RESP" | tail -n 1)
  assert_eq "GET /newsletter/settings?user_id=100 returns 200" "200" "$SETTINGS_STATUS"

  run_block "integration_newsletter_select_friends"
  SEL_FRIENDS_RESP=$(curl -s -w "\n%{http_code}" \
    -X POST "${API_BASE}/newsletter/select-friends" \
    -H "$AUTH_HEADER" \
    -H "Content-Type: application/json" \
    -d '{"user_id":"100","friend_ids":["200"]}')
  SEL_FRIENDS_STATUS=$(echo "$SEL_FRIENDS_RESP" | tail -n 1)
  assert_eq "POST /newsletter/select-friends returns 200" "200" "$SEL_FRIENDS_STATUS"

  # --- EVENT SERVICE ---
  run_block "integration_event_create"
  EVENT_CREATE_RESP=$(curl -s -w "\n%{http_code}" \
    -X POST "${API_BASE}/event/create" \
    -H "$AUTH_HEADER" \
    -H "Content-Type: application/json" \
    -d '{"event_id":"int-test-event-001","scope":"PERSONAL","start_time":"2026-04-01T18:00:00Z"}')
  EVENT_CREATE_BODY=$(echo "$EVENT_CREATE_RESP" | sed '$d')
  EVENT_CREATE_STATUS=$(echo "$EVENT_CREATE_RESP" | tail -n 1)
  assert_eq "POST /event/create returns 200" "200" "$EVENT_CREATE_STATUS"

  # Verify event was written to DynamoDB
  EVENT_ITEM=$($AWS_CLI dynamodb get-item \
    --table-name Events \
    --key '{"PK":{"S":"EVENT#int-test-event-001"},"SK":{"S":"METADATA"}}' 2>/dev/null || echo "")
  assert_contains "POST /event/create wrote EVENT#int-test-event-001 to DynamoDB Events table" "int-test-event-001" "$EVENT_ITEM"

  run_block "integration_event_details"
  EVENT_DETAILS_RESP=$(curl -s -w "\n%{http_code}" \
    -H "$AUTH_HEADER" \
    "${API_BASE}/event/details?event_id=987")
  EVENT_DETAILS_BODY=$(echo "$EVENT_DETAILS_RESP" | sed '$d')
  EVENT_DETAILS_STATUS=$(echo "$EVENT_DETAILS_RESP" | tail -n 1)
  assert_eq "GET /event/details?event_id=987 returns 200" "200" "$EVENT_DETAILS_STATUS"
  assert_contains "GET /event/details response contains seeded event title" "Drinks tonight" "$EVENT_DETAILS_BODY"

  # --- CHAT SERVICE ---
  run_block "integration_chat_send"
  CHAT_SEND_RESP=$(curl -s -w "\n%{http_code}" \
    -X POST "${API_BASE}/chat/send" \
    -H "$AUTH_HEADER" \
    -H "Content-Type: application/json" \
    -d '{"chat_id":"321","sender":"100","text":"Integration test message"}')
  CHAT_SEND_BODY=$(echo "$CHAT_SEND_RESP" | sed '$d')
  CHAT_SEND_STATUS=$(echo "$CHAT_SEND_RESP" | tail -n 1)
  assert_eq "POST /chat/send returns 200" "200" "$CHAT_SEND_STATUS"

  run_block "integration_chat_history"
  CHAT_HIST_RESP=$(curl -s -w "\n%{http_code}" \
    -H "$AUTH_HEADER" \
    "${API_BASE}/chat/history?chat_id=321")
  CHAT_HIST_BODY=$(echo "$CHAT_HIST_RESP" | sed '$d')
  CHAT_HIST_STATUS=$(echo "$CHAT_HIST_RESP" | tail -n 1)
  assert_eq "GET /chat/history?chat_id=321 returns 200" "200" "$CHAT_HIST_STATUS"
  # Seeded message should be in the history
  assert_contains "GET /chat/history response contains seeded message payload" "encrypted_blob_here" "$CHAT_HIST_BODY"

fi  # end authenticated block

# ---------------------------------------------------------------------------
# SECTION L — END-TO-END: MEDIA UPLOAD FLOW
# (user service -> S3 presign -> public URL readable)
# ---------------------------------------------------------------------------
section "SECTION L — E2E: MEDIA UPLOAD FLOW"

run_block "e2e_user_media_upload_flow"

# Step 1: Get presigned upload URL (public route)
E2E_UPLOAD_RESP=$(curl -s \
  -X POST "${API_BASE}/user/media/profile-upload-url" \
  -H "Content-Type: application/json" \
  -d '{"user_id":"e2e-100","file_name":"e2e-test.jpg","content_type":"image/jpeg"}')

E2E_UPLOAD_URL=$(echo "$E2E_UPLOAD_RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('upload_url',''))" 2>/dev/null || echo "")
E2E_PUBLIC_URL=$(echo "$E2E_UPLOAD_RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('public_url',''))" 2>/dev/null || echo "")
E2E_BUCKET=$(echo "$E2E_UPLOAD_RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('bucket',''))" 2>/dev/null || echo "")
E2E_OBJECT_KEY=$(echo "$E2E_UPLOAD_RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('object_key',''))" 2>/dev/null || echo "")
E2E_EXPIRES=$(echo "$E2E_UPLOAD_RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('expires_in_seconds',''))" 2>/dev/null || echo "")

assert_nonempty "E2E: profile-upload-url returns upload_url" "$E2E_UPLOAD_URL"
assert_eq "E2E: profile-upload-url returns bucket=user-media" "user-media" "$E2E_BUCKET"
assert_eq "E2E: profile-upload-url returns object_key=e2e-100/e2e-test.jpg" "e2e-100/e2e-test.jpg" "$E2E_OBJECT_KEY"
assert_eq "E2E: profile-upload-url returns public_url=${LS_ENDPOINT}/user-media/e2e-100/e2e-test.jpg" \
  "${LS_ENDPOINT}/user-media/e2e-100/e2e-test.jpg" "$E2E_PUBLIC_URL"
assert_eq "E2E: profile-upload-url expires_in_seconds is 900" "900" "$E2E_EXPIRES"

# Step 2: PUT bytes via presigned URL
if [[ -n "$E2E_UPLOAD_URL" ]]; then
  E2E_PUT_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
    -X PUT "$E2E_UPLOAD_URL" \
    -H "Content-Type: image/jpeg" \
    --data-binary "fake-jpeg-bytes-e2e")
  assert_eq "E2E: PUT to presigned URL returns 200" "200" "$E2E_PUT_STATUS"

  # Step 3: Verify object is publicly readable at the public_url
  E2E_GET_STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$E2E_PUBLIC_URL")
  assert_eq "E2E: uploaded object is publicly readable at public_url (HTTP 200)" "200" "$E2E_GET_STATUS"
fi

# ---------------------------------------------------------------------------
# SECTION M — E2E: FULL AUTH FLOW (Cognito -> API Gateway -> Service -> DynamoDB)
# ---------------------------------------------------------------------------
section "SECTION M — E2E: FULL AUTH FLOW"

run_block "e2e_full_auth_login_protected_api_call"

if [[ -n "$ID_TOKEN" ]]; then
  # Documented in cognito README section 5.4: call /newsletter/daily
  # which internally reads Users + SocialGraph DynamoDB tables
  E2E_NEWSLETTER_RESP=$(curl -s -w "\n%{http_code}" \
    -H "Authorization: Bearer ${ID_TOKEN}" \
    "${API_BASE}/newsletter/daily?user_id=100")
  E2E_NEWSLETTER_BODY=$(echo "$E2E_NEWSLETTER_RESP" | sed '$d')
  E2E_NEWSLETTER_STATUS=$(echo "$E2E_NEWSLETTER_RESP" | tail -n 1)
  assert_eq "E2E: Cognito ID token accepted by API Gateway for /newsletter/daily" "200" "$E2E_NEWSLETTER_STATUS"

  # The response should contain data from both Users and SocialGraph tables
  # (seeded users alice/bob with friendship)
  assert_nonempty "E2E: /newsletter/daily returns a response body" "$E2E_NEWSLETTER_BODY"

  # Verify same call fails without token
  E2E_NO_AUTH_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
    "${API_BASE}/newsletter/daily?user_id=100")
  assert_eq "E2E: /newsletter/daily returns 401 without auth token" "401" "$E2E_NO_AUTH_STATUS"
fi

# ---------------------------------------------------------------------------
# SECTION N — FRONTEND .env.local SYNC VALIDATION
# ---------------------------------------------------------------------------
section "SECTION N — FRONTEND .env.local SYNC"

run_block "frontend_env_local_exists_and_has_correct_values"

ENV_LOCAL="${REPO_ROOT}/.env.local"
if [[ -f "$ENV_LOCAL" ]]; then
  pass ".env.local file exists at repo root"

  ENV_COGNITO_CLIENT_ID=$(grep -E '^EXPO_PUBLIC_COGNITO_CLIENT_ID=' "$ENV_LOCAL" | cut -d= -f2 | tr -d '"' || echo "")
  assert_eq ".env.local EXPO_PUBLIC_COGNITO_CLIENT_ID matches terraform output cognito_client_id" \
    "$TF_COGNITO_CLIENT_ID" "$ENV_COGNITO_CLIENT_ID"

  ENV_API_URL=$(grep -E '^EXPO_PUBLIC_API_BASE_URL=' "$ENV_LOCAL" | cut -d= -f2 | tr -d '"' || echo "")
  assert_nonempty ".env.local EXPO_PUBLIC_API_BASE_URL is present" "$ENV_API_URL"

  ENV_POOL_ID=$(grep -E '^EXPO_PUBLIC_COGNITO_USER_POOL_ID=' "$ENV_LOCAL" | cut -d= -f2 | tr -d '"' || echo "")
  if [[ -n "$ENV_POOL_ID" ]]; then
    assert_eq ".env.local EXPO_PUBLIC_COGNITO_USER_POOL_ID matches terraform output cognito_user_pool_id" \
      "$TF_COGNITO_USER_POOL_ID" "$ENV_POOL_ID"
  fi
else
  fail ".env.local file exists at repo root" "<exists>" "<missing at ${ENV_LOCAL}>"
fi

# ---------------------------------------------------------------------------
# SECTION O — MICROSERVICE HEALTH CHECKS (direct port probing)
# ---------------------------------------------------------------------------
section "SECTION O — MICROSERVICE DIRECT HEALTH"

MICROSERVICE_PORTS=(
  "user:3001"
  "feed:3002"
  "newsletter:3003"
  "event:3004"
  "chat:3005"
)

for SVC_PORT in "${MICROSERVICE_PORTS[@]}"; do
  SVC_NAME="${SVC_PORT%%:*}"
  PORT="${SVC_PORT##*:}"
  run_block "microservice_direct_health_${SVC_NAME}"

  # FastAPI apps expose /docs by default; also try root
  HEALTH_STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 \
    "http://localhost:${PORT}/${SVC_NAME}" 2>/dev/null || echo "000")

  # Any HTTP response (not connection refused) confirms the service is up
  if [[ "$HEALTH_STATUS" != "000" ]]; then
    pass "${SVC_NAME} service is reachable on port ${PORT} (HTTP ${HEALTH_STATUS})"
  else
    fail "${SVC_NAME} service is reachable on port ${PORT}" "<HTTP response>" "connection refused (000)"
  fi

  # Also probe /docs which FastAPI always serves
  DOCS_STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 \
    "http://localhost:${PORT}/docs" 2>/dev/null || echo "000")
  if [[ "$DOCS_STATUS" != "000" ]]; then
    pass "${SVC_NAME} /docs endpoint reachable on port ${PORT}"
  else
    fail "${SVC_NAME} /docs endpoint reachable on port ${PORT}" "<HTTP response>" "connection refused"
  fi
done

# ---------------------------------------------------------------------------
# FINAL REPORT
# ---------------------------------------------------------------------------
printf "\n%s\n" "================================================================"
printf "## Terraform Infrastructure Test Report\n"
printf "Date: %s\n" "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
printf "Environment: LocalStack Dev (container: localstack-main)\n"
printf "Terraform Apply: SUCCESS\n"
printf "\n### Test Results Summary\n"
printf "Total: %d | Passed: %d | Failed: %d\n" "$TOTAL" "$PASSED" "$FAILED"
printf "%s\n" "================================================================"

if [[ $FAILED -gt 0 ]]; then
  printf "\n### Failures\n"
  printf "%b\n" "$FAILURES"
  exit 1
else
  printf "\nAll tests passed.\n"
  exit 0
fi
