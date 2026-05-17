#!/usr/bin/env bash
set -euo pipefail

# POOL_ID is injected via: docker exec -e POOL_ID=... localstack-main bash /seed/seed_cognito.sh
PASSWORD="TestPass123A"

get_sub() {
  local email="$1"
  awslocal cognito-idp admin-get-user \
    --region eu-west-3 \
    --user-pool-id "$POOL_ID" \
    --username "$email" \
    | python3 -c "import sys,json; attrs=json.load(sys.stdin)['UserAttributes']; print(next(a['Value'] for a in attrs if a['Name']=='sub'))"
}

create_cognito_user() {
  local email="$1"
  awslocal cognito-idp admin-create-user \
    --region eu-west-3 \
    --user-pool-id "$POOL_ID" \
    --username "$email" \
    --user-attributes Name=email,Value="$email" Name=email_verified,Value=true \
    --message-action SUPPRESS >/dev/null 2>&1 || true
  awslocal cognito-idp admin-set-user-password \
    --region eu-west-3 \
    --user-pool-id "$POOL_ID" \
    --username "$email" \
    --password "$PASSWORD" \
    --permanent >/dev/null
}

seed_user() {
  local sub="$1" username="$2" email="$3" lat="$4" lon="$5" radius="$6" acct="$7" vis="$8" pic="$9" ts="${10}"
  awslocal dynamodb put-item \
    --region eu-west-3 \
    --table-name Users \
    --item "{
      \"PK\":{\"S\":\"USER#$sub\"},
      \"SK\":{\"S\":\"PROFILE\"},
      \"username\":{\"S\":\"$username\"},
      \"email\":{\"S\":\"$email\"},
      \"location_lat\":{\"N\":\"$lat\"},
      \"location_lon\":{\"N\":\"$lon\"},
      \"location_updated_at\":{\"S\":\"2026-04-27T08:00:00Z\"},
      \"event_discovery_radius_km\":{\"N\":\"$radius\"},
      \"account_type\":{\"S\":\"$acct\"},
      \"visibility\":{\"S\":\"$vis\"},
      \"profile_picture_url\":{\"S\":\"http://localhost:4566/user-media/$pic\"},
      \"created_at\":{\"S\":\"$ts\"}
    }" >/dev/null
}

put_friendship() {
  local from_sub="$1" to_sub="$2" status="$3" ts="$4"
  # Always store status as "FRIENDS"; add close=true for CLOSE_FRIENDS entries so
  # _get_friend_ids (status="FRIENDS") and _get_close_friend_ids (close=true) both work.
  local close_field=""
  if [ "$status" = "CLOSE_FRIENDS" ]; then
    close_field=",\"close\":{\"BOOL\":true}"
  fi
  awslocal dynamodb put-item \
    --region eu-west-3 \
    --table-name SocialGraph \
    --item "{
      \"PK\":{\"S\":\"USER#$from_sub\"},
      \"SK\":{\"S\":\"FRIEND#$to_sub\"},
      \"status\":{\"S\":\"FRIENDS\"},
      \"created_at\":{\"S\":\"$ts\"}${close_field}
    }" >/dev/null
}

declare -A SUBS

