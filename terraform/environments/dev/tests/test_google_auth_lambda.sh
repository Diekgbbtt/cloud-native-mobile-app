#!/usr/bin/env bash
# =============================================================================
# TEST SUITE: Google Auth Lambda + Cognito ALLOW_ADMIN_USER_PASSWORD_AUTH
#
# Scope:
#   - cognito module: ALLOW_ADMIN_USER_PASSWORD_AUTH added to explicit_auth_flows
#   - dev environment: google_auth_lambda.tf (Lambda + API Gateway POST /auth/google)
#
# Prerequisites:
#   - LocalStack Pro container named localstack-main must be running
#   - terraform apply must have been run in terraform/environments/dev
#
# Run:
#   bash terraform/environments/dev/tests/test_google_auth_lambda.sh
# =============================================================================

set -euo pipefail

# ---------------------------------------------------------------------------
# Colours and helpers
# ---------------------------------------------------------------------------
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

PASS_COUNT=0
FAIL_COUNT=0
TOTAL_COUNT=0

pass() {
  local msg="$1"
  echo -e "${GREEN}ASSERT PASS${NC}: ${msg}"
  PASS_COUNT=$((PASS_COUNT + 1))
  TOTAL_COUNT=$((TOTAL_COUNT + 1))
}

fail() {
  local msg="$1"
  local expected="$2"
  local actual="$3"
  echo -e "${RED}ASSERT FAIL${NC}: ${msg}"
  echo -e "  Expected: ${expected}"
  echo -e "  Actual:   ${actual}"
  FAIL_COUNT=$((FAIL_COUNT + 1))
  TOTAL_COUNT=$((TOTAL_COUNT + 1))
}

section() {
  echo ""
  echo "=========================================================="
  echo "  RUN BLOCK: $1"
  echo "=========================================================="
}

# ---------------------------------------------------------------------------
# Ground-truth values from Terraform outputs
# ---------------------------------------------------------------------------
TF_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REST_API_ID=$(cd "$TF_DIR" && terraform output -raw api_gateway_url | sed 's|http://||' | cut -d'.' -f1)
STAGE="api"
POOL_ID=$(cd "$TF_DIR" && terraform output -raw cognito_user_pool_id)
CLIENT_ID=$(cd "$TF_DIR" && terraform output -raw cognito_client_id)
API_BASE="http://localhost:4566/restapis/${REST_API_ID}/${STAGE}/_user_request_"

echo "REST_API_ID:  ${REST_API_ID}"
echo "POOL_ID:      ${POOL_ID}"
echo "CLIENT_ID:    ${CLIENT_ID}"
echo "API_BASE:     ${API_BASE}"

# ---------------------------------------------------------------------------
# RUN BLOCK A: lambda_existence
# Verify the Lambda function google_auth exists in LocalStack with correct config
# ---------------------------------------------------------------------------
section "A: lambda_existence"

LAMBDA_JSON=$(docker exec localstack-main awslocal lambda get-function-configuration \
  --function-name google_auth --region eu-west-3 2>&1)

# A.1: Function name
LAMBDA_NAME=$(echo "$LAMBDA_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['FunctionName'])" 2>/dev/null || echo "")
if [ "$LAMBDA_NAME" = "google_auth" ]; then
  pass "A.1: Lambda function name is 'google_auth' (source: google_auth_lambda.tf function_name)"
else
  fail "A.1: Lambda function name" "google_auth" "$LAMBDA_NAME"
fi

# A.2: Runtime
LAMBDA_RUNTIME=$(echo "$LAMBDA_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['Runtime'])" 2>/dev/null || echo "")
if [ "$LAMBDA_RUNTIME" = "python3.11" ]; then
  pass "A.2: Lambda runtime is 'python3.11' (source: google_auth_lambda.tf runtime)"
else
  fail "A.2: Lambda runtime" "python3.11" "$LAMBDA_RUNTIME"
fi

# A.3: Handler
LAMBDA_HANDLER=$(echo "$LAMBDA_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['Handler'])" 2>/dev/null || echo "")
if [ "$LAMBDA_HANDLER" = "handler.lambda_handler" ]; then
  pass "A.3: Lambda handler is 'handler.lambda_handler' (source: google_auth_lambda.tf handler)"
