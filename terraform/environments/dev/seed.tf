resource "null_resource" "seed_database" {
  triggers = {
    force_run = timestamp()
  }

  provisioner "local-exec" {
    interpreter = ["bash", "-c"]
    working_dir = path.module
    command     = <<-EOT
      set -euo pipefail
      COPYFILE_DISABLE=1 tar -C seed -cf - . | docker exec -i localstack-main sh -lc 'mkdir -p /seed && tar -xf - -C /seed'
      docker exec localstack-main python3 -c "import pathlib; [p.write_bytes(p.read_bytes().replace(b'\\r', b'')) for p in pathlib.Path('/seed').rglob('*') if p.is_file()]"
      docker exec localstack-main bash -lc 'bash /seed/seed.sh'
    EOT
  }

  depends_on = [
    null_resource.serialization_barrier,
    null_resource.build_microservice_images,
    module.dynamodb,
    module.media_storage
  ]
}

resource "null_resource" "seed_cognito_test_user" {
  triggers = {
    force_run = timestamp()
  }

  provisioner "local-exec" {
    interpreter = ["bash", "-c"]
    command     = <<-EOT
  docker exec localstack-main bash -lc '
    set -euo pipefail

    POOL_ID="${module.cognito.cognito_user_pool_id}"
    PASSWORD="TestPass123A"

    for i in $(seq -f "%03g" 0 30); do
      EMAIL="test.user$i@example.com"
      USERNAME="testuser$i"
      PK="USER#$i"

      echo "Creating user $USERNAME..."

      awslocal cognito-idp admin-create-user \
        --region eu-west-3 \
        --user-pool-id "$POOL_ID" \
        --username "$EMAIL" \
        --user-attributes Name=email,Value="$EMAIL" Name=email_verified,Value=true \
        --message-action SUPPRESS >/dev/null 2>&1 || true

      awslocal cognito-idp admin-set-user-password \
        --region eu-west-3 \
        --user-pool-id "$POOL_ID" \
        --username "$EMAIL" \
        --password "$PASSWORD" \
        --permanent >/dev/null

      awslocal dynamodb put-item \
        --region eu-west-3 \
        --table-name Users \
        --item "{
          \"PK\":{\"S\":\"$PK\"},
          \"SK\":{\"S\":\"PROFILE\"},
          \"username\":{\"S\":\"$USERNAME\"},
          \"email\":{\"S\":\"$EMAIL\"},
          \"account_type\":{\"S\":\"USER\"},
          \"visibility\":{\"S\":\"public\"},
          \"created_at\":{\"S\":\"2026-05-03T00:00:00Z\"}
        }" >/dev/null
    done

    # Seed e2e test user (ID=999) used by e2e tests
    awslocal cognito-idp admin-create-user \
      --region eu-west-3 \
      --user-pool-id "$POOL_ID" \
      --username "test.user@example.com" \
      --user-attributes Name=email,Value="test.user@example.com" Name=email_verified,Value=true \
      --message-action SUPPRESS >/dev/null 2>&1 || true

    awslocal cognito-idp admin-set-user-password \
      --region eu-west-3 \
      --user-pool-id "$POOL_ID" \
      --username "test.user@example.com" \
      --password "$PASSWORD" \
      --permanent >/dev/null

    awslocal dynamodb put-item \
      --region eu-west-3 \
      --table-name Users \
      --item "{
        \"PK\":{\"S\":\"USER#999\"},
        \"SK\":{\"S\":\"PROFILE\"},
        \"username\":{\"S\":\"testuser999\"},
        \"email\":{\"S\":\"test.user@example.com\"},
        \"account_type\":{\"S\":\"USER\"},
        \"visibility\":{\"S\":\"public\"},
        \"created_at\":{\"S\":\"2026-05-03T00:00:00Z\"}
      }" >/dev/null

    echo "Successfully seeded 31 users + e2e test user (ID=999)."
  '
EOT
  }

  depends_on = [
    module.cognito,
    module.dynamodb,
    null_resource.seed_database
  ]
}
