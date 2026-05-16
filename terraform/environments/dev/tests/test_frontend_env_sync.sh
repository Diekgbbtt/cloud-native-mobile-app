#!/usr/bin/env bash
# test_frontend_env_sync.sh
# Integration tests for the frontend env sync change:
#   - always_run = timestamp() trigger on null_resource.sync_frontend_env
#   - sync-frontend-env.sh LAN IP detection + path-based URL generation
#
# Must be run from any directory. Requires: terraform, docker (with localstack-main).
set -uo pipefail

ENV_FILE="/Users/diekgbbtt/ase_social_media/.env.local"
TF_DIR="/Users/diekgbbtt/ase_social_media/terraform/environments/dev"

PASS=0
FAIL=0
FAILURES=""

assert_eq() {
  local name="$1" expected="$2" actual="$3"
  if [[ "$actual" == "$expected" ]]; then
    echo "ASSERT PASS: ${name}"
    echo "  Expected: ${expected}"
    echo "  Actual:   ${actual}"
    PASS=$((PASS + 1))
  else
    echo "ASSERT FAIL: ${name}"
    echo "  Expected: ${expected}"
    echo "  Actual:   ${actual}"
    FAIL=$((FAIL + 1))
    FAILURES="${FAILURES}\n  - ${name}: expected '${expected}' got '${actual}'"
  fi
}

assert_matches() {
  local name="$1" pattern="$2" actual="$3"
  if echo "$actual" | grep -qE "$pattern"; then
    echo "ASSERT PASS: ${name}"
    echo "  Pattern:  ${pattern}"
    echo "  Actual:   ${actual}"
    PASS=$((PASS + 1))
  else
    echo "ASSERT FAIL: ${name}"
    echo "  Pattern:  ${pattern}"
    echo "  Actual:   ${actual}"
    FAIL=$((FAIL + 1))
    FAILURES="${FAILURES}\n  - ${name}: pattern '${pattern}' not matched in '${actual}'"
  fi
}

assert_not_eq() {
  local name="$1" forbidden="$2" actual="$3"
  if [[ "$actual" != "$forbidden" ]]; then
    echo "ASSERT PASS: ${name} (not '${forbidden}')"
    echo "  Actual:   ${actual}"
    PASS=$((PASS + 1))
  else
    echo "ASSERT FAIL: ${name} — value must NOT equal '${forbidden}'"
    echo "  Actual:   ${actual}"
    FAIL=$((FAIL + 1))
    FAILURES="${FAILURES}\n  - ${name}: value must not be '${forbidden}'"
  fi
}

assert_nonempty() {
  local name="$1" actual="$2"
  if [[ -n "$actual" ]]; then
    echo "ASSERT PASS: ${name} (non-empty)"
    echo "  Actual:   ${actual}"
    PASS=$((PASS + 1))
  else
    echo "ASSERT FAIL: ${name} — value is empty"
    FAIL=$((FAIL + 1))
    FAILURES="${FAILURES}\n  - ${name}: value is empty"
  fi
}

echo "========================================================"
echo "RUN BLOCK: env_file_exists"
echo "========================================================"
# SETUP: .env.local was written by the apply that just ran
# ACTION: check file exists and is non-empty
if [[ -f "$ENV_FILE" ]]; then
  echo "ASSERT PASS: .env.local file exists"
  PASS=$((PASS + 1))
else
  echo "ASSERT FAIL: .env.local file does not exist at ${ENV_FILE}"
  FAIL=$((FAIL + 1))
  FAILURES="${FAILURES}\n  - env_file_exists: file missing"
fi

ENV_SIZE=$(wc -c < "$ENV_FILE" | tr -d ' ')
if [[ "$ENV_SIZE" -gt 0 ]]; then
  echo "ASSERT PASS: .env.local is non-empty (${ENV_SIZE} bytes)"
  PASS=$((PASS + 1))
else
  echo "ASSERT FAIL: .env.local is empty"
  FAIL=$((FAIL + 1))
  FAILURES="${FAILURES}\n  - env_file_exists: file is empty"