echo "Creating Cognito users..."
create_cognito_user "emma@test.com";         SUBS[001]=$(get_sub "emma@test.com")
create_cognito_user "liam@test.com";         SUBS[002]=$(get_sub "liam@test.com")
create_cognito_user "sara@test.com";         SUBS[003]=$(get_sub "sara@test.com")
create_cognito_user "marco@test.com";        SUBS[004]=$(get_sub "marco@test.com")
create_cognito_user "julia@test.com";        SUBS[005]=$(get_sub "julia@test.com")
create_cognito_user "david@test.com";        SUBS[006]=$(get_sub "david@test.com")
create_cognito_user "nina@test.com";         SUBS[007]=$(get_sub "nina@test.com")
create_cognito_user "alex@test.com";         SUBS[008]=$(get_sub "alex@test.com")
create_cognito_user "sophia@test.com";       SUBS[009]=$(get_sub "sophia@test.com")
create_cognito_user "max@test.com";          SUBS[010]=$(get_sub "max@test.com")
create_cognito_user "luna@test.com";         SUBS[011]=$(get_sub "luna@test.com")
create_cognito_user "felix@test.com";        SUBS[012]=$(get_sub "felix@test.com")
create_cognito_user "ava@test.com";          SUBS[013]=$(get_sub "ava@test.com")
create_cognito_user "oliver@test.com";       SUBS[014]=$(get_sub "oliver@test.com")
create_cognito_user "mia@test.com";          SUBS[015]=$(get_sub "mia@test.com")
create_cognito_user "nexus@business.com";    SUBS[021]=$(get_sub "nexus@business.com")
create_cognito_user "coffee@business.com";   SUBS[022]=$(get_sub "coffee@business.com")
create_cognito_user "techhub@business.com";  SUBS[023]=$(get_sub "techhub@business.com")
create_cognito_user "wellness@business.com"; SUBS[024]=$(get_sub "wellness@business.com")
create_cognito_user "gallery@business.com";  SUBS[025]=$(get_sub "gallery@business.com")
create_cognito_user "p.alice@test.com";      SUBS[031]=$(get_sub "p.alice@test.com")
create_cognito_user "p.bob@test.com";        SUBS[032]=$(get_sub "p.bob@test.com")
create_cognito_user "p.carlos@test.com";     SUBS[033]=$(get_sub "p.carlos@test.com")
create_cognito_user "p.diana@test.com";      SUBS[034]=$(get_sub "p.diana@test.com")
create_cognito_user "p.evan@test.com";       SUBS[035]=$(get_sub "p.evan@test.com")
create_cognito_user "fiona@test.com";        SUBS[041]=$(get_sub "fiona@test.com")
create_cognito_user "gabriel@test.com";      SUBS[042]=$(get_sub "gabriel@test.com")
create_cognito_user "hannah@test.com";       SUBS[043]=$(get_sub "hannah@test.com")
create_cognito_user "isaac@test.com";        SUBS[044]=$(get_sub "isaac@test.com")
create_cognito_user "jenny@test.com";        SUBS[045]=$(get_sub "jenny@test.com")
create_cognito_user "alice@test.com";        SUBS[100]=$(get_sub "alice@test.com")
create_cognito_user "bob@test.com";          SUBS[200]=$(get_sub "bob@test.com")
create_cognito_user "charlie@test.com";      SUBS[300]=$(get_sub "charlie@test.com")
create_cognito_user "test.user@example.com"; SUBS[999]=$(get_sub "test.user@example.com")

