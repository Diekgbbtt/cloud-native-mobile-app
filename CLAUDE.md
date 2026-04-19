# CLAUDE.md - Team-2 Architecture & Setup Guide

**Last Updated:** April 18, 2026  
**Purpose:** Complete architectural and operational documentation for development, debugging, and feature implementation.

---

## 🎯 PROJECT OVERVIEW

**Project Name:** BUBBLE (Social Media + Event Discovery App)  
**Type:** Full-stack mobile & web application with microservices backend  
**Tech Stack:** React Native (Expo), FastAPI (Python), AWS (LocalStack emulation), Terraform  
**Deployment Target:** AWS (production) via LocalStack (development)  
**Current Status:** Multi-team sprint-based development

### Key Features
- **Authentication:** Google Sign-In + Cognito username/password
- **Social Feed:** Posts, stories, likes, comments
- **Event Discovery:** Real-time spontaneous events based on location
- **User Profiles:** Profile management, friend connections
- **Chat System:** Direct messaging between users
- **Newsletter:** Automated daily digests of friend activity
- **Anti-Lurker Mechanic:** Users must post daily to view feed

### Design Philosophy
- **Brutalist UI:** Bold rounded corners, dark theme (#000000 background)
- **Electric Brand:** Purple (#8B2CFF), blue (#3A86FF), white text
- **Mobile-First:** Expo for iOS/Android, React Native Web fallback

---

## 🏗️ ARCHITECTURE LAYERS

### Layer 1: Frontend (React Native + Expo)
```
app/
├── _layout.tsx              # Root layout with boot sequence & routing guard
├── context/AuthContext.tsx  # Global auth state, Cognito client, Google Sign-In config
├── login.tsx                # Username/password login (Cognito USER_PASSWORD_AUTH)
├── signup.tsx               # Registration screen
├── welcome.tsx              # Onboarding/splash screen
├── create-post.tsx          # Post creation screen
├── create-event.tsx         # Event creation screen
├── (tabs)/                  # Tab-based navigation
│   ├── _layout.tsx          # Bottom tab navigator
│   ├── Feed.tsx             # Main social feed (anti-lurker lock included)
│   ├── Discover.tsx         # Event discovery/recommendations
│   ├── Chats.tsx            # Chat list & messaging
│   ├── index.tsx            # Home/profile
│   └── profile.tsx          # User profile page
├── Chats.tsx                # Dedicated chat screen
└── __tests__/               # Jest tests for Auth, Google Sign-In
```

**Key Technologies:**
- **Routing:** Expo Router (file-based)
- **State Management:** React Context (AuthContext)
- **Auth:** @aws-sdk/client-cognito-identity-provider + @react-native-google-signin/google-signin
- **Location:** expo-location (for GPS coordinates during Google Sign-In)
- **HTTP:** Fetch API (native)
- **Testing:** Jest + React Native Testing Library

**Device Support:**
- **iOS:** Native build via `npx expo run:ios` (includes Google Sign-In)
- **Android:** Native build via `npx expo run:android` (includes Google Sign-In)
- **Expo Go (QR scan):** Google Sign-In hidden; username/password only
- **Web:** React Native Web fallback; Google Sign-In disabled

### Layer 2: Backend Microservices (FastAPI + Python)
```
microservices/
├── user/          # User management (PK: USER#{user_id})
│   ├── main.py    # Routes: /user/register, /user/profile, /user/presigned-url
│   └── dynamo.py  # DynamoDB + S3 client setup
├── feed/          # Social feed (PK: CONTENT#{content_id})
│   ├── main.py    # Routes: /feed/main, /feed/search, /feed/like, /feed/comment
│   └── dynamo.py  # Tables: users_table, content_table
├── chat/          # Messaging (PK: CHAT#{chat_id})
│   ├── main.py    # Routes: /chat/send, /chat/history
│   └── dynamo.py  # Table: chat_table
├── event/         # Event management (PK: EVENT#{event_id})
│   ├── main.py    # Routes: /event/create, /event/details, /event/media-url
│   └── dynamo.py  # Table: events_table
├── newsletter/    # Daily newsletters (PK: NEWSLETTER#{user_id})
│   ├── main.py    # Routes: /newsletter/send, /newsletter/settings
│   └── dynamo.py  # Table: newsletters_table
└── test/          # Shared test fixtures
    ├── conftest.py
    ├── pytest.ini
    ├── requirements.txt
    └── test_*.py  # Service-specific tests
```

**Service Routing Prefix Pattern:**
Each service uses FastAPI's `APIRouter(prefix="/<service>")` to namespace routes.
Example: `POST /user/register` calls the `user` service at port 3001.

**Database Access Pattern:**
Every service connects to DynamoDB via `dynamo.py` which:
1. Initializes boto3 client with LocalStack endpoint
2. Exports table references (users_table, content_table, etc.)
3. Sets up S3 client for media uploads

### Layer 3: Infrastructure & AWS Services (Terraform + LocalStack)
```
terraform/environments/dev/
├── main.tf                  # Provider, ECS, Docker image builds, module composition
├── seed.tf                  # DynamoDB seeding, Cognito test user provisioning
└── frontend_env_sync.tf     # Generates .env.local for frontend

terraform/modules/
├── cognito/                 # User Pool, App Client, API Gateway authorizer
├── dynamodb/                # All DynamoDB tables (Users, SocialGraph, Events, Content, Chat)
├── apigateway/              # REST API, resources, methods, Lambda integrations
├── media_storage/           # S3 buckets for user media (profile pics, post images)
├── microservices/           # ECS Fargate task definitions + services
└── google_auth_lambda/      # Dedicated Lambda for POST /auth/google
```

**AWS Services Used (via LocalStack):**
- **API Gateway:** REST API with 5 microservice integrations + Google Auth Lambda
- **Cognito:** User Pool (authentication), App Client (credentials)
- **DynamoDB:** 5 tables (Users, SocialGraph, Events, Content, Chat)
- **S3:** Media storage (profile pictures, post images, media buckets)
- **Lambda:** Google OAuth token exchange (google_auth handler)
- **ECS Fargate:** Running microservices in containers
- **CloudWatch:** Logging (optional, emulated by LocalStack)

---

## 🔐 AUTHENTICATION FLOW

### 1. Username/Password (Cognito Direct)
```
Frontend                          Cognito (LocalStack)
Login Screen
  ↓ (username, password)
AuthContext.signIn()
  ↓ InitiateAuthCommand
Cognito User Pool → Validates
  ↓ AuthenticationResult
AuthContext stores: token (IdToken)
  ↓
user state updated → Navigate to Feed
```

**Flow Details:**
- `USER_PASSWORD_AUTH` flow from @aws-sdk/client-cognito-identity-provider
- User must confirm account (handled via `AdminConfirmSignUpCommand`)
- Tokens: IdToken (JWT for auth), AccessToken (for API calls), RefreshToken (renewal)

### 2. Google Sign-In (Google → Lambda → Cognito)
```
Frontend (iOS/Android)          Lambda                   Cognito
Google Sign-In UI
  ↓ (user taps button)
GoogleSignin.signIn()
  ↓ (returns idToken)
Request foreground GPS location
  ↓ (lat, lon)
POST /auth/google
  {idToken, location_lat, location_lon}
                                ↓ (Verify Google Token)
                                Dev-bypass: Extract claims
                                  - user_id (sub)
                                  - email
                                  - first_name, last_name, picture
                                ↓ (Check/Create Cognito User)
                                AdminGetUser by email
                                If not found: AdminCreateUser
                                ↓ (Generate Cognito Tokens)
                                AdminInitiateAuth (ADMIN_USER_PASSWORD_AUTH)
                                ↓
                                Create DynamoDB Profile
                                  PK: USER#{google_sub}
                                  SK: PROFILE
                                ↓
Response 200 {
  user_id, email, first_name, last_name,
  profile_picture_url,
  IdToken, AccessToken, RefreshToken, ExpiresIn
}
                                                      ←
                                                    Backend
                                                      ↖
Frontend: parseResponse() → setUser()
Navigate to Feed
```

**Google Sign-In Limitations:**
- Requires **native build** (`npx expo run:ios` or `npx expo run:android`)
- **Hidden in Expo Go:** `Constants.appOwnership === 'expo'` check hides button
- **Web disabled:** Google SDK requires premium license; falls back to username/password
- **Location required:** GPS coordinates mandatory for auth (uses expo-location)

**Authorization Header Format:**
All authenticated API calls:
```
Authorization: Bearer {IdToken}
```

---

## 💾 DATABASE SCHEMA (DynamoDB)

### Table: Users
```
PK: USER#{user_id}
SK: PROFILE

Attributes:
- user_id (string) - Google sub or generated ID
- username (string) - Unique identifier
- email (string) - Contact email
- first_name, last_name (string)
- profile_picture_url (string)
- location_lat, location_lon (number - Decimal)
- event_discovery_radius_km (number)
- account_type (string) - "PERSONAL" / "BUSINESS"
- created_at (ISO 8601 timestamp)
- auth_provider (string) - "google" / "cognito"
- google_sub (string) - Google ID (if auth_provider=google)

Global Secondary Indexes (GSI):
- EmailIndex: PK = email, SK = user_id (for duplicate checking)
- UsernameIndex: PK = username, SK = user_id
```

### Table: SocialGraph
```
PK: USER#{user_id}
SK: FRIEND#{friend_id}

Attributes:
- action (string) - "ADD", "REMOVE", "BLOCK"
- status (string) - "PENDING", "ACCEPTED", "BLOCKED"
- is_close_friend (boolean)
- created_at (ISO 8601 timestamp)

Use: Friend lists, connection graph, social discovery
```

### Table: Content
```
PK: USER#{user_id}
SK: CONTENT#{content_id}

Attributes:
- content_id (string) - UUID
- text (string) - Post content
- image_url (string) - Presigned S3 URL
- likes_count (number)
- comments_count (number)
- created_at (ISO 8601 timestamp)
- updated_at (ISO 8601 timestamp)

GSI:
- CreatedAtIndex: PK = created_at, SK = content_id (for timeline queries)

Use: Social feed, post storage, engagement metrics
```

### Table: Events
```
PK: EVENT#{event_id}
SK: METADATA

Attributes:
- event_id (string) - UUID
- created_by (string) - user_id
- title (string)
- description (string)
- location_lat, location_lon (number)
- start_time (ISO 8601 timestamp)
- end_time (ISO 8601 timestamp)
- event_type (string) - "SPONTANEOUS", "PLANNED", "SCHEDULED"
- attendees (list of user_ids)
- status (string) - "ACTIVE", "COMPLETED", "CANCELLED"

GSI:
- LocationIndex: PK = location_area, SK = start_time (for geo-queries)
- CreatedByIndex: PK = created_by, SK = created_at

Use: Event discovery, "Live Ping" spontaneous events
```

### Table: Chat
```
PK: CHAT#{chat_id}
SK: MSG#{timestamp}#{sender_id}

Attributes:
- text (string) - Message content
- sender_id (string)
- created_at (ISO 8601)
- read_at (ISO 8601 or null)

Use: Direct messaging, group chat history

Note: One-to-one chats use CHAT#{user_id}__{friend_id}
```

### Query Patterns (Critical for Feature Development)
| Feature | Query |
|---------|-------|
| Get user profile | GetItem: PK=USER#{user_id}, SK=PROFILE |
| Get friend list | Query: PK=USER#{user_id}, SK begins with FRIEND# |
| Get user's posts | Query: PK=USER#{user_id}, SK begins with CONTENT# |
| Get chat history | Query: PK=CHAT#{chat_id}, sorted by SK (timestamp) |
| Get timeline | Query: CreatedAtIndex order by created_at DESC |
| Find events nearby | Query: LocationIndex with geo boundaries |

---

## 🔌 API STRUCTURE

### API Gateway Setup
- **Base URL (dev):** `http://localhost:4566/_aws/execute-api/{API_ID}/api`
- **Provider:** LocalStack Pro (emulates AWS API Gateway)
- **Authorizer:** Cognito User Pool (validates IdToken for protected routes)

### Service Routing
All services behind API Gateway with Lambda proxy integration.

```
POST /auth/google ──────→ google_auth Lambda (unprotected, public)
GET/POST /user/* ───────→ user service (Port 3001, Cognito protected)
GET/POST /feed/* ───────→ feed service (Port 3002, Cognito protected)
GET/POST /chat/* ───────→ chat service (Port 3005, Cognito protected)
GET/POST /event/* ──────→ event service (Port 3004, Cognito protected)
GET/POST /newsletter/* ─→ newsletter service (Port 3003, Cognito protected)
```

### Google Auth Lambda Response Contract
```json
Success (HTTP 200):
{
  "user_id": "string (Google sub)",
  "email": "string",
  "first_name": "string",
  "last_name": "string",
  "profile_picture_url": "string",
  "IdToken": "string (JWT)",
  "AccessToken": "string (JWT)",
  "RefreshToken": "string (JWT)",
  "ExpiresIn": 3600,
  "is_new_user": boolean
}

Error (HTTP 400/401/500):
{
  "error": "string (human-readable message)",
  "code": "MISSING_ENV_VARS | VALIDATION_ERROR | INTERNAL_ERROR"
}
```

---

## 🐋 DEPLOYMENT & LOCALSTACK SETUP

### Prerequisites
```bash
# Required tools
docker               # Container runtime
terraform ≥1.0      # Infrastructure as Code
npm (node 18+)       # Frontend package manager
```

### Step 1: Start LocalStack
```bash
# Create network for service discovery
docker network create localstack-net

# Run LocalStack Pro container (MUST be named localstack-main)
docker run --rm -it \
  --network localstack-net \
  -p 127.0.0.1:4566:4566 \
  -p 127.0.0.1:4510-4559:4510-4559 \
  -p 127.0.0.1:443:443 \
  -e LOCALSTACK_AUTH_TOKEN=<your-token> \
  -e AWS_ACCESS_KEY_ID=NO_CREDENTIAL_REQUIRED \
  -e AWS_SECRET_ACCESS_KEY=NO_CREDENTIAL_REQUIRED \
  -e MAIN_DOCKER_NETWORK=localstack-net \
  -e EXTRA_CORS_ALLOWED_ORIGINS=http://localhost:8081 \
  --name localstack-main \
  -v /var/run/docker.sock:/var/run/docker.sock \
  localstack/localstack-pro

# Or if already installed:
LOCALSTACK_EXTRA_CORS_ALLOWED_ORIGINS="*" localstack start -d
```

**LocalStack Port Mapping:**
- `4566`: Main service port (API Gateway, DynamoDB, S3, etc.)
- `4510-4559`: Lambda debug ports
- `443`: HTTPS emulation

### Step 2: Deploy Infrastructure with Terraform
```bash
cd terraform/environments/dev
terraform init      # Initialize Terraform state
terraform apply     # Provision all AWS resources
```

**What `terraform apply` does:**
1. Creates DynamoDB tables (Users, SocialGraph, Events, Content, Chat)
2. Provisions Cognito User Pool with test user (test.user@example.com)
3. Creates API Gateway with 5 microservice integrations
4. Builds Docker images for all microservices
5. Launches ECS Fargate tasks (one per service)
6. Deploys google_auth Lambda function
7. Outputs API Gateway URL + credentials to Terraform outputs
8. Generates `.env.local` for frontend via `frontend_env_sync.tf`

**Terraform Outputs Used by Frontend:**
```
cognito_client_id           # For Cognito SDK
cognito_user_pool_id        # For Cognito SDK
api_gateway_url             # For API calls
api_gateway_id              # For /auth/google Lambda deployment
cognito_domain              # For OAuth flows
```

### Step 3: Sync Frontend Environment
```bash
cd team-2
npm run sync-env

# OR manually run:
bash scripts/sync-frontend-env.sh
```

**Generated `.env.local`:**
```bash
EXPO_PUBLIC_API_BASE_URL=http://localhost:4566/_aws/execute-api/{API_ID}/api
EXPO_PUBLIC_COGNITO_CLIENT_ID={CLIENT_ID}
EXPO_PUBLIC_COGNITO_USER_POOL_ID={POOL_ID}
EXPO_PUBLIC_COGNITO_REGION=eu-west-3
EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT=http://localhost:4566
# ... more vars
```

**Important:** This script also redeploys API Gateway to ensure `/auth/google` endpoint is active.

### Step 4: Start Frontend
```bash
# iOS (native build with Google Sign-In support)
npm run ios

# Android (native build with Google Sign-In support)
npm run android

# Expo Go (QR scan on physical device, no Google Sign-In)
npm run start

# Web (React Native Web, no Google Sign-In)
npm run web

# Plain dev server (before native build)
npm start

# All scripts auto-run npm run sync-env first
```

**Bootstrap Flow After `npm run ios`:**
1. Syncs environment variables
2. Rebuilds native iOS app
3. Launches iOS Simulator
4. Shows Bubble boot screen (2.5 second brutalist boot animation)
5. Routes to Login/Welcome based on auth state

### Credentials for Testing
```
Username: test.user@example.com
Password: TestPass123A
```
(Provisioned by Terraform seed.tf)

---

## 🛠️ DEVELOPMENT WORKFLOW

### Making a Feature Change

#### Frontend Feature
```bash
# 1. Edit screen/component file
vim app/Discover.tsx

# 2. Start dev server (auto-syncs env)
npm start

# 3. Fast refresh on save (JS-only changes)
# For native builds after initial setup:
npx expo start

# 4. Run tests
npm test app/Discover.tsx
```

#### Backend API Feature (Microservice)
```bash
# 1. Edit service code
vim microservices/feed/main.py
vim microservices/feed/dynamo.py

# 2. Rebuild and redeploy service
terraform apply -target="module.microservices_feed"

# 3. Watch logs
docker logs -f localstack-main 2>&1 | grep feed

# 4. Test endpoint
curl -H "Authorization: Bearer {token}" \
  http://localhost:4566/_aws/execute-api/{api_id}/api/feed/main?user_id=user123
```

#### Infrastructure Change
```bash
# 1. Edit Terraform code
vim terraform/modules/dynamodb/dynamodb.tf

# 2. Plan changes
terraform plan

# 3. Apply
terraform apply

# 4. Resync frontend env (if outputs changed)
npm run sync-env
```

### Debugging Workflows

#### Auth Issues
```bash
# 1. Check Cognito connection
docker logs localstack-main 2>&1 | tail -100

# 2. Verify Cognito user exists
aws cognito-idp admin-get-user \
  --user-pool-id {POOL_ID} \
  --username test.user@example.com \
  --endpoint-url http://localhost:4566 \
  --region eu-west-3

# 3. Test token exchange
curl -X POST http://localhost:4566/_aws/execute-api/{api_id}/api/auth/google \
  -H "Content-Type: application/json" \
  -d '{"idToken": "fake_token", "location_lat": 0, "location_lon": 0}'

# 4. Check Lambda logs for [INIT], [VERIFY_TOKEN], [COGNITO_USER] tags
docker logs localstack-main 2>&1 | grep -E "\[INIT\]|\[VERIFY_TOKEN\]|\[COGNITO_USER\]"
```

#### Microservice Issues
```bash
# 1. Check if service is running
docker ps | grep feed

# 2. Check service logs
docker logs -f localstack-main 2>&1 | grep -i "feed\|ERROR"

# 3. Verify DynamoDB table existence
aws dynamodb describe-table \
  --table-name Content \
  --endpoint-url http://localhost:4566 \
  --region eu-west-3

# 4. Scan table for test data
aws dynamodb scan --table-name Users \
  --endpoint-url http://localhost:4566 \
  --region eu-west-3
```

#### Frontend Network Issues
```bash
# If app can't reach API:
1. Verify .env.local exists: cat .env.local
2. Check EXPO_PUBLIC_API_BASE_URL is correct
3. Run: npm run sync-env
4. Rebuild: npm run ios (forces fresh app instance)

# Monitor frontend API calls:
- Open console in simulator
- Look for fetch requests and responses
- Check for CORS errors
```

---

## 📁 KEY FILE LOCATIONS

| File/Folder | Purpose |
|-------------|---------|
| `app/context/AuthContext.tsx` | Global auth state, Cognito client, Google Sign-In config |
| `app/_layout.tsx` | Root router, boot sequence, navigation guard |
| `app/login.tsx`, `app/signup.tsx` | Auth screens |
| `app/(tabs)/Feed.tsx` | Main social feed with anti-lurker lock |
| `app/(tabs)/Discover.tsx` | Event discovery screen |
| `app/(tabs)/Chats.tsx` | Chat list |
| `app/(tabs)/profile.tsx` | User profile |
| `app/__tests__/` | Jest test files (Auth tests, mocks) |
| `microservices/*/main.py` | FastAPI routes per service |
| `microservices/*/dynamo.py` | DynamoDB/S3 client initialization |
| `terraform/environments/dev/main.tf` | Terraform provider, ECS, module composition |
| `terraform/environments/dev/seed.tf` | DynamoDB seeding, Cognito user provisioning |
| `terraform/modules/cognito/` | Cognito User Pool provisioning |
| `terraform/modules/dynamodb/` | DynamoDB table definitions |
| `terraform/modules/dynamodb/db_schema.mermaid` | Database entity diagram |
| `terraform/modules/google_auth_lambda/lambda/google_auth/handler.py` | Google OAuth Lambda handler |
| `terraform/modules/apigateway/` | API Gateway resources & integrations |
| `constants/theme.ts` | Brand colors, typography system |
| `app/DESIGN_SYSTEM.md` | Design tokens, component styling |
| `scripts/sync-frontend-env.sh` | Environment variable sync script |
| `.env.local` | Generated frontend env vars (auto-created, ignored by git) |

---

## 🧪 TESTING STRATEGY

### Frontend Tests (Jest + React Native Testing Library)
```bash
# Run all tests
npm test

# Run with coverage
npm test -- --coverage

# Watch mode
npm test -- --watch
```

**Test Files:**
- `app/__tests__/AuthContext.*.test.tsx` - Cognito sign-in, Google Sign-In
- `app/__tests__/LoginScreen.*.test.tsx` - Login screen UI

**Test Modes:**
- `.test.tsx` - Standard tests
- `.expoGo.test.tsx` - Google Sign-In disabled (Expo Go simulation)
- `.nullOwnership.test.tsx` - Native build simulation

### Backend Tests (pytest + moto)
```bash
cd microservices/test
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pytest -v

# Or per service
pytest test_feed_service.py -v
pytest test_chat_service.py -v
```

**Key Testing Points:**
- DynamoDB queries work with moto mock
- Service routes return expected responses
- Error handling for missing data
- Token validation in protected routes

---

## ⚠️ COMMON ISSUES & SOLUTIONS

### Issue: "NoneType object is not subscriptable"
**Cause:** Unsafe environment variable access at Lambda boot time  
**Solution:** Lambda handler uses `os.environ.get("VAR", default)` with validation in `lambda_handler()`

### Issue: App can't reach API
**Cause 1:** Wrong API Gateway URL format (old vs. new LocalStack format)  
**Solution:** Run `npm run sync-env` to auto-detect and regenerate `.env.local`

**Cause 2:** LocalStack container not running  
**Solution:** `docker ps | grep localstack-main` and restart if needed

**Cause 3:** Wrong LAN IP for physical device testing  
**Solution:** Edit `scripts/sync-frontend-env.sh` to use `detect_lan_ip()` function

### Issue: Google Sign-In button missing
**Cause:** Running in Expo Go (`Constants.appOwnership === 'expo'`)  
**Solution:** Use native build: `npx expo run:ios` or `npx expo run:android`

### Issue: Cognito user "UNCONFIRMED"
**Cause:** Account not verified after signup  
**Solution:** Login attempt triggers verification prompt, call `AdminConfirmSignUpCommand` to confirm

### Issue: "Stage already exists" during terraform apply
**Cause:** API Gateway stage not fully destroyed  
**Solution:** 
```bash
terraform destroy -target="module.google_auth_lambda.aws_api_gateway_stage.google_auth_stage"
terraform apply
```

### Issue: DynamoDB seeding not working
**Cause:** LocalStack container not mounted to host Docker socket  
**Solution:** Ensure `-v /var/run/docker.sock:/var/run/docker.sock` in Docker run command

### Issue: Microservice container not starting
**Cause:** Port conflict or image build failed  
**Solution:** 
```bash
docker ps -a | grep team-2  # Check if exited
docker logs <container_id>  # See error
terraform apply -target="module.microservices_feed"  # Rebuild
```

---

## 🔄 DEVELOPMENT CYCLE SPEEDUPS

### Fast Frontend Iteration
```bash
npm start          # Watch + fast refresh
# Edit JS/TSX → Auto-reload on save (no rebuild needed)
# For native changes, run: npx expo prebuild --clean && npm run ios
```

### Fast Backend Iteration
```bash
# Edit microservice Python code
vim microservices/feed/main.py

# Rebuild just that service (5-10 seconds)
terraform apply -target="module.microservices_feed"

# Watch logs in real-time
docker logs -f localstack-main 2>&1 | grep feed
```

### Resetting Everything
```bash
# Destroy all infrastructure
terraform destroy

# Stop LocalStack
docker stop localstack-main

# Restart LocalStack + deploy
docker run ... localstack/localstack-pro &
sleep 5
terraform apply
npm run sync-env
npm start
```

---

## 📊 ENVIRONMENT VARIABLES REFERENCE

### Frontend (.env.local - Auto-Generated)
```
EXPO_PUBLIC_API_BASE_URL          # API Gateway URL (http://localhost:4566/...)
EXPO_PUBLIC_COGNITO_CLIENT_ID     # Cognito App Client ID
EXPO_PUBLIC_COGNITO_USER_POOL_ID  # Cognito User Pool ID
EXPO_PUBLIC_COGNITO_REGION        # AWS region (eu-west-3)
EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT # Cognito service endpoint (localhost:4566)
EXPO_PUBLIC_LAN_HOST              # localhost (or LAN IP for physical devices)
```

### Lambda Environment (Terraform-Managed)
```
COGNITO_USER_POOL_ID   # From cognito module output
COGNITO_CLIENT_ID      # From cognito module output
GOOGLE_CLIENT_ID       # Set to 'dev-bypass' in dev environment
USERS_TABLE            # DynamoDB table name
DYNAMODB_ENDPOINT      # http://host.docker.internal:4566
COGNITO_ENDPOINT       # http://host.docker.internal:4566
AWS_REGION             # eu-west-3
```

### Microservice Environment (Terraform-Managed)
```
USERS_TABLE            # DynamoDB table reference
CONTENT_TABLE
EVENTS_TABLE
CHAT_TABLE
S3_BUCKET_NAME
DYNAMODB_ENDPOINT      # http://host.docker.internal:4566
AWS_REGION
AWS_ACCESS_KEY_ID      # test (LocalStack doesn't validate)
AWS_SECRET_ACCESS_KEY  # test
```

---

## 🎨 DESIGN SYSTEM QUICK REFERENCE

### Colors
| Name | Value | Usage |
|------|-------|-------|
| Background | #000000 | Page/screen background |
| Purple (Primary) | #8B2CFF | Buttons, highlights, CTAs |
| Blue (Accent) | #3A86FF | Secondary actions |
| White | #FFFFFF | Primary text |
| Light Text | #A0A0A0 | Secondary text |
| Grey | #444444 | Disabled/muted |
| Red (Danger) | #E53935 | Destructive actions |

### Typography
| Style | Weight | Size | Use |
|-------|--------|------|-----|
| H1 | 900 | 32px | Major headings |
| H2 | 800 | 28px | Section titles |
| H3 | 800 | 24px | Card titles |
| Body | 500 | 16px | Regular content |
| Caption | 600 | 14px | Small labels |

### Spacing & Radius
| Name | Value | Use |
|------|-------|-----|
| Small radius | 12px | Badges, small elements |
| Medium radius | 20px | Buttons, pills |
| Large radius | 28px | Cards, containers |
| XL radius | 36px | Tab indicators |
| Full radius | 999px | Circles (avatars) |

---

## 📞 QUICK REFERENCE: WHO OWNS WHAT

| Component | Owner | Language |
|-----------|-------|----------|
| Frontend UI/Auth | Frontend team | TypeScript + React Native |
| Feed/Social Logic | Backend team | Python (feed service) |
| User Management | Backend team | Python (user service) |
| Chat System | Backend team | Python (chat service) |
| Event Discovery | Backend team | Python (event service) |
| Infrastructure | DevOps/Backend | Terraform |
| Database Schema | Backend/DevOps | Terraform (DynamoDB) |
| Tests | All teams | Jest (frontend), pytest (backend) |
| Design System | Frontend/Design | TypeScript + Documentation |

---

## 🚀 PRODUCTION DEPLOYMENT (High-Level)

When deploying to production AWS:

1. **Switch Terraform target:** Change `terraform/environments/prod/main.tf` provider endpoint (real AWS regions)
2. **Use real AWS credentials:** Set `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` for real AWS
3. **Update Cognito OAuth settings:** Google Client ID/Secret for production OAuth app
4. **Update API Gateway domain:** Point to production domain (not localhost:4566)
5. **Run:** `cd terraform/environments/prod && terraform init && terraform apply`
6. **Update frontend:** Set `EXPO_PUBLIC_API_BASE_URL` to production API Gateway
7. **Build release app:** `eas build --platform ios --profile production`

---

## � MORNING NEWSLETTER FEATURE

**Status:** ✅ PRODUCTION READY (Phase 1-2 complete, Code Review Complete)  
**Last Updated:** April 18, 2026  
**Owner:** Backend + Frontend teams

### Feature Overview

The **Morning Newsletter** is an end-to-end feature that aggregates friend activity (posts and events) from the last 24 hours and delivers it in a newspaper-style UI at 8:30 AM local time. Key characteristics:

- **Time-gated:** Only accessible after 8:30 AM in user's local timezone
- **Cached:** Compiled once per day, subsequent views return cached version
- **Personalized:** Shows up to 15 close friends based on social graph
- **Event-aware:** Displays spontaneous events with location, attendees, and photos
- **Brutalist design:** Dark theme (#000000), purple (#8B2CFF) accents, bold typography

### API Endpoints

**Base Route:** `/newsletter` (FastAPI router, port 3003)

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/daily?user_id={id}` | Lazy-generate & return morning newsletter | Bearer token |
| GET | `/settings?user_id={id}` | Fetch user's newsletter preferences | Bearer token |
| POST | `/settings` | Update newsletter friend selections | Bearer token |

**Response Models:**

```python
MorningNewsletterPayload:
  - newsletter_id: str
  - user_id: str
  - date: str (YYYY-MM-DD, local date)
  - generated_at_utc: str (ISO 8601)
  - user_local_time: str (HH:MM format)
  - friends_data: list[FriendNewsletterData]
  - metadata: NewsletterMetadata

FriendNewsletterData:
  - friend_id: str
  - friend_name: str
  - friend_avatar_url: Optional[str]
  - daily_post: Optional[DailyPostData]
  - events: list[EventData]

DailyPostData:
  - content_id: str
  - post_text: str
  - image_url: Optional[str]
  - created_at: str (ISO 8601)
  - likes_count: int

EventData:
  - event_id: str
  - title: str
  - description: Optional[str]
  - location_lat/lon: float
  - location_name: Optional[str]
  - event_type: str ("SPONTANEOUS", "PLANNED", "SCHEDULED")
  - start_time: str (ISO 8601)
  - cover_image_url: Optional[str]
  - attendees_count: int

NewsletterSettings:
  - friend_ids: list[str] (up to 15)
  - is_enabled: bool
  - timezone: str (e.g., "America/New_York")
```

### Database Schema

**Table:** Newsletters  
**PK:** `NEWSLETTER#{user_id}`  
**SK:** `DATE#{YYYY-MM-DD}` (user's local date, not UTC)  
**TTL:** 30 days via `ttl` attribute

**Item Structure:**
```python
{
  "PK": "NEWSLETTER#user-123",
  "SK": "DATE#2026-04-18",
  "newsletter_id": "NEWSLETTER#user-123#2026-04-18",
  "generated_at_utc": "2026-04-18T12:30:45.123456Z",
  "user_local_time": "08:30",
  "friends_data": [
    {
      "friend_id": "friend-456",
      "friend_name": "Alice",
      "friend_avatar_url": "https://s3.example.com/...",
      "daily_post": {...DailyPostData...},
      "events": [...EventData...]
    }
  ],
  "metadata": {
    "total_friends_featured": 3,
    "total_posts": 3,
    "total_events": 5,
    "caching_ttl_days": 30
  },
  "ttl": 1745000000  # Unix timestamp (30 days from generation)
}
```

### Frontend UI Components

**Location:** `app/(tabs)/Newsletter.tsx` (700+ lines)

#### Layout Structure
- **NewsletterHeader:** Brutalist split title "YOUR / NEWSLETTER" + date/time
- **MetadataBar:** Friend count, post count, event count (pill-styled badges)
- **FriendSection:** For each friend:
  - Avatar (48x48px, rounded)
  - Name + handle
  - DailyPostDisplay (toggle image ↔ caption)
  - EventCardList
- **NewsletterUnavailable:** Pre-8:30 AM screen with countdown
- **ErrorState:** With retry button
- **EmptyState:** "Your friends haven't posted yet"

#### State Management
```typescript
const [newsletter, setNewsletter] = useState<MorningNewsletterPayload | null>(null);
const [loading, setLoading] = useState(false);
const [error, setError] = useState<string | null>(null);
const [refreshing, setRefreshing] = useState(false);
const [unavailable, setUnavailable] = useState(false);
```

#### Key Interactions
- **Pull-to-refresh:** `RefreshControl` component triggers re-fetch
- **Image toggle:** Press image to toggle between image/caption view
- **Event details:** Expandable event cards with photos
- **Focus-based fetch:** `useFocusEffect` loads newsletter when tab focused

### Backend Implementation

**Key Files:**
- `microservices/newsletter/main.py` (504 lines) - FastAPI service, core logic
- `microservices/newsletter/dynamo.py` - DynamoDB client setup
- `microservices/newsletter/notifications_stub.py` - Notification interface (decoupled)

**Helper Functions:**
- `get_user_timezone(user_id)` - Fetch from Users table, fallback UTC
- `is_newsletter_time(user_id, 8, 30)` - Check if past 8:30 AM local time
- `get_top_friends(user_id, 15)` - Query SocialGraph, limit 15
- `get_friend_posts_24h(friend_id)` - Query Content table, last 24h, most recent first
- `get_friend_events_24h(friend_id)` - Query Events table, last 24h, created_at filter
- `compile_morning_newsletter(user_id)` - Main aggregation logic

**Timezone Implementation:**
- Uses `zoneinfo.ZoneInfo` for timezone conversions
- Stored timezone in Users table `timezone` field
- Local date used for cache key (fixes UTC boundary issues)
- 08:30 AM check uses local time conversion

**Caching Logic:**
- On first request after 8:30 AM, compile fresh newsletter
- Store in Newsletters table with user's local date
- Subsequent requests same day return cached version
- TTL enables automatic cleanup after 30 days

### Code Review & Quality

**Critical Bugs Fixed (Phase 1 Complete):**
- ✅ **Decimal Serialization:** Added DecimalEncoder for DynamoDB Decimal types
- ✅ **Timezone Cache Key:** Now uses local date instead of UTC date
- ✅ **Events Query:** Replaced hasattr check with proper try/except for GSI
- ✅ **Response Models:** Added type hints and response_model annotations
- ✅ **Date Filter Consistency:** Posts and events both filter by created_at (24h window)

**Audit Details:** See [CODE_REVIEW_AUDIT.md](CODE_REVIEW_AUDIT.md)

### Development & Testing

#### Testing the Feature (Local)
```bash
# 1. Ensure LocalStack + Terraform are running
docker ps | grep localstack-main
terraform apply

# 2. Start frontend dev server
npm start

# 3. Open Newsletter tab (might show unavailable if before 8:30 AM)
# To test time-gate bypass: Edit app/(tabs)/Newsletter.tsx 
# and set const FORCE_AVAILABLE = true for testing

# 4. Test API directly
curl -H "Authorization: Bearer {idToken}" \
  'http://localhost:4566/_aws/execute-api/{api_id}/api/newsletter/daily?user_id=test-user'

# 5. Check backend logs
docker logs localstack-main 2>&1 | grep -i "newsletter\|Compiling"
```

#### Unit Tests (Backend)
```bash
cd microservices/test
pytest test_newsletter_service.py -v
```

### Known Limitations & Future Work

- **Single timezone per user:** Would need to handle DST transitions
- **Fixed friend limit:** 15 friends hardcoded, could be user-configurable
- **No read receipts:** Doesn't track if user viewed newsletter
- **No analytics:** Could track daily engagement metrics
- **Manual friend selection:** Could auto-rank by interaction frequency
- **No scheduled notifications:** Only time-gated, no push notifications yet

### Quick Troubleshooting

| Issue | Solution |
|-------|----------|
| Newsletter shows "not ready" | Check user's timezone in Users table, verify server time |
| "Decimal is not JSON serializable" | Server has old newsletter/main.py; redeploy with `terraform apply` |
| Missing friend posts | Verify Content table has data with created_at >= now - 24h |
| Events not showing | Check Events table CreatedByIndex GSI exists, verify created_at filtering |
| Cache not working | Check TTL is enabled on Newsletters table, verify DynamoDB timestamp format |

---

## �📚 FURTHER READING

- **Design System:** See [app/DESIGN_SYSTEM.md](app/DESIGN_SYSTEM.md)
- **Data Contract:** See [DATA_CONTRACT.md](DATA_CONTRACT.md)
- **Deployment Guide:** See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)
- **Onboarding:** See [ONBOARDING.md](ONBOARDING.md)
- **Database Schema:** See [terraform/modules/dynamodb/db_schema.mermaid](terraform/modules/dynamodb/db_schema.mermaid)

---

**Generated for Claude AI assistance on April 2, 2026**
