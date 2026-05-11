# WAF v2 Integration with API Gateway — Design Spec

**Date:** 2026-05-11  
**Branch:** security-hardening  
**Scope:** `terraform/modules/apigateway/apigateway.tf`  
**Approach:** All-in-module (Approach A)

---

## 1. Problem Statement

The existing `aws_wafv2_web_acl` definition in the apigateway module is incomplete:

- Missing `visibility_config` blocks (required by the Terraform AWS provider schema at both the resource level and each rule level — `terraform validate` fails without them).
- Missing two additional managed rule groups selected for this API's threat profile.
- Missing `aws_wafv2_web_acl_association` to bind the ACL to the API Gateway stage.

---

## 2. Rule Set

Final rule order after changes:

| Priority | Rule Group | Status | Notes |
|---|---|---|---|
| 0 | `AWSManagedRulesCommonRuleSet` | existing | `SizeRestrictions_BODY` overridden to `allow` — required to permit large media upload payloads |
| 1 | `AWSManagedRulesKnownBadInputsRuleSet` | **new** | Blocks Log4j, Spring4Shell, JavaDeserialization exploit patterns |
| 2 | `AWSManagedRulesSQLiRuleSet` | existing | No changes |
| 3 | `AWSManagedRulesAmazonIpReputationList` | **new** | Blocks IPs flagged as bots, botnets, and scanners by Amazon threat intelligence |

Default action: `allow` (WAF blocks only on matched rules).

---

## 3. `visibility_config` Handling

The Terraform AWS provider requires a `visibility_config` block at two levels:

1. The top-level `aws_wafv2_web_acl` resource.
2. Inside every `rule` block.

CloudWatch is not configured in this environment. Both `cloudwatch_metrics_enabled` and `sampled_requests_enabled` are set to `false` everywhere, satisfying the provider schema without any CloudWatch dependency. Each block receives a descriptive `metric_name` (required by schema even when metrics are disabled):

| Resource | `metric_name` |
|---|---|
| `aws_wafv2_web_acl` | `"api-gateway-waf"` |
| CommonRuleSet rule | `"common-rule-set"` |
| KnownBadInputsRuleSet rule | `"known-bad-inputs"` |
| SQLiRuleSet rule | `"sqli-rule-set"` |
| AmazonIpReputationList rule | `"ip-reputation-list"` |

---

## 4. WAF Association Wiring

```hcl
resource "aws_wafv2_web_acl_association" "api_gateway" {
  resource_arn = aws_api_gateway_stage.default.arn
  web_acl_arn  = aws_wafv2_web_acl.aws_api_gateway_waf.arn
}
```

- `aws_api_gateway_stage` exports an `arn` attribute in the format `arn:aws:apigateway:{region}::/restapis/{api_id}/stages/{stage_name}` — the exact format required by `wafv2_web_acl_association` for a REST API v1 stage.
- No manual ARN construction, no new data sources, no new variables.
- Dependency is implicit: Terraform derives from the attribute references that the stage and ACL must exist before the association is created. No explicit `depends_on` needed.
- Placed at the bottom of `apigateway.tf`, after the existing WAF ACL block.

---

## 5. Environmental Constraints

| Constraint | Status | Resolution |
|---|---|---|
| `visibility_config` is schema-required | Real | Minimal disabled blocks added everywhere |
| `SizeRestrictions_BODY` override must be preserved | Real | Kept on `AWSManagedRulesCommonRuleSet` — removing it would block media upload presigned URL request bodies |
| Stage ARN is the correct association target for REST API v1 | Real | `aws_api_gateway_stage.default.arn` is correct; HTTP API stages use a different ARN format |
| WAF ACL scope must be `REGIONAL` for API Gateway | Real | Already set correctly in existing definition |
| `AmazonIpReputationList` won't trigger in LocalStack dev | Informational | All dev requests originate from localhost — rule will not match locally but enforces correctly in production |
| LocalStack Pro supports WAFv2 emulation | Confirmed | No LocalStack-specific workarounds required |

---

## 6. Files Changed

| File | Change |
|---|---|
| `terraform/modules/apigateway/apigateway.tf` | Add `visibility_config` blocks; add `KnownBadInputsRuleSet` (priority 1) and `AmazonIpReputationList` (priority 3) rules; add `aws_wafv2_web_acl_association` resource |
| `terraform/modules/apigateway/README.md` | Add WAF rule group list to Operational Notes; note that `terraform test` plan-time tests do not cover WAF resources (no runtime required) |

---

## 7. Out of Scope

- CloudWatch metrics or sampled request logging (deferred until CloudWatch is configured).
- Rate-based rules or custom rule statements.
- WAF logging configuration.
- Changes to any microservice, ECS task definition, DynamoDB table, or frontend code.
