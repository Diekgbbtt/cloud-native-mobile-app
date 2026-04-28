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
    TEST_USERNAME="test.user@example.com"
    TEST_PASSWORD="TestPass123A"

    awslocal cognito-idp admin-create-user \
      --region eu-west-3 \
      --user-pool-id "$POOL_ID" \
      --username "$TEST_USERNAME" \
      --user-attributes Name=email,Value="$TEST_USERNAME" Name=email_verified,Value=true \
      --temporary-password TempPass123A \
      --message-action SUPPRESS >/dev/null 2>&1 || true

    awslocal cognito-idp admin-set-user-password \
      --region eu-west-3 \
      --user-pool-id "$POOL_ID" \
      --username "$TEST_USERNAME" \
      --password "$TEST_PASSWORD" \
      --permanent >/dev/null

    awslocal dynamodb put-item \
      --region eu-west-3 \
      --table-name Users \
      --item "{\"PK\":{\"S\":\"USER#999\"},\"SK\":{\"S\":\"PROFILE\"},\"username\":{\"S\":\"test.user\"},\"email\":{\"S\":\"$TEST_USERNAME\"},\"first_name\":{\"S\":\"test\"},\"last_name\":{\"S\":\"user\"},\"location_lat\":{\"N\":\"47.3769\"},\"location_lon\":{\"N\":\"8.5417\"},\"location_updated_at\":{\"S\":\"2026-04-27T08:00:00Z\"},\"event_discovery_radius_km\":{\"N\":\"20\"},\"account_type\":{\"S\":\"USER\"},\"visibility\":{\"S\":\"public\"},\"profile_picture_url\":{\"S\":\"http://localhost:4566/user-media/999/photo1.jpg\"},\"created_at\":{\"S\":\"2026-03-18T00:00:00Z\"}}" >/dev/null
  '
EOT
  }

  depends_on = [
    module.cognito,
    null_resource.seed_database
  ]
}