fi

echo ""
echo "========================================================"
echo "RUN BLOCK: lan_ip_is_non_localhost"
echo "========================================================"
# SETUP: read EXPO_PUBLIC_LAN_HOST from generated file
# ACTION: assert it is a LAN IP, not localhost or 127.x
LAN_HOST=$(grep '^EXPO_PUBLIC_LAN_HOST=' "$ENV_FILE" | cut -d'=' -f2)

assert_nonempty "EXPO_PUBLIC_LAN_HOST is set" "$LAN_HOST"
assert_not_eq   "EXPO_PUBLIC_LAN_HOST is not localhost" "localhost" "$LAN_HOST"
assert_not_eq   "EXPO_PUBLIC_LAN_HOST is not 127.0.0.1" "127.0.0.1" "$LAN_HOST"
assert_matches  "EXPO_PUBLIC_LAN_HOST is a valid IPv4 address" \
  "^([0-9]{1,3}\.){3}[0-9]{1,3}$" "$LAN_HOST"
assert_matches  "EXPO_PUBLIC_LAN_HOST looks like a LAN IP (192.168.x.x or 10.x.x.x or 172.x.x.x)" \
  "^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)" "$LAN_HOST"

echo ""
echo "========================================================"
echo "RUN BLOCK: api_base_url_path_based_format"
echo "========================================================"
# SETUP: read terraform outputs to derive expected values
API_GW_URL=$(cd "$TF_DIR" && terraform output -raw api_gateway_url 2>/dev/null)
REST_API_ID=$(echo "$API_GW_URL" | sed 's|http://||' | cut -d'.' -f1)
STAGE_NAME=$(echo "$API_GW_URL" | rev | cut -d'/' -f1 | rev)
EXPECTED_API_BASE_URL="http://${LAN_HOST}:4566/restapis/${REST_API_ID}/${STAGE_NAME}/_user_request_"

ACTUAL_API_BASE_URL=$(grep '^EXPO_PUBLIC_API_BASE_URL=' "$ENV_FILE" | cut -d'=' -f2-)

assert_eq "EXPO_PUBLIC_API_BASE_URL is path-based LocalStack format with LAN IP" \
  "$EXPECTED_API_BASE_URL" "$ACTUAL_API_BASE_URL"

# Assert path components individually
assert_matches "EXPO_PUBLIC_API_BASE_URL contains /restapis/ segment" \
  "/restapis/" "$ACTUAL_API_BASE_URL"
assert_matches "EXPO_PUBLIC_API_BASE_URL contains REST API ID from terraform output" \
  "$REST_API_ID" "$ACTUAL_API_BASE_URL"
assert_matches "EXPO_PUBLIC_API_BASE_URL contains stage 'api'" \
  "/api/" "$ACTUAL_API_BASE_URL"
assert_matches "EXPO_PUBLIC_API_BASE_URL contains _user_request_ suffix" \
  "_user_request_$" "$ACTUAL_API_BASE_URL"
assert_matches "EXPO_PUBLIC_API_BASE_URL uses LAN IP not localhost" \
  "http://${LAN_HOST}:" "$ACTUAL_API_BASE_URL"

echo ""
echo "========================================================"
echo "RUN BLOCK: cognito_auth_endpoint_uses_lan_ip"
echo "========================================================"
# ACTION: assert EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT is http://<LAN_IP>:4566
ACTUAL_AUTH_ENDPOINT=$(grep '^EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT=' "$ENV_FILE" | cut -d'=' -f2-)
EXPECTED_AUTH_ENDPOINT="http://${LAN_HOST}:4566"

assert_eq "EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT uses LAN IP not localhost" \
  "$EXPECTED_AUTH_ENDPOINT" "$ACTUAL_AUTH_ENDPOINT"
assert_not_eq "EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT is not localhost" \
  "http://localhost:4566" "$ACTUAL_AUTH_ENDPOINT"

