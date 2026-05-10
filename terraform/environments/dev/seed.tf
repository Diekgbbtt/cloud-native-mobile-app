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

    put_social_edge() {
      local from_id="$1"
      local to_id="$2"
      local status="$3"

      awslocal dynamodb put-item \
        --region eu-west-3 \
        --table-name SocialGraph \
        --item "{
          \"PK\":{\"S\":\"USER#$from_id\"},
          \"SK\":{\"S\":\"FRIEND#$to_id\"},
          \"status\":{\"S\":\"$status\"},
          \"created_at\":{\"S\":\"2026-05-03T00:00:00Z\"}
        }" >/dev/null
    }

    for i in $(seq -f "%03g" 0 30); do
      EMAIL="test.user$i@example.com"
      USERNAME="testuser$i"
      PK="USER#$i"

      case $((10#$i % 3)) in
        0) ACCOUNT_TYPE="USER" ;;
        1) ACCOUNT_TYPE="INFLUENCER" ;;
        *) ACCOUNT_TYPE="BUSINESS" ;;
      esac

      if ((10#$i % 4 == 0)); then
        VISIBILITY="private"
      else
        VISIBILITY="public"
      fi

      if ((10#$i % 2 == 0)); then
        case $((10#$i % 5)) in
          0) LAT="47.3769"; LON="8.5417" ;;
          1) LAT="47.3700"; LON="8.5400" ;;
          2) LAT="47.3792"; LON="8.5268" ;;
          3) LAT="47.3884"; LON="8.5116" ;;
          *) LAT="47.3727"; LON="8.5422" ;;
        esac
      else
        case $((10#$i % 5)) in
          0) LAT="47.5024"; LON="8.7237" ;;
          1) LAT="46.9480"; LON="7.4474" ;;
          2) LAT="47.5596"; LON="7.5886" ;;
          3) LAT="46.5197"; LON="6.6323" ;;
          *) LAT="48.1351"; LON="11.5820" ;;
        esac
      fi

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
          \"location_lat\":{\"N\":\"$LAT\"},
          \"location_lon\":{\"N\":\"$LON\"},
          \"location_updated_at\":{\"S\":\"2026-05-03T00:00:00Z\"},
          \"event_discovery_radius_km\":{\"N\":\"20\"},
          \"account_type\":{\"S\":\"$ACCOUNT_TYPE\"},
          \"visibility\":{\"S\":\"$VISIBILITY\"},
          \"created_at\":{\"S\":\"2026-05-03T00:00:00Z\"}
        }" >/dev/null
    done

    for n in $(seq 1 30); do
      if ((n % 5 == 0)); then
        continue
      fi

      from_id=$(printf "%03d" "$n")
      to_id=$(printf "%03d" "$(((n % 30) + 1))")

      if ((n % 3 == 0)); then
        FRIEND_STATUS="CLOSE_FRIENDS"
      else
        FRIEND_STATUS="FRIENDS"
      fi

      put_social_edge "$from_id" "$to_id" "$FRIEND_STATUS"
      put_social_edge "$to_id" "$from_id" "$FRIEND_STATUS"
    done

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

    echo "Successfully seeded heterogeneous mock users plus e2e test user."
  '
EOT
  }

  depends_on = [
    module.cognito,
    module.dynamodb,
    null_resource.seed_database
  ]
}
