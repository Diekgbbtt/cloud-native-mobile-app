# Developer Onboarding

After cloning this repository and deploying the infrastructure, follow these steps:

## 1. Deploy Infrastructure

```bash
cd terraform/environments/dev
terraform init
terraform apply --auto-approve
```

This deploys:
- AWS Cognito (User Pool + OAuth Client)
- DynamoDB tables
- API Gateway + Lambda functions
- ECS microservices
- S3 media buckets

## 2. Frontend Environment Setup (AUTOMATIC)

The project is configured to **automatically sync environment variables** from your Terraform deployment.

```bash
npm run ios        # Syncs env, then builds iOS
npm run web        # Syncs env, then builds web
npm run android    # Syncs env, then builds Android
npm run start      # Syncs env, then starts dev server
```

**What happens automatically:**
- ✅ Extracts API Gateway ID from Terraform outputs
- ✅ Detects your LAN IP (works for both localhost and physical devices)
- ✅ Generates `.env.local` with correct environment variables
- ✅ Updates API endpoint to the modern LocalStack format (compatible with v3.8.0+)

## 3. Manual Sync (if needed)

If you manually run `terraform apply` later, resync by running:

```bash
npm run sync-env
```

Or directly:

```bash
bash scripts/sync-frontend-env.sh
```

## 📝 Why This Automation Exists

- **LocalStack API Gateway format changed** from `/restapis/<id>/<stage>/_user_request_` (deprecated) to `/_aws/execute-api/<id>/<stage>` (v3.8.0+)
- **API Gateway IDs change** every time you run `terraform apply`
- **Cognito credentials change** after redeployment
- **LAN IP detection** allows testing on physical iOS devices on your network

## 🚨 Common Issues

### "NoneType object is not subscriptable" error
**Cause:** API endpoint format mismatch or wrong API ID  
**Fix:** Run `npm run sync-env` or rebuild app with correct npm script

### App can't reach API
**Check:** 
1. Is LocalStack running? `docker logs localstack-main`
2. Are you on the same network? (for physical devices)
3. Run `npm run sync-env` to update `.env.local`

### ".env.local: Invalid format"
**Cause:** Manually edited `.env.local` (it's auto-generated)  
**Fix:** Delete it and run `npm run sync-env`

## Testing

```bash
# iOS
npm run ios

# Web
npm run web

# After authentication, you should see the profile screen
```

---

**Key Takeaway:** Always use `npm run <platform>` instead of `expo run:<platform>` directly. The extra step is automatic and essential.