echo "Seeding Users table..."
seed_user "${SUBS[001]}" "emma_zrh"          "emma@test.com"         "47.3769" "8.5417" "15"  "USER"       "public"  "001/photo.jpg"  "2026-02-01T10:00:00Z"
seed_user "${SUBS[002]}" "liam_wtd"          "liam@test.com"         "47.5024" "8.7237" "25"  "USER"       "public"  "002/photo.jpg"  "2026-02-03T10:00:00Z"
seed_user "${SUBS[003]}" "sara_bern"         "sara@test.com"         "46.9480" "7.4474" "20"  "USER"       "public"  "003/photo.jpg"  "2026-02-05T10:00:00Z"
seed_user "${SUBS[004]}" "marco_basel"       "marco@test.com"        "47.5596" "7.5886" "30"  "USER"       "public"  "004/photo.jpg"  "2026-02-07T10:00:00Z"
seed_user "${SUBS[005]}" "julia_sg"          "julia@test.com"        "47.4241" "9.3760" "25"  "USER"       "public"  "005/photo.jpg"  "2026-02-09T10:00:00Z"
seed_user "${SUBS[006]}" "david_lausanne"    "david@test.com"        "46.5197" "6.6323" "20"  "USER"       "public"  "006/photo.jpg"  "2026-02-11T10:00:00Z"
seed_user "${SUBS[007]}" "nina_lugano"       "nina@test.com"         "46.0051" "8.9516" "30"  "USER"       "public"  "007/photo.jpg"  "2026-02-13T10:00:00Z"
seed_user "${SUBS[008]}" "alex_geneve"       "alex@test.com"         "46.2022" "6.1432" "25"  "USER"       "public"  "008/photo.jpg"  "2026-02-15T10:00:00Z"
seed_user "${SUBS[009]}" "sophia_zrh_west"   "sophia@test.com"       "47.3700" "8.4800" "18"  "USER"       "public"  "009/photo.jpg"  "2026-02-17T10:00:00Z"
seed_user "${SUBS[010]}" "max_zrh_east"      "max@test.com"          "47.3750" "8.5800" "20"  "USER"       "public"  "010/photo.jpg"  "2026-02-19T10:00:00Z"
seed_user "${SUBS[011]}" "luna_influencer"   "luna@test.com"         "47.3769" "8.5417" "50"  "INFLUENCER" "public"  "011/photo.jpg"  "2026-01-15T10:00:00Z"
seed_user "${SUBS[012]}" "felix_fitness"     "felix@test.com"        "47.3700" "8.5400" "40"  "INFLUENCER" "public"  "012/photo.jpg"  "2026-01-20T10:00:00Z"
seed_user "${SUBS[013]}" "ava_travel"        "ava@test.com"          "47.5024" "8.7237" "100" "INFLUENCER" "public"  "013/photo.jpg"  "2026-01-10T10:00:00Z"
seed_user "${SUBS[014]}" "oliver_tech"       "oliver@test.com"       "46.9480" "7.4474" "60"  "INFLUENCER" "public"  "014/photo.jpg"  "2026-01-25T10:00:00Z"
seed_user "${SUBS[015]}" "mia_food"          "mia@test.com"          "47.3769" "8.5417" "45"  "INFLUENCER" "public"  "015/photo.jpg"  "2026-02-01T10:00:00Z"
seed_user "${SUBS[021]}" "nexus_agency"      "nexus@business.com"    "47.3769" "8.5417" "30"  "BUSINESS"   "public"  "021/logo.jpg"   "2026-01-01T10:00:00Z"
seed_user "${SUBS[022]}" "zrh_coffee_co"     "coffee@business.com"   "47.3700" "8.5400" "25"  "BUSINESS"   "public"  "022/logo.jpg"   "2026-01-05T10:00:00Z"
seed_user "${SUBS[023]}" "tech_hub_basel"    "techhub@business.com"  "47.5596" "7.5886" "40"  "BUSINESS"   "public"  "023/logo.jpg"   "2026-01-08T10:00:00Z"
seed_user "${SUBS[024]}" "wellness_spa_bern" "wellness@business.com" "46.9480" "7.4474" "35"  "BUSINESS"   "public"  "024/logo.jpg"   "2026-01-12T10:00:00Z"
seed_user "${SUBS[025]}" "art_gallery_sg"    "gallery@business.com"  "47.4241" "9.3760" "50"  "BUSINESS"   "public"  "025/logo.jpg"   "2026-01-18T10:00:00Z"
seed_user "${SUBS[031]}" "private_alice"     "p.alice@test.com"      "47.3769" "8.5417" "15"  "USER"       "private" "031/photo.jpg"  "2026-03-01T10:00:00Z"
seed_user "${SUBS[032]}" "private_bob"       "p.bob@test.com"        "47.3700" "8.5400" "20"  "USER"       "private" "032/photo.jpg"  "2026-03-03T10:00:00Z"
seed_user "${SUBS[033]}" "private_carlos"    "p.carlos@test.com"     "47.5024" "8.7237" "18"  "USER"       "private" "033/photo.jpg"  "2026-03-05T10:00:00Z"
seed_user "${SUBS[034]}" "private_diana"     "p.diana@test.com"      "47.3750" "8.5450" "12"  "USER"       "private" "034/photo.jpg"  "2026-03-07T10:00:00Z"
seed_user "${SUBS[035]}" "private_evan"      "p.evan@test.com"       "46.9480" "7.4474" "22"  "USER"       "private" "035/photo.jpg"  "2026-03-09T10:00:00Z"
seed_user "${SUBS[041]}" "mixed_fiona"       "fiona@test.com"        "47.4241" "9.3760" "25"  "USER"       "private" "041/photo.jpg"  "2026-03-11T10:00:00Z"
seed_user "${SUBS[042]}" "mixed_gabriel"     "gabriel@test.com"      "46.5197" "6.6323" "30"  "INFLUENCER" "private" "042/photo.jpg"  "2026-03-13T10:00:00Z"
seed_user "${SUBS[043]}" "mixed_hannah"      "hannah@test.com"       "46.0051" "8.9516" "28"  "USER"       "private" "043/photo.jpg"  "2026-03-15T10:00:00Z"
seed_user "${SUBS[044]}" "mixed_isaac"       "isaac@test.com"        "46.2022" "6.1432" "35"  "BUSINESS"   "private" "044/photo.jpg"  "2026-03-17T10:00:00Z"
seed_user "${SUBS[045]}" "mixed_jenny"       "jenny@test.com"        "47.3769" "8.5417" "20"  "USER"       "private" "045/photo.jpg"  "2026-03-19T10:00:00Z"
seed_user "${SUBS[100]}" "alice"             "alice@test.com"        "47.3769" "8.5417" "20"  "USER"       "public"  "100/photo1.jpg" "2026-03-05T10:00:00Z"
seed_user "${SUBS[200]}" "bob"               "bob@test.com"          "47.3700" "8.5400" "20"  "USER"       "public"  "200/photo2.jpg" "2026-03-09T10:00:00Z"
seed_user "${SUBS[300]}" "charlie"           "charlie@test.com"      "48.8566" "2.3522" "15"  "USER"       "public"  "300/photo3.jpg" "2026-03-10T10:00:00Z"

