# Microservices Platform (LocalStack ECS Edition)

This project runs a full microservices architecture locally using LocalStack Pro ECS Fargate. All microservices are deployed and started automatically by `terraform apply` — there is no separate Docker Compose or manual container start step.

---

## Architecture Overview

Each microservice is a FastAPI app running as its own ECS Fargate task inside LocalStack:

| Service | Port | Responsibilities |
|---|---|---|
| `user` | 3001 | Registration, profile, search, social graph, presigned S3 upload URL |
| `feed` | 3002 | Main feed, search, like, comment |
| `newsletter` | 3003 | Daily newsletter, friend selection, settings |
| `event` | 3004 | Create event, event details, media upload URL |
| `chat` | 3005 | Send message, chat history |
| `dailypost` | 3006 | Create daily posts, media upload (presigned S3), share with friends, morning feed delivery |

Each service has two source files: `main.py` (FastAPI routes with an `APIRouter(prefix="/<service>")`) and `dynamo.py` (DynamoDB/S3 client setup via environment variables).

After `terraform apply`, all services are reachable at `localhost:<port>` on the host.

---

## Deployment

Microservices are deployed entirely via Terraform. See `terraform/README.md` for full instructions.

```bash
cd terraform/environments/dev
terraform init
terraform apply
```

`terraform apply` builds Docker images for all 6 services, provisions ECS task definitions and services in LocalStack, and starts the containers. LocalStack ECS emulates Fargate by running the containers directly on the host Docker daemon (mounted via `/var/run/docker.sock`).

### Image rebuild behaviour

The build step uses content-hash triggers on source files. An `external` data source additionally checks whether each Docker image is present on the host daemon at plan time — if any image is missing (e.g. after a `docker image prune`), the build provisioner is forced to re-execute on the next `terraform apply`, even if source files have not changed.

---

## Unit Testing

Tests use `moto` to mock AWS — no LocalStack required.

```bash
cd microservices/test
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Run all tests
pytest

# Run a single service
pytest test_user_service.py
pytest test_chat_service.py

# Run a single test
pytest test_user_service.py::TestRegister::test_register_success -v
```

### Test structure

| File | Service covered |
|---|---|
| `test_user_service.py` | user |
| `test_feed_service.py` | feed |
| `test_newsletter_service.py` | newsletter |
| `test_event_service.py` | event |
| `test_chat_service.py` | chat |
| `test_dailypost_service.py` | dailypost |

`conftest.py` provides `autouse` fixtures that spin up moto mocks and create all DynamoDB tables and S3 buckets before each test. Each service fixture dynamically imports the FastAPI app into the test process by manipulating `sys.path` and force-reloading modules so moto patches take effect.