else
  fail "A.3: Lambda handler" "handler.lambda_handler" "$LAMBDA_HANDLER"
fi

# A.4: State is Active
LAMBDA_STATE=$(echo "$LAMBDA_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin).get('State','N/A'))" 2>/dev/null || echo "")
if [ "$LAMBDA_STATE" = "Active" ]; then
  pass "A.4: Lambda state is 'Active'"
else
  fail "A.4: Lambda state" "Active" "$LAMBDA_STATE"
fi

# A.5: COGNITO_USER_POOL_ID env var matches terraform output
LAMBDA_POOL_ID=$(echo "$LAMBDA_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['Environment']['Variables']['COGNITO_USER_POOL_ID'])" 2>/dev/null || echo "")
if [ "$LAMBDA_POOL_ID" = "$POOL_ID" ]; then
  pass "A.5: Lambda COGNITO_USER_POOL_ID env var matches terraform output cognito_user_pool_id"
else
  fail "A.5: Lambda COGNITO_USER_POOL_ID env var" "$POOL_ID" "$LAMBDA_POOL_ID"
fi

# A.6: COGNITO_CLIENT_ID env var matches terraform output
LAMBDA_CLIENT_ID=$(echo "$LAMBDA_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['Environment']['Variables']['COGNITO_CLIENT_ID'])" 2>/dev/null || echo "")
if [ "$LAMBDA_CLIENT_ID" = "$CLIENT_ID" ]; then
  pass "A.6: Lambda COGNITO_CLIENT_ID env var matches terraform output cognito_client_id"
else
  fail "A.6: Lambda COGNITO_CLIENT_ID env var" "$CLIENT_ID" "$LAMBDA_CLIENT_ID"
fi

# A.7: DYNAMODB_ENDPOINT env var uses host.docker.internal (not localhost)
LAMBDA_DYNAMO_ENDPOINT=$(echo "$LAMBDA_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin)['Environment']['Variables']['DYNAMODB_ENDPOINT'])" 2>/dev/null || echo "")
if echo "$LAMBDA_DYNAMO_ENDPOINT" | grep -q "host.docker.internal"; then
  pass "A.7: Lambda DYNAMODB_ENDPOINT uses host.docker.internal (source: terraform/README.md LocalStack note)"
else
  fail "A.7: Lambda DYNAMODB_ENDPOINT uses host.docker.internal" "http://host.docker.internal:4566" "$LAMBDA_DYNAMO_ENDPOINT"
fi

# ---------------------------------------------------------------------------
# RUN BLOCK B: apigateway_auth_google_resource
# Verify /auth/google resource exists in API Gateway with correct method/integration
# ---------------------------------------------------------------------------
section "B: apigateway_auth_google_resource"

# Get all resources
RESOURCES_JSON=$(docker exec localstack-main awslocal apigateway get-resources \
  --rest-api-id "$REST_API_ID" --region eu-west-3 2>&1)

