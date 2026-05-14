#!/usr/bin/env bash
set -euo pipefail

echo "Pruning stale Lambda images..."
docker image prune -f

echo "Creating Docker network (if not exists)..."
docker network create localstack-net 2>/dev/null || true

echo "Starting LocalStack Pro..."
docker run --rm -it \
  --network localstack-net \
  -p 127.0.0.1:4566:4566 \
  -p 127.0.0.1:4510-4559:4510-4559 \
  -p 127.0.0.1:443:443 \
  -e LOCALSTACK_AUTH_TOKEN="${LOCALSTACK_AUTH_TOKEN:?LOCALSTACK_AUTH_TOKEN is not set}" \
  -e AWS_ACCESS_KEY_ID=NO_CREDENTIAL_REQUIRED \
  -e AWS_SECRET_ACCESS_KEY=NO_CREDENTIAL_REQUIRED \
  -e MAIN_DOCKER_NETWORK=localstack-net \
  -e DISABLE_CORS_CHECKS=1 \
  --name localstack-main \
  -v /var/run/docker.sock:/var/run/docker.sock \
  localstack/localstack-pro