awslocal dynamodb put-item \
  --region eu-west-3 \
  --table-name Users \
  --item "{
    \"PK\":{\"S\":\"USER#${SUBS[999]}\"},
    \"SK\":{\"S\":\"PROFILE\"},
    \"username\":{\"S\":\"testuser999\"},
    \"email\":{\"S\":\"test.user@example.com\"},
    \"account_type\":{\"S\":\"USER\"},
    \"visibility\":{\"S\":\"public\"},
    \"created_at\":{\"S\":\"2026-05-03T00:00:00Z\"}
  }" >/dev/null

echo "Seeding SocialGraph table..."
put_friendship "${SUBS[001]}" "${SUBS[002]}" "FRIENDS"       "2026-02-05T12:00:00Z"
put_friendship "${SUBS[001]}" "${SUBS[010]}" "CLOSE_FRIENDS" "2026-02-10T09:00:00Z"
put_friendship "${SUBS[001]}" "${SUBS[011]}" "FRIENDS"       "2026-02-20T14:00:00Z"
put_friendship "${SUBS[002]}" "${SUBS[003]}" "FRIENDS"       "2026-02-08T11:00:00Z"
put_friendship "${SUBS[002]}" "${SUBS[013]}" "CLOSE_FRIENDS" "2026-02-15T10:00:00Z"
put_friendship "${SUBS[003]}" "${SUBS[004]}" "FRIENDS"       "2026-02-12T13:00:00Z"
put_friendship "${SUBS[003]}" "${SUBS[035]}" "CLOSE_FRIENDS" "2026-02-25T09:00:00Z"
put_friendship "${SUBS[004]}" "${SUBS[005]}" "FRIENDS"       "2026-02-14T10:00:00Z"
put_friendship "${SUBS[005]}" "${SUBS[006]}" "FRIENDS"       "2026-02-16T15:00:00Z"
put_friendship "${SUBS[006]}" "${SUBS[007]}" "CLOSE_FRIENDS" "2026-02-18T12:00:00Z"
put_friendship "${SUBS[007]}" "${SUBS[008]}" "FRIENDS"       "2026-02-20T11:00:00Z"
put_friendship "${SUBS[008]}" "${SUBS[009]}" "FRIENDS"       "2026-02-22T14:00:00Z"
put_friendship "${SUBS[009]}" "${SUBS[010]}" "FRIENDS"       "2026-02-24T10:00:00Z"
put_friendship "${SUBS[011]}" "${SUBS[012]}" "FRIENDS"       "2026-02-05T09:00:00Z"
put_friendship "${SUBS[011]}" "${SUBS[015]}" "CLOSE_FRIENDS" "2026-02-10T10:00:00Z"
put_friendship "${SUBS[011]}" "${SUBS[031]}" "FRIENDS"       "2026-03-05T11:00:00Z"
put_friendship "${SUBS[012]}" "${SUBS[014]}" "FRIENDS"       "2026-02-08T13:00:00Z"
put_friendship "${SUBS[012]}" "${SUBS[032]}" "CLOSE_FRIENDS" "2026-03-08T09:00:00Z"
put_friendship "${SUBS[013]}" "${SUBS[002]}" "FRIENDS"       "2026-02-12T14:00:00Z"
put_friendship "${SUBS[013]}" "${SUBS[009]}" "FRIENDS"       "2026-02-17T10:00:00Z"
put_friendship "${SUBS[014]}" "${SUBS[003]}" "FRIENDS"       "2026-02-15T11:00:00Z"
put_friendship "${SUBS[015]}" "${SUBS[001]}" "FRIENDS"       "2026-02-18T12:00:00Z"
put_friendship "${SUBS[021]}" "${SUBS[001]}" "FRIENDS"       "2026-02-20T10:00:00Z"
put_friendship "${SUBS[021]}" "${SUBS[011]}" "FRIENDS"       "2026-02-22T11:00:00Z"
put_friendship "${SUBS[022]}" "${SUBS[009]}" "CLOSE_FRIENDS" "2026-02-25T09:00:00Z"
put_friendship "${SUBS[022]}" "${SUBS[010]}" "FRIENDS"       "2026-02-28T14:00:00Z"
put_friendship "${SUBS[023]}" "${SUBS[004]}" "FRIENDS"       "2026-03-01T10:00:00Z"
put_friendship "${SUBS[024]}" "${SUBS[003]}" "FRIENDS"       "2026-03-03T11:00:00Z"
put_friendship "${SUBS[024]}" "${SUBS[035]}" "CLOSE_FRIENDS" "2026-03-08T09:00:00Z"
put_friendship "${SUBS[025]}" "${SUBS[005]}" "FRIENDS"       "2026-03-05T12:00:00Z"
put_friendship "${SUBS[031]}" "${SUBS[032]}" "CLOSE_FRIENDS" "2026-03-06T10:00:00Z"
put_friendship "${SUBS[031]}" "${SUBS[034]}" "FRIENDS"       "2026-03-10T11:00:00Z"
put_friendship "${SUBS[031]}" "${SUBS[011]}" "FRIENDS"       "2026-03-15T09:00:00Z"
put_friendship "${SUBS[032]}" "${SUBS[033]}" "CLOSE_FRIENDS" "2026-03-07T12:00:00Z"
put_friendship "${SUBS[032]}" "${SUBS[012]}" "FRIENDS"       "2026-03-12T10:00:00Z"
put_friendship "${SUBS[033]}" "${SUBS[034]}" "FRIENDS"       "2026-03-09T11:00:00Z"
put_friendship "${SUBS[034]}" "${SUBS[045]}" "CLOSE_FRIENDS" "2026-03-11T09:00:00Z"
put_friendship "${SUBS[035]}" "${SUBS[003]}" "CLOSE_FRIENDS" "2026-03-09T13:00:00Z"
put_friendship "${SUBS[041]}" "${SUBS[042]}" "FRIENDS"       "2026-03-12T10:00:00Z"
put_friendship "${SUBS[041]}" "${SUBS[013]}" "FRIENDS"       "2026-03-14T11:00:00Z"
put_friendship "${SUBS[042]}" "${SUBS[043]}" "CLOSE_FRIENDS" "2026-03-13T09:00:00Z"
put_friendship "${SUBS[043]}" "${SUBS[044]}" "FRIENDS"       "2026-03-14T12:00:00Z"
put_friendship "${SUBS[044]}" "${SUBS[042]}" "FRIENDS"       "2026-03-16T10:00:00Z"
put_friendship "${SUBS[045]}" "${SUBS[031]}" "CLOSE_FRIENDS" "2026-03-18T11:00:00Z"
put_friendship "${SUBS[100]}" "${SUBS[300]}" "FRIENDS"       "2026-03-10T12:00:00Z"
put_friendship "${SUBS[200]}" "${SUBS[300]}" "FRIENDS"       "2026-03-11T09:00:00Z"
put_friendship "${SUBS[100]}" "${SUBS[200]}" "FRIENDS"       "2026-03-12T08:00:00Z"
put_friendship "${SUBS[100]}" "${SUBS[999]}" "FRIENDS"       "2026-04-01T12:00:00Z"
put_friendship "${SUBS[999]}" "${SUBS[200]}" "FRIENDS"       "2026-04-01T12:00:00Z"
put_friendship "${SUBS[999]}" "${SUBS[300]}" "FRIENDS"       "2026-04-01T12:00:00Z"
put_friendship "${SUBS[100]}" "${SUBS[011]}" "FRIENDS"       "2026-04-02T10:00:00Z"
put_friendship "${SUBS[200]}" "${SUBS[012]}" "FRIENDS"       "2026-04-03T11:00:00Z"

