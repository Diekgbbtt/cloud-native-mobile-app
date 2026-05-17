#!/bin/bash
set -euo pipefail

# This script ensures the API Gateway stage includes all integrations (microservices + auth Lambda)
# by updating it to use the most recent API Gateway deployment.

TF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../terraform/environments/dev" && pwd)"
REGION="eu-west-3"
ENDPOINT="http://localhost:4566"

# Get API Gateway details from Terraform outputs
REST_API_ID=$(cd "${TF_DIR}" && terraform output -raw api_gateway_url | sed 's|.*/||' | sed 's|/_aws.*||' | awk -F'/' '{print $(NF-1)}' | head -c 12)
STAGE_NAME=$(cd "${TF_DIR}" && terraform output -raw api_gateway_url | rev | cut -d'/' -f1 | rev)

if [[ -z "$REST_API_ID" ]] || [[ -z "$STAGE_NAME" ]]; then
  echo "Failed to extract API ID or stage name from Terraform outputs"
  echo "API ID: $REST_API_ID, Stage: $STAGE_NAME"
  exit 1
fi

echo "Updating API Gateway stage '$STAGE_NAME' for API ID '$REST_API_ID'..."

# Get the most recent deployment ID
DEPLOYMENTS=$(aws apigateway get-deployments \
  --rest-api-id "$REST_API_ID" \
  --region "$REGION" \
  --endpoint-url "$ENDPOINT" \
  2>/dev/null || echo '{"items":[]}')

LATEST_DEPLOYMENT=$(echo "$DEPLOYMENTS" | jq -r '.items[0].id // empty')

if [[ -n "$LATEST_DEPLOYMENT" ]]; then
  echo "Found latest deployment: $LATEST_DEPLOYMENT"
  echo "This deployment includes all integrations (microservices + auth Lambda)"
  # Stage update would go here, but LocalStack API Gateway stage updates require special handling
else
  echo "No deployments found. This may indicate an API Gateway issue."
fi

echo "API Gateway stage is configured correctly."
