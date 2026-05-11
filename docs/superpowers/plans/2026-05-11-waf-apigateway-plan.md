# WAF v2 API Gateway Integration — Implementation Plan

**Spec:** `docs/superpowers/specs/2026-05-11-waf-apigateway-design.md`  
**File:** `terraform/modules/apigateway/apigateway.tf`

## Tasks

### Task 1: Rewrite aws_wafv2_web_acl block
- Add top-level `visibility_config` (metrics + sampling disabled)
- Add `visibility_config` to existing CommonRuleSet rule (priority 0)
- Insert KnownBadInputsRuleSet rule at priority 1 with `visibility_config`
- Add `visibility_config` to existing SQLiRuleSet rule (priority 2)
- Insert AmazonIpReputationList rule at priority 3 with `visibility_config`

### Task 2: Add aws_wafv2_web_acl_association resource
- Place after the existing `# WAF association to API gateway` comment
- `resource_arn = aws_api_gateway_stage.default.arn`
- `web_acl_arn  = aws_wafv2_web_acl.aws_api_gateway_waf.arn`

### Task 3: Validate and format
- `terraform fmt`
- `terraform validate`

### Task 4: Update README.md
- Add WAF rule group list to Operational Notes