echo ""
echo "========================================================"
echo "RUN BLOCK: cognito_ids_match_terraform_outputs"
echo "========================================================"
# ACTION: assert COGNITO_CLIENT_ID and USER_POOL_ID match terraform output
TF_CLIENT_ID=$(cd "$TF_DIR" && terraform output -raw cognito_client_id 2>/dev/null)
TF_POOL_ID=$(cd "$TF_DIR" && terraform output -raw cognito_user_pool_id 2>/dev/null)

ACTUAL_CLIENT_ID=$(grep '^EXPO_PUBLIC_COGNITO_CLIENT_ID=' "$ENV_FILE" | cut -d'=' -f2-)
ACTUAL_POOL_ID=$(grep '^EXPO_PUBLIC_COGNITO_USER_POOL_ID=' "$ENV_FILE" | cut -d'=' -f2-)

assert_eq "EXPO_PUBLIC_COGNITO_CLIENT_ID matches terraform output" \
  "$TF_CLIENT_ID" "$ACTUAL_CLIENT_ID"
assert_eq "EXPO_PUBLIC_COGNITO_USER_POOL_ID matches terraform output" \
  "$TF_POOL_ID" "$ACTUAL_POOL_ID"

echo ""
echo "========================================================"
echo "RUN BLOCK: required_env_vars_all_present"
echo "========================================================"
# Assert all expected keys are present in the file
REQUIRED_KEYS=(
  EXPO_PUBLIC_LAN_HOST
  EXPO_PUBLIC_API_BASE_URL
  EXPO_PUBLIC_COGNITO_CLIENT_ID
  EXPO_PUBLIC_COGNITO_USER_POOL_ID
  EXPO_PUBLIC_COGNITO_REGION
  EXPO_PUBLIC_COGNITO_DOMAIN
  EXPO_PUBLIC_COGNITO_ISSUER
  EXPO_PUBLIC_COGNITO_HOSTED_UI_BASE_URL
  EXPO_PUBLIC_COGNITO_REDIRECT_URI
  EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT
)
for KEY in "${REQUIRED_KEYS[@]}"; do
  VAL=$(grep "^${KEY}=" "$ENV_FILE" | cut -d'=' -f2- || true)
  assert_nonempty "key ${KEY} is present and non-empty" "$VAL"
done

echo ""
echo "========================================================"
echo "RUN BLOCK: always_run_trigger_causes_resync_on_second_apply"
echo "========================================================"
# SETUP: record mtime of .env.local before second apply
BEFORE_MTIME=$(stat -f "%m" "$ENV_FILE" 2>/dev/null || stat -c "%Y" "$ENV_FILE" 2>/dev/null)

echo "  .env.local mtime before second apply: ${BEFORE_MTIME}"

# ACTION: run a second terraform apply (no infrastructure changed — only always_run triggers)
echo "  Running second terraform apply to verify always_run trigger fires..."
APPLY2_OUTPUT=$(cd "$TF_DIR" && terraform apply -auto-approve 2>&1)

# Assert sync_frontend_env ran again (its output appears in apply log)
if echo "$APPLY2_OUTPUT" | grep -q "sync_frontend_env"; then
  echo "ASSERT PASS: null_resource.sync_frontend_env appeared in second apply output"
  PASS=$((PASS + 1))
else
  echo "ASSERT FAIL: null_resource.sync_frontend_env did NOT appear in second apply output"
  FAIL=$((FAIL + 1))
  FAILURES="${FAILURES}\n  - always_run_trigger_causes_resync_on_second_apply: sync_frontend_env not triggered"
fi

# Assert "Detected LAN IP" line is in the second apply output (script ran)
if echo "$APPLY2_OUTPUT" | grep -q "Detected LAN IP"; then
  echo "ASSERT PASS: 'Detected LAN IP' line appeared in second apply (script executed)"
  PASS=$((PASS + 1))
else
  echo "ASSERT FAIL: 'Detected LAN IP' line NOT in second apply output"
  FAIL=$((FAIL + 1))
  FAILURES="${FAILURES}\n  - always_run_trigger_causes_resync_on_second_apply: Detected LAN IP line missing"