# B.1: /auth parent resource exists
AUTH_RESOURCE_ID=$(echo "$RESOURCES_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
for item in d['items']:
    if item.get('pathPart') == 'auth' and item.get('path') == '/auth':
        print(item['id'])
" 2>/dev/null || echo "")
if [ -n "$AUTH_RESOURCE_ID" ]; then
  pass "B.1: /auth parent resource exists in API Gateway (id: ${AUTH_RESOURCE_ID})"
else
  fail "B.1: /auth parent resource exists" "non-empty resource id" "not found"
fi

# B.2: /auth/google child resource exists
AUTH_GOOGLE_RESOURCE_ID=$(echo "$RESOURCES_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
for item in d['items']:
    if item.get('pathPart') == 'google' and item.get('path') == '/auth/google':
        print(item['id'])
" 2>/dev/null || echo "")
if [ -n "$AUTH_GOOGLE_RESOURCE_ID" ]; then
  pass "B.2: /auth/google resource exists in API Gateway (id: ${AUTH_GOOGLE_RESOURCE_ID})"
else
  fail "B.2: /auth/google resource exists" "non-empty resource id" "not found"
fi

# B.3: POST method on /auth/google has authorization=NONE
METHOD_JSON=$(docker exec localstack-main awslocal apigateway get-method \
  --rest-api-id "$REST_API_ID" \
  --resource-id "$AUTH_GOOGLE_RESOURCE_ID" \
  --http-method POST \
  --region eu-west-3 2>&1)
AUTH_TYPE=$(echo "$METHOD_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin).get('authorizationType',''))" 2>/dev/null || echo "")
if [ "$AUTH_TYPE" = "NONE" ]; then
  pass "B.3: POST /auth/google authorization=NONE (public route, source: cognito/README.md endpoint catalog)"
else
  fail "B.3: POST /auth/google authorization=NONE" "NONE" "$AUTH_TYPE"
fi

# B.4: Integration type is AWS_PROXY
INTEGRATION_JSON=$(docker exec localstack-main awslocal apigateway get-integration \
  --rest-api-id "$REST_API_ID" \
  --resource-id "$AUTH_GOOGLE_RESOURCE_ID" \
  --http-method POST \
  --region eu-west-3 2>&1)
INTEGRATION_TYPE=$(echo "$INTEGRATION_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin).get('type',''))" 2>/dev/null || echo "")
if [ "$INTEGRATION_TYPE" = "AWS_PROXY" ]; then
  pass "B.4: POST /auth/google integration type is AWS_PROXY (source: terraform/README.md Google Auth Lambda section)"
else
  fail "B.4: POST /auth/google integration type" "AWS_PROXY" "$INTEGRATION_TYPE"
fi

# B.5: Integration URI references google_auth Lambda
INTEGRATION_URI=$(echo "$INTEGRATION_JSON" | python3 -c "import json,sys; print(json.load(sys.stdin).get('uri',''))" 2>/dev/null || echo "")
if echo "$INTEGRATION_URI" | grep -q "google_auth"; then
  pass "B.5: Integration URI references google_auth Lambda function (source: google_auth_lambda.tf)"
else
  fail "B.5: Integration URI references google_auth Lambda" "URI containing 'google_auth'" "$INTEGRATION_URI"
fi

# ---------------------------------------------------------------------------
# RUN BLOCK C: cognito_auth_flows
# Verify ALLOW_ADMIN_USER_PASSWORD_AUTH is present in Cognito app client
# ---------------------------------------------------------------------------
section "C: cognito_auth_flows"

CLIENT_JSON=$(docker exec localstack-main awslocal cognito-idp describe-user-pool-client \
  --user-pool-id "$POOL_ID" \
  --client-id "$CLIENT_ID" \
  --region eu-west-3 2>&1)

# C.1: ALLOW_ADMIN_USER_PASSWORD_AUTH in explicit_auth_flows
HAS_ADMIN_AUTH=$(echo "$CLIENT_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
flows=d['UserPoolClient']['ExplicitAuthFlows']
print('yes' if 'ALLOW_ADMIN_USER_PASSWORD_AUTH' in flows else 'no')
" 2>/dev/null || echo "no")
if [ "$HAS_ADMIN_AUTH" = "yes" ]; then
  pass "C.1: ALLOW_ADMIN_USER_PASSWORD_AUTH in Cognito explicit_auth_flows (source: cognito/README.md, required by google_auth Lambda AdminInitiateAuth)"
else
  fail "C.1: ALLOW_ADMIN_USER_PASSWORD_AUTH in explicit_auth_flows" "yes" "no"
fi

# C.2: ALLOW_USER_PASSWORD_AUTH still present (unchanged flow)
HAS_USER_AUTH=$(echo "$CLIENT_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
flows=d['UserPoolClient']['ExplicitAuthFlows']
print('yes' if 'ALLOW_USER_PASSWORD_AUTH' in flows else 'no')
" 2>/dev/null || echo "no")
if [ "$HAS_USER_AUTH" = "yes" ]; then
  pass "C.2: ALLOW_USER_PASSWORD_AUTH still present in explicit_auth_flows (seeded test user flow unchanged)"
else
  fail "C.2: ALLOW_USER_PASSWORD_AUTH in explicit_auth_flows" "yes" "no"
fi

# C.3: ALLOW_REFRESH_TOKEN_AUTH still present
HAS_REFRESH=$(echo "$CLIENT_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
flows=d['UserPoolClient']['ExplicitAuthFlows']
print('yes' if 'ALLOW_REFRESH_TOKEN_AUTH' in flows else 'no')
" 2>/dev/null || echo "no")
if [ "$HAS_REFRESH" = "yes" ]; then
  pass "C.3: ALLOW_REFRESH_TOKEN_AUTH still present in explicit_auth_flows (source: cognito/README.md)"
else
  fail "C.3: ALLOW_REFRESH_TOKEN_AUTH in explicit_auth_flows" "yes" "no"
fi

# C.4: ALLOW_USER_SRP_AUTH still present
HAS_SRP=$(echo "$CLIENT_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
flows=d['UserPoolClient']['ExplicitAuthFlows']
print('yes' if 'ALLOW_USER_SRP_AUTH' in flows else 'no')
" 2>/dev/null || echo "no")
if [ "$HAS_SRP" = "yes" ]; then
  pass "C.4: ALLOW_USER_SRP_AUTH still present in explicit_auth_flows (source: cognito/README.md)"
else
  fail "C.4: ALLOW_USER_SRP_AUTH in explicit_auth_flows" "yes" "no"
fi

# C.5: Exactly 4 auth flows present (no extras)
NUM_FLOWS=$(echo "$CLIENT_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print(len(d['UserPoolClient']['ExplicitAuthFlows']))
" 2>/dev/null || echo "0")
if [ "$NUM_FLOWS" = "4" ]; then
  pass "C.5: Exactly 4 explicit_auth_flows (no unexpected extras)"
else
  fail "C.5: Number of explicit_auth_flows" "4" "$NUM_FLOWS"
fi

# ---------------------------------------------------------------------------
# RUN BLOCK D: seeded_test_user_cognito_auth
# Verify seeded test user still authenticates via USER_PASSWORD_AUTH
# (unchanged flow — guard against regression)
# ---------------------------------------------------------------------------
section "D: seeded_test_user_cognito_auth"

AUTH_JSON=$(docker exec localstack-main awslocal cognito-idp initiate-auth \
  --region eu-west-3 \
  --auth-flow USER_PASSWORD_AUTH \
  --client-id "$CLIENT_ID" \
  --auth-parameters USERNAME=test.user@example.com,PASSWORD=TestPass123A 2>&1)

# D.1: AUTH response is non-empty
if [ -n "$AUTH_JSON" ]; then
  pass "D.1: initiate-auth returned non-empty response"
else
  fail "D.1: initiate-auth returned non-empty response" "non-empty JSON" "empty"
fi

# D.2: Access token present
ACCESS_TOKEN=$(echo "$AUTH_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print(d.get('AuthenticationResult',{}).get('AccessToken',''))
" 2>/dev/null || echo "")
if [ -n "$ACCESS_TOKEN" ]; then
  pass "D.2: AccessToken present in USER_PASSWORD_AUTH response (seeded test user test.user@example.com)"
else
  fail "D.2: AccessToken present" "non-empty AccessToken" "empty"
fi

# D.3: IdToken present
ID_TOKEN=$(echo "$AUTH_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print(d.get('AuthenticationResult',{}).get('IdToken',''))
" 2>/dev/null || echo "")
if [ -n "$ID_TOKEN" ]; then
  pass "D.3: IdToken present in USER_PASSWORD_AUTH response"
else
  fail "D.3: IdToken present" "non-empty IdToken" "empty"
fi

# D.4: RefreshToken present
REFRESH_TOKEN=$(echo "$AUTH_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print(d.get('AuthenticationResult',{}).get('RefreshToken',''))
" 2>/dev/null || echo "")
if [ -n "$REFRESH_TOKEN" ]; then
  pass "D.4: RefreshToken present in USER_PASSWORD_AUTH response"
else
  fail "D.4: RefreshToken present" "non-empty RefreshToken" "empty"
fi

# D.5: TokenType is Bearer
TOKEN_TYPE=$(echo "$AUTH_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print(d.get('AuthenticationResult',{}).get('TokenType',''))
" 2>/dev/null || echo "")
if [ "$TOKEN_TYPE" = "Bearer" ]; then
  pass "D.5: TokenType is 'Bearer' (source: cognito/README.md authentication sequence)"
else
  fail "D.5: TokenType is Bearer" "Bearer" "$TOKEN_TYPE"
fi

# ---------------------------------------------------------------------------
# RUN BLOCK E: lambda_direct_invocation
# Invoke the Lambda directly to verify execution — test both missing idToken
# (400 guard) and invalid token with correct structure (401 for bad issuer)
# ---------------------------------------------------------------------------
section "E: lambda_direct_invocation"

PAYLOAD_MISSING_TOKEN='{"httpMethod":"POST","headers":{"Content-Type":"application/json"},"body":"{}"}'

RESPONSE_MISSING=$(docker exec localstack-main awslocal lambda invoke \
  --function-name google_auth \
  --region eu-west-3 \
  --payload "$PAYLOAD_MISSING_TOKEN" \
  /tmp/lambda_response_missing.json 2>&1)

LAMBDA_BODY_MISSING=$(docker exec localstack-main cat /tmp/lambda_response_missing.json 2>&1)

# E.1: Lambda invocation status code (missing idToken → 400)
STATUS_MISSING=$(echo "$LAMBDA_BODY_MISSING" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print(d.get('statusCode',''))
" 2>/dev/null || echo "")
if [ "$STATUS_MISSING" = "400" ]; then
  pass "E.1: Lambda returns 400 when idToken is missing from request body (handler guard)"
else
  fail "E.1: Lambda returns 400 for missing idToken" "400" "$STATUS_MISSING"
fi

# E.2: Error message is 'idToken is required'
ERROR_MSG_MISSING=$(echo "$LAMBDA_BODY_MISSING" | python3 -c "
import json,sys
d=json.load(sys.stdin)
body=json.loads(d.get('body','{}'))
print(body.get('error',''))
" 2>/dev/null || echo "")
if [ "$ERROR_MSG_MISSING" = "idToken is required" ]; then
  pass "E.2: Error message is 'idToken is required' when body is empty (source: handler.py guard)"
else
  fail "E.2: Error message for missing idToken" "idToken is required" "$ERROR_MSG_MISSING"
fi

# Now test with a structurally valid but fake JWT — this exercises the verify_google_id_token path
# Payload: {"iss":"https://accounts.google.com","aud":"dev-bypass","exp":9999999999,"email":"googleuser@gmail.com","email_verified":true,"sub":"google123","name":"Test Google User","picture":""}
# Note: the real GOOGLE_CLIENT_ID is set (not dev-bypass), so audience check WILL run against real client ID.
# This token has aud=dev-bypass, so it will fail the audience check → 401 Invalid audience.
# This confirms the Lambda executed and reached the token verification stage.

FAKE_HEADER=$(python3 -c "import base64,json; h=json.dumps({'alg':'RS256','typ':'JWT'}); print(base64.urlsafe_b64encode(h.encode()).rstrip(b'=').decode())")
FAKE_PAYLOAD=$(python3 -c "import base64,json; p=json.dumps({'iss':'https://accounts.google.com','aud':'dev-bypass','exp':9999999999,'email':'googleuser@gmail.com','email_verified':True,'sub':'google123','name':'Test Google User','picture':''}); print(base64.urlsafe_b64encode(p.encode()).rstrip(b'=').decode())")
FAKE_JWT="${FAKE_HEADER}.${FAKE_PAYLOAD}.fakesig"

PAYLOAD_FAKE_TOKEN="{\"httpMethod\":\"POST\",\"headers\":{\"Content-Type\":\"application/json\"},\"body\":\"{\\\"idToken\\\":\\\"${FAKE_JWT}\\\"}\"}"

docker exec localstack-main bash -c "echo '$PAYLOAD_FAKE_TOKEN' > /tmp/lambda_invoke_payload.json" 2>/dev/null

RESPONSE_FAKE=$(docker exec localstack-main awslocal lambda invoke \
  --function-name google_auth \
  --region eu-west-3 \
  --payload "file:///tmp/lambda_invoke_payload.json" \
  /tmp/lambda_response_fake.json 2>&1)

LAMBDA_BODY_FAKE=$(docker exec localstack-main cat /tmp/lambda_response_fake.json 2>&1)

# E.3: Lambda returns 401 for fake JWT (executes, reaches verification, rejects invalid audience)
STATUS_FAKE=$(echo "$LAMBDA_BODY_FAKE" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print(d.get('statusCode',''))
" 2>/dev/null || echo "")
if [ "$STATUS_FAKE" = "401" ]; then
  pass "E.3: Lambda returns 401 for structurally valid JWT with wrong audience (confirms Lambda execution and token verification path)"
else
  fail "E.3: Lambda returns 401 for fake JWT" "401" "$STATUS_FAKE"
fi

# E.4: Error message mentions audience or issuer (confirms it reached verification logic)
ERROR_MSG_FAKE=$(echo "$LAMBDA_BODY_FAKE" | python3 -c "
import json,sys
d=json.load(sys.stdin)
body=json.loads(d.get('body','{}'))
print(body.get('error',''))
" 2>/dev/null || echo "")
if echo "$ERROR_MSG_FAKE" | grep -iq "audience\|issuer\|expired\|aud"; then
  pass "E.4: Error message indicates verification reached: '${ERROR_MSG_FAKE}'"
else
  fail "E.4: Error message indicates token verification ran" "message containing 'audience', 'issuer', or 'aud'" "$ERROR_MSG_FAKE"
fi

# E.5: Lambda CORS headers present in response (source: handler.py headers dict)
CORS_HEADER=$(echo "$LAMBDA_BODY_FAKE" | python3 -c "
import json,sys
d=json.load(sys.stdin)
headers=d.get('headers',{})
print(headers.get('Access-Control-Allow-Origin',''))
" 2>/dev/null || echo "")
if [ "$CORS_HEADER" = "*" ]; then
  pass "E.5: Lambda response includes Access-Control-Allow-Origin: * CORS header (source: handler.py)"
else
  fail "E.5: CORS header Access-Control-Allow-Origin: *" "*" "$CORS_HEADER"
fi

# ---------------------------------------------------------------------------
# RUN BLOCK F: apigw_route_reachability
# Hit POST /auth/google via API Gateway URL and verify Lambda runs
# 401 confirms Lambda executed (no auth token guard), not a routing error
# ---------------------------------------------------------------------------
section "F: apigw_route_reachability"

# F.1: POST /auth/google with empty body → 400 from Lambda (not 401 from authorizer, not 404)
APIGW_RESPONSE=$(curl -s -w "\n%{http_code}" -X POST \
  -H "Content-Type: application/json" \
  -d '{}' \
  "${API_BASE}/auth/google" 2>&1)
HTTP_CODE=$(echo "$APIGW_RESPONSE" | tail -1)
BODY=$(echo "$APIGW_RESPONSE" | head -1)

if [ "$HTTP_CODE" = "400" ]; then
  pass "F.1: POST ${API_BASE}/auth/google returns 400 (Lambda executed, missing idToken guard triggered)"
else
  fail "F.1: POST /auth/google returns 400 (empty body)" "400" "$HTTP_CODE (body: ${BODY})"
fi

# F.2: Response body has error field
BODY_ERROR=$(echo "$BODY" | python3 -c "import json,sys; d=json.loads(sys.stdin.read().strip()); print(d.get('error',''))" 2>/dev/null || echo "")
if [ "$BODY_ERROR" = "idToken is required" ]; then
  pass "F.2: API Gateway → Lambda body error is 'idToken is required' (confirms end-to-end Lambda proxy)"
else
  fail "F.2: API Gateway → Lambda body error" "idToken is required" "$BODY_ERROR"
fi

# F.3: POST /auth/google with fake JWT → 401 (Lambda runs and rejects bad token, not authorizer blocking)
APIGW_RESPONSE_FAKE=$(curl -s -w "\n%{http_code}" -X POST \
  -H "Content-Type: application/json" \
  -d "{\"idToken\":\"${FAKE_JWT}\"}" \
  "${API_BASE}/auth/google" 2>&1)
HTTP_CODE_FAKE=$(echo "$APIGW_RESPONSE_FAKE" | tail -1)
BODY_FAKE=$(echo "$APIGW_RESPONSE_FAKE" | head -1)

if [ "$HTTP_CODE_FAKE" = "401" ]; then
  pass "F.3: POST /auth/google with fake JWT returns 401 (Lambda verified token and rejected invalid audience)"
else
  fail "F.3: POST /auth/google with fake JWT returns 401" "401" "$HTTP_CODE_FAKE (body: ${BODY_FAKE})"
fi

# F.4: /auth/google is NOT protected by Cognito authorizer — calling without any Authorization header
# should get 400/401 from Lambda (not 401 from Cognito authorizer saying "Unauthorized")
# We already confirmed the method has authorizationType=NONE in run block B — this is an integration check
APIGW_NO_AUTH=$(curl -s -w "\n%{http_code}" -X POST \
  -H "Content-Type: application/json" \
  -d '{"idToken":"faketoken"}' \
  "${API_BASE}/auth/google" 2>&1)
HTTP_NO_AUTH=$(echo "$APIGW_NO_AUTH" | tail -1)
BODY_NO_AUTH=$(echo "$APIGW_NO_AUTH" | head -1)
# If Cognito authorizer were active, we'd get a response body of {"message":"Unauthorized"}
# The Lambda's own 401 will have {"error":"..."} from handler.py
IS_LAMBDA_401=$(echo "$BODY_NO_AUTH" | python3 -c "
import json,sys
try:
    d=json.loads(sys.stdin.read().strip())
    # Cognito auth 401 has message=Unauthorized; Lambda 401 has error=...
    print('lambda' if 'error' in d else 'cognito_or_other')
except:
    print('parse_error')
" 2>/dev/null || echo "unknown")
if [ "$IS_LAMBDA_401" = "lambda" ]; then
  pass "F.4: /auth/google 401 is from Lambda (has 'error' field), not Cognito authorizer — confirms public route (no Cognito auth)"
else
  fail "F.4: /auth/google 401 source is Lambda not Cognito authorizer" "lambda (body has 'error' field)" "$IS_LAMBDA_401 (body: ${BODY_NO_AUTH})"
fi

# ---------------------------------------------------------------------------
# RUN BLOCK G: guard_protected_routes_unchanged
# Verify existing protected routes still return 401 without a token
# (regression guard — Cognito authorizer must be unaffected by Lambda changes)
# ---------------------------------------------------------------------------
section "G: guard_protected_routes_unchanged"

# G.1: GET /feed/main without token returns 401
FEED_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
  "${API_BASE}/feed/main?user_id=u1" 2>&1)
if [ "$FEED_RESPONSE" = "401" ]; then
  pass "G.1: GET /feed/main returns 401 without Bearer token (Cognito authorizer intact)"
else
  fail "G.1: GET /feed/main without token returns 401" "401" "$FEED_RESPONSE"
fi

# G.2: GET /user/profile without token returns 401
PROFILE_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
  "${API_BASE}/user/profile?user_id=999" 2>&1)
if [ "$PROFILE_RESPONSE" = "401" ]; then
  pass "G.2: GET /user/profile returns 401 without Bearer token (Cognito authorizer intact)"
else
  fail "G.2: GET /user/profile without token returns 401" "401" "$PROFILE_RESPONSE"
fi

# G.3: POST /user/register (public allowlist) is reachable without auth — should NOT be 401
# (tests that adding /auth/google as public didn't break the register public route)
REGISTER_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
  -H "Content-Type: application/json" \
  -d '{"user_id":"test_guard","username":"testguard","email":"guard@test.com","location_lat":0,"location_lon":0,"event_discovery_radius_km":10,"account_type":"USER","profile_picture_url":"","phone":""}' \
  "${API_BASE}/user/register" 2>&1)
if [ "$REGISTER_RESPONSE" != "401" ]; then
  pass "G.3: POST /user/register is not blocked (returns ${REGISTER_RESPONSE} not 401) — public route still accessible"
else
  fail "G.3: POST /user/register should not return 401 (public route)" "not 401" "401"
fi

# ---------------------------------------------------------------------------
# RUN BLOCK H: cognito_admin_initiate_auth_integration
# Verify that ALLOW_ADMIN_USER_PASSWORD_AUTH actually works for AdminInitiateAuth
# (this is the exact flow the google_auth Lambda uses internally)
# ---------------------------------------------------------------------------
section "H: cognito_admin_initiate_auth_integration"

# H.1: AdminInitiateAuth with ADMIN_USER_PASSWORD_AUTH flow succeeds
ADMIN_AUTH_JSON=$(docker exec localstack-main awslocal cognito-idp admin-initiate-auth \
  --region eu-west-3 \
  --user-pool-id "$POOL_ID" \
  --client-id "$CLIENT_ID" \
  --auth-flow ADMIN_USER_PASSWORD_AUTH \
  --auth-parameters USERNAME=test.user@example.com,PASSWORD=TestPass123A 2>&1)

ADMIN_ACCESS_TOKEN=$(echo "$ADMIN_AUTH_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print(d.get('AuthenticationResult',{}).get('AccessToken',''))
" 2>/dev/null || echo "")
if [ -n "$ADMIN_ACCESS_TOKEN" ]; then
  pass "H.1: AdminInitiateAuth ADMIN_USER_PASSWORD_AUTH flow returns AccessToken (ALLOW_ADMIN_USER_PASSWORD_AUTH works, source: cognito.tf explicit_auth_flows)"
else
  fail "H.1: AdminInitiateAuth ADMIN_USER_PASSWORD_AUTH returns AccessToken" "non-empty AccessToken" "empty (response: ${ADMIN_AUTH_JSON})"
fi

# H.2: AdminInitiateAuth with ADMIN_USER_PASSWORD_AUTH returns IdToken
ADMIN_ID_TOKEN=$(echo "$ADMIN_AUTH_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print(d.get('AuthenticationResult',{}).get('IdToken',''))
" 2>/dev/null || echo "")
if [ -n "$ADMIN_ID_TOKEN" ]; then
  pass "H.2: AdminInitiateAuth ADMIN_USER_PASSWORD_AUTH returns IdToken"
else
  fail "H.2: AdminInitiateAuth ADMIN_USER_PASSWORD_AUTH returns IdToken" "non-empty IdToken" "empty"
fi

# H.3: IdToken obtained via admin auth can call protected API Gateway route
# NOTE: LocalStack Cognito authorizer accepts IdToken (not AccessToken) for protected routes.
# This matches the documented behaviour in cognito/README.md section 5.4:
# "In this current LocalStack + API Gateway setup, runtime checks have shown ID token usage
#  on protected endpoints is accepted."
ADMIN_ID_TOKEN_FOR_APIGW=$(echo "$ADMIN_AUTH_JSON" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print(d.get('AuthenticationResult',{}).get('IdToken',''))
" 2>/dev/null || echo "")
PROTECTED_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
  -H "Authorization: Bearer ${ADMIN_ID_TOKEN_FOR_APIGW}" \
  "${API_BASE}/user/profile?user_id=999" 2>&1)
if [ "$PROTECTED_RESPONSE" != "401" ]; then
  pass "H.3: IdToken from AdminInitiateAuth accepted by Cognito authorizer on protected route /user/profile (returns ${PROTECTED_RESPONSE}) — LocalStack uses IdToken"
else
  fail "H.3: IdToken from AdminInitiateAuth accepted by authorizer" "not 401" "401"
fi

# ---------------------------------------------------------------------------
# SUMMARY
# ---------------------------------------------------------------------------
echo ""
echo "=========================================================="
echo "  TEST SUMMARY"
echo "=========================================================="
echo "Total:  ${TOTAL_COUNT}"
echo -e "Passed: ${GREEN}${PASS_COUNT}${NC}"
echo -e "Failed: ${RED}${FAIL_COUNT}${NC}"
echo ""

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo -e "${RED}RESULT: PARTIAL_PASS or ALL_FAIL — ${FAIL_COUNT} test(s) failed${NC}"
  exit 1
else
  echo -e "${GREEN}RESULT: ALL_PASS${NC}"
  exit 0
fi