echo "Patching Events table: replacing short IDs with real Cognito subs..."

patch_event_created_by() {
  local event_id="$1" new_sub="$2"
  awslocal dynamodb update-item \
    --region eu-west-3 \
    --table-name Events \
    --key "{\"PK\":{\"S\":\"EVENT#$event_id\"},\"SK\":{\"S\":\"METADATA\"}}" \
    --update-expression "SET created_by = :sub" \
    --expression-attribute-values "{\":sub\":{\"S\":\"$new_sub\"}}" >/dev/null
}

patch_participant() {
  local event_id="$1" old_short="$2" new_sub="$3" joined_at="$4"
  awslocal dynamodb delete-item \
    --region eu-west-3 \
    --table-name Events \
    --key "{\"PK\":{\"S\":\"EVENT#$event_id\"},\"SK\":{\"S\":\"PARTICIPANT#$old_short\"}}" >/dev/null
  awslocal dynamodb put-item \
    --region eu-west-3 \
    --table-name Events \
    --item "{
      \"PK\":{\"S\":\"EVENT#$event_id\"},
      \"SK\":{\"S\":\"PARTICIPANT#$new_sub\"},
      \"user_id\":{\"S\":\"$new_sub\"},
      \"joined_at\":{\"S\":\"$joined_at\"}
    }" >/dev/null
}

