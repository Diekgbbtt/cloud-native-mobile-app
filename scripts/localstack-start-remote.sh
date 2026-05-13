#!/usr/bin/env bash
# LocalStack startup script for the remote test server.
# Run this on the server before terraform apply.
# Requires: Docker Engine >= 20.10, LOCALSTACK_AUTH_TOKEN set in environment.

set -euo pipefail

if [[ -z "${LOCALSTACK_AUTH_TOKEN:-}" ]]; then
  echo "ERROR: LOCALSTACK_AUTH_TOKEN is not set. Export it before running this script."
  exit 1
fi

docker rm -f localstack-main 2>/dev/null || true

docker run -d \
  --name localstack-main \
  --add-host host.docker.internal:host-gateway \
  -e LOCALSTACK_AUTH_TOKEN="${LOCALSTACK_AUTH_TOKEN}" \
  -e ECS_DOCKER_FLAGS="--add-host host.docker.internal:host-gateway" \
  -p 0.0.0.0:4566:4566 \
  -p 0.0.0.0:4510:4510 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  localstack/localstack-pro:latest

echo "Waiting for LocalStack to be ready..."
until docker exec localstack-main awslocal s3 ls >/dev/null 2>&1; do
  sleep 2
done
echo "LocalStack is ready."
