# Microservices Platform (LocalStack ECS Edition)

This project runs a full microservices architecture locally using:

- **LocalStack Pro** (ECS, Fargate, Cloud Map, networking)
- **Docker Compose** (for building images)
- **AWS CLI** (for ECS deployment)
- **ECS Services + Tasks** (one per microservice)
- **DynamoDB Local** (via LocalStack)
- **Automatic health checks** for all services

You get a realistic AWS‑style environment without deploying anything to the cloud.

---

## Architecture Overview

Each microservice runs as its own **ECS Fargate task** inside LocalStack:

- `user-service`
- `newsletter-service`
- `chat-service`
- `event-service`
- `feed-service`

LocalStack assigns each service a port.

DynamoDB tables are also created inside LocalStack.

---

## To run this:
Refer to step 6 in terraform/README.md

Everything is generated on terraform side.