# Patch METADATA created_by fields
patch_event_created_by "001-spont-morning-run"    "${SUBS[001]}"
patch_event_created_by "002-long-yoga-sunday"     "${SUBS[002]}"
patch_event_created_by "003-spont-game-night"     "${SUBS[003]}"
patch_event_created_by "004-long-hiking-bernese"  "${SUBS[003]}"
patch_event_created_by "005-spont-coffee-basel"   "${SUBS[004]}"
patch_event_created_by "006-long-tech-conference" "${SUBS[005]}"
patch_event_created_by "007-spont-dinner-geneva"  "${SUBS[006]}"
patch_event_created_by "008-long-art-exhibition"  "${SUBS[007]}"
patch_event_created_by "009-spont-picnic-lugano"  "${SUBS[008]}"
patch_event_created_by "010-long-concert"         "${SUBS[009]}"
patch_event_created_by "011-spont-wine-tasting"   "${SUBS[010]}"
patch_event_created_by "012-long-cooking-class"   "${SUBS[011]}"
patch_event_created_by "013-spont-bike-ride"      "${SUBS[012]}"
patch_event_created_by "014-long-photography-walk" "${SUBS[013]}"
patch_event_created_by "015-spont-live-music"     "${SUBS[014]}"
patch_event_created_by "001-influencer-retreat"   "${SUBS[011]}"
patch_event_created_by "002-fitness-challenge"    "${SUBS[012]}"
patch_event_created_by "003-travel-tips"          "${SUBS[013]}"
patch_event_created_by "glbl-zrh-001"             "${SUBS[100]}"
patch_event_created_by "glbl-zrh-002"             "${SUBS[100]}"
patch_event_created_by "glbl-zrh-003"             "${SUBS[100]}"
patch_event_created_by "glbl-zrh-004"             "${SUBS[100]}"
patch_event_created_by "glbl-zrh-005"             "${SUBS[100]}"
patch_event_created_by "glbl-out-001"             "${SUBS[100]}"
patch_event_created_by "glbl-out-002"             "${SUBS[100]}"
patch_event_created_by "glbl-out-003"             "${SUBS[100]}"
patch_event_created_by "glbl-out-004"             "${SUBS[100]}"
patch_event_created_by "glbl-out-005"             "${SUBS[100]}"
patch_event_created_by "seed-long-001"            "${SUBS[100]}"
patch_event_created_by "seed-long-002"            "${SUBS[200]}"
patch_event_created_by "seed-long-003"            "${SUBS[100]}"

