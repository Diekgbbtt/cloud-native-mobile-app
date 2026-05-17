# Bubble — Documentation Wiki

Welcome to the Bubble social media platform wiki. Bubble is a location-aware social app with daily posting windows, real-time event discovery, end-to-end encrypted group chats, and a daily newsletter.

---

## Wiki Pages

| Page | Description |
|---|---|
| [Architecture Overview](./Architecture-Overview.md) | System design, service boundaries, data flow diagrams |
| [API Reference](./API-Reference.md) | Complete endpoint documentation for all 8 microservices |
| [Frontend Guide](./Frontend-Guide.md) | React Native / Expo app structure, screens, context providers |
| [Infrastructure Guide](./Infrastructure-Guide.md) | Terraform modules, LocalStack setup, deployment pipeline |
| [Encryption & Security](./Encryption-Security.md) | E2E encryption design, key management, threat model |
| [Notification System](./Notification-System.md) | WebSocket, push notifications, Lambda dispatchers |
| [Development Guide](./Development-Guide.md) | Setup, testing, code conventions, contributing |
| [How to Run (Deployment)](./How-To-Run.md) | Containerization, Terraform orchestration, and Mobile App launch instructions |

---

## Quick Reference

### Test credentials (LocalStack dev)
```
Email:    test.user@example.com
Password: TestPass123A
```

### Service ports (local)
```
User        :3001    Feed        :3002    Newsletter  :3003
Event       :3004    Chat        :3005    Daily Post  :3006
Social      :3007    Location    :3008
```

### Key commands
```bash
# Start LocalStack
export LOCALSTACK_AUTH_TOKEN=<token>
bash scripts/start-localstack.sh

# Deploy everything
cd terraform/environments/dev && terraform apply --auto-approve

# Run app
npm start --clear

# Run backend tests
cd microservices/test && pytest

# Run frontend tests
npm test
```

---

## Tech Stack at a Glance

| Layer | Technology |
|---|---|
| Mobile | React Native + Expo 54 (TypeScript) |
| Backend | FastAPI + Python 3.11 (8 microservices) |
| Database | DynamoDB (8 tables) |
| Storage | S3 (4 buckets) |
| Auth | AWS Cognito + Google OAuth |
| Real-time | API Gateway WebSocket v2 |
| Scheduling | EventBridge cron |
| Access control | Cedar ABAC (Verified Permissions) |
| Infrastructure | Terraform + LocalStack Pro |
| CI/CD | GitHub Actions |
