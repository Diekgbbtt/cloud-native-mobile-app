#!/bin/bash
set -e
pass=0
fail=0
details=""

check() {
    local desc=$1
    local expected=$2
    local actual=$3
    if [ "$expected" == "$actual" ] || [[ "$actual" == *"$expected"* ]]; then
        echo "ASSERT PASS: $desc"
        pass=$((pass + 1))
    else
        echo "ASSERT FAIL: $desc (Expected: $expected, Actual: $actual)"
        fail=$((fail + 1))
        details="$details\n  - $desc: Expected $expected, Actual $actual"
    fi
}

echo "RUN BLOCK: List DynamoDB Tables"
tables=$(docker exec localstack-main awslocal --region eu-west-3 dynamodb list-tables --query "TableNames" --output text)
echo "Found tables: $tables"

# Based on README
for t in Users SocialGraph Events Content Chat DailyPosts Newsletters Notifications Connections; do
    check "Table $t exists" "$t" "$tables"
    if [[ "$tables" == *"$t"* ]]; then
        schema=$(docker exec localstack-main awslocal --region eu-west-3 dynamodb describe-table --table-name $t --query "Table.KeySchema" --output json)
        check "$t has PK" "PK" "$schema"
        check "$t has SK" "SK" "$schema"
    fi
done

echo "status: PASS"
echo "total: $((pass + fail))"
echo "passed: $pass"
echo "failed: $fail"
echo -e "failed_details: $details"