fi

# Assert .env.local was rewritten (mtime changed or Wrote line appeared)
if echo "$APPLY2_OUTPUT" | grep -q "Wrote.*\.env\.local"; then
  echo "ASSERT PASS: 'Wrote .env.local' line appeared in second apply (file was rewritten)"
  PASS=$((PASS + 1))
else
  echo "ASSERT FAIL: 'Wrote .env.local' line NOT in second apply output"
  FAIL=$((FAIL + 1))
  FAILURES="${FAILURES}\n  - always_run_trigger_causes_resync_on_second_apply: Wrote .env.local line missing"
fi

# Assert LAN IP is still correct after the second apply
LAN_HOST_POST=$(grep '^EXPO_PUBLIC_LAN_HOST=' "$ENV_FILE" | cut -d'=' -f2)
assert_eq "EXPO_PUBLIC_LAN_HOST unchanged after second apply" "$LAN_HOST" "$LAN_HOST_POST"

echo ""
echo "========================================================"
echo "RUN BLOCK: api_gateway_reachable_via_localhost_path_url"
echo "========================================================"
# Integration: Verify the path-based LocalStack URL format is functionally
# correct by calling a protected route via localhost:4566 (LocalStack is
# published on 127.0.0.1:4566 only — the LAN IP is for mobile device access
# and is not routable from the same host machine).
# Expect 401 (Cognito authorizer active) confirming the API ID and stage
# embedded in EXPO_PUBLIC_API_BASE_URL are valid.
REST_API_ID_CHECK=$(echo "$ACTUAL_API_BASE_URL" | sed 's|http://[^/]*/restapis/||' | cut -d'/' -f1)
STAGE_CHECK=$(echo "$ACTUAL_API_BASE_URL" | sed 's|http://[^/]*/restapis/[^/]*/||' | cut -d'/' -f1)
LOCALHOST_URL="http://localhost:4566/restapis/${REST_API_ID_CHECK}/${STAGE_CHECK}/_user_request_"
PROTECTED_URL="${LOCALHOST_URL}/user/profile"
echo "  REST API ID from .env.local: ${REST_API_ID_CHECK}"
echo "  Stage from .env.local:       ${STAGE_CHECK}"
echo "  Calling protected route:     ${PROTECTED_URL}"
HTTP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "${PROTECTED_URL}" 2>/dev/null || echo "000")
echo "  HTTP status: ${HTTP_STATUS}"

# 401 = Cognito authorizer working, 403 = also acceptable (authorizer active)
if [[ "$HTTP_STATUS" == "401" || "$HTTP_STATUS" == "403" ]]; then
  echo "ASSERT PASS: protected route via path-based localhost URL returns ${HTTP_STATUS} (authorizer active, API ID and stage are correct)"
  PASS=$((PASS + 1))
else
  echo "ASSERT FAIL: protected route via path-based localhost URL returned ${HTTP_STATUS}, expected 401 or 403"
  FAIL=$((FAIL + 1))
  FAILURES="${FAILURES}\n  - api_gateway_reachable_via_localhost_path_url: expected 401/403, got ${HTTP_STATUS}"
fi

# Additionally assert that the REST_API_ID extracted from .env.local
# matches the terraform output directly.
TF_API_ID=$(cd "$TF_DIR" && terraform output -raw api_gateway_url 2>/dev/null | sed 's|http://||' | cut -d'.' -f1)
assert_eq "REST API ID in EXPO_PUBLIC_API_BASE_URL matches terraform output api_gateway_url" \
  "$TF_API_ID" "$REST_API_ID_CHECK"

echo ""
echo "========================================================"
echo "SUMMARY"
echo "========================================================"
echo "Total: $((PASS + FAIL)) | Passed: ${PASS} | Failed: ${FAIL}"
if [[ $FAIL -gt 0 ]]; then
  echo -e "Failed tests:${FAILURES}"
  exit 1
else
  echo "All tests passed."
  exit 0
fi