# Patch PARTICIPANT records (delete old short-ID SK, recreate with real sub SK)
patch_participant "glbl-zrh-001"         "011" "${SUBS[011]}" "2026-05-01T10:00:00Z"
patch_participant "glbl-zrh-001"         "031" "${SUBS[031]}" "2026-05-01T10:05:00Z"
patch_participant "glbl-zrh-002"         "012" "${SUBS[012]}" "2026-05-01T11:00:00Z"
patch_participant "glbl-zrh-002"         "032" "${SUBS[032]}" "2026-05-01T11:05:00Z"
patch_participant "glbl-zrh-003"         "015" "${SUBS[015]}" "2026-05-01T12:00:00Z"
patch_participant "glbl-zrh-003"         "001" "${SUBS[001]}" "2026-05-01T12:10:00Z"
patch_participant "001-influencer-retreat" "001" "${SUBS[001]}" "2026-05-02T09:00:00Z"
patch_participant "001-influencer-retreat" "015" "${SUBS[015]}" "2026-05-02T09:05:00Z"
patch_participant "002-fitness-challenge" "032" "${SUBS[032]}" "2026-05-02T09:30:00Z"
patch_participant "002-fitness-challenge" "200" "${SUBS[200]}" "2026-05-02T09:40:00Z"
patch_participant "003-spont-game-night" "035" "${SUBS[035]}" "2026-05-09T15:00:00Z"
patch_participant "003-spont-game-night" "034" "${SUBS[034]}" "2026-05-09T15:10:00Z"

echo "Successfully seeded all users and social graph."
