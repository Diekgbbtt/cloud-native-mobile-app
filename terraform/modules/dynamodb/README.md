# NoSQL Database Schema and Deployment Guide

## 1. NoSQL Database Overview and Schema Design

### 1.1 Brief Overview of NoSQL (DynamoDB)

NoSQL databases differ from traditional relational databases in several ways:

- **Schema flexibility**: data items do not need to follow a rigid schema.
- **Horizontal scalability**: designed to scale across distributed infrastructure.
- **Query-driven modeling**: data models are designed around access patterns rather than normalized entity relationships.
- **Denormalization**: related information is often stored together to avoid joins.

In **Amazon DynamoDB**, tables typically use a **composite primary key**:

```
PK (Partition Key)
SK (Sort Key)
```

- **Partition Key (PK)** determines where data is stored.
- **Sort Key (SK)** allows multiple related items to be stored under the same partition and queried efficiently.

Example pattern:

```
PK = USER#123
SK = FRIEND#456
```

This means *user 123 has a friendship relation with user 456*.

---

## 1.2 DynamoDB Tables

The system is implemented using the following DynamoDB tables:

- Users
- SocialGraph
- Events
- Content
- Chat
- DailyPosts
- Newsletters
- Notifications
- Connections

Each table stores **multiple entity types** using structured PK/SK prefixes.

---

### Users Table

**GSIs**: `SKIndex` — hash_key=`SK`, projection=ALL. Enables reverse lookups by sort key (e.g. find all `PROFILE` items, or all items with a given SK prefix across partitions).

#### Key Schema

```
PK = USER#{user_id}
SK = PROFILE
```

#### Example Item

```json
{
  "PK": "USER#123",
  "SK": "PROFILE",
  "username": "alice",
  "email": "alice@example.com",
  "location_lat": 47.3769,
  "location_lon": 8.5417,
  "location_updated_at": "2026-04-27T08:00:00Z",
  "event_discovery_radius_km": 20,
  "account_type": "USER",
  "created_at": "2026-03-05T10:00:00Z"
}
```

`location_updated_at` is refreshed by the `PATCH /user/location` endpoint (called from the FE `LocationContext` on app foreground / 5 min interval / 200 m movement). Treated as stale after 24 h by the feed and ping-dispatcher distance gates.

---

### SocialGraph Table

Managed exclusively by the `social` microservice (port 3007). Every relationship is stored as **two symmetric items** — one for each direction — so each user can query their own `PK` to see all their relationships without a GSI.

#### Key Schema

```
PK = USER#{user_id}
SK = FRIEND#{friend_id}
```

#### Status values

| `status` | Meaning |
|---|---|
| `PENDING` | Friend request sent but not yet answered. `initiated_by` field holds the requester's `user_id`. Present on both sides. |
| `FRIENDS` | Request accepted. `initiated_by` is removed. Present on both sides. |

A rejected or deleted relationship removes both items entirely — no tombstone record is kept.

#### Example Items

Pending request (alice → bob):

```json
{ "PK": "USER#alice", "SK": "FRIEND#bob",   "status": "PENDING", "initiated_by": "alice", "created_at": "2026-03-31T10:00:00Z" }
{ "PK": "USER#bob",   "SK": "FRIEND#alice", "status": "PENDING", "initiated_by": "alice", "created_at": "2026-03-31T10:00:00Z" }
```

After acceptance:

```json
{ "PK": "USER#alice", "SK": "FRIEND#bob",   "status": "FRIENDS", "created_at": "2026-03-31T10:00:00Z" }
{ "PK": "USER#bob",   "SK": "FRIEND#alice", "status": "FRIENDS", "created_at": "2026-03-31T10:00:00Z" }
```

---

### Content Table

Stores Daily Plans and Event Media.

#### DailyPlan

##### Key Schema

```
PK = USER#{user_id}
SK = DAILYPLAN#{date}
```

##### Example

```json
{
  "PK": "USER#123",
  "SK": "DAILYPLAN#2026-03-05",
  "type": "DAILY_PLAN",
  "media_url": "s3://dailyplans/123/plan.jpg",
  "text_content": "Working today then drinks tonight 🍻",
  "created_at": "2026-03-05T08:00:00Z",
  "expires_at": 1770000000
}
```

#### Event Media

##### Key Schema

```
PK = EVENT#{event_id}
SK = MEDIA#{timestamp}
```

##### Example

```json
{
  "PK": "EVENT#987",
  "SK": "MEDIA#1710001111",
  "media_type": "IMAGE",
  "uploader_id": "123",
  "s3_url": "s3://event-media/987/photo1.jpg",
  "thumbnail_url": "s3://event-media/987/thumb1.jpg",
  "created_at": "2026-03-05T19:00:00Z"
}
```

---

### Events Table

**GSIs**:
- `EventScopeStartIndex` — hash_key=`event_scope`, range_key=`start_time`, projection=ALL. Supports geo/time discovery queries.
- `CreatedByTimeIndex` — hash_key=`created_by`, range_key=`start_time`, projection=ALL. Supports fetching events created by a specific user in chronological order.
- `EventGeohashIndex` — hash_key=`geohash5`, range_key=`start_time`, projection=ALL. Geohash-based proximity discovery (precision-5 ≈ 5 km cell). Read paths that don't traverse the friend graph (e.g. future "events near me" queries) can scan the caller's cell and 8 neighbours, then filter by Haversine distance.
- `GlobalEventsTimeIndex` — hash_key=`is_global`, range_key=`start_time`, projection=ALL. Supports fetching globally visible events chronologically.

#### Event Metadata

##### Key Schema

```
PK = EVENT#{event_id}
SK = METADATA
```

##### Example

```json
{
  "PK": "EVENT#987",
  "SK": "METADATA",
  "created_by": "123",
  "event_type": "SPONTANEOUS",
  "title": "Drinks tonight",
  "place": {
    "name": "Sky Bar",
    "formatted_address": "Sky Bar, Zurich",
    "city": "Zurich",
    "country": "Switzerland",
    "source": "geoapify"
  },
  "location_lat": 47.38,
  "location_lon": 8.54,
  "geohash5": "u0qjd",
  "is_global": "true",
  "participant_limit": 8,
  "start_time": "2026-03-05T20:00:00Z",
  "visibility": "FRIEND_CIRCLE",
  "created_at": "2026-03-05T17:00:00Z"
}
```

#### Event Participant

##### Key Schema

```
PK = EVENT#{event_id}
SK = PARTICIPANT#{user_id}
```

##### Example

```json
{
  "PK": "EVENT#987",
  "SK": "PARTICIPANT#456",
  "status": "GOING",
  "joined_at": "2026-03-05T18:00:00Z"
}
```

---

### Chat Table

#### Chat Metadata

##### Key Schema

```
PK = CHAT#{chat_id}
SK = METADATA
```

##### Example

```json
{
  "PK": "CHAT#321",
  "SK": "METADATA",
  "type": "EVENT",
  "event_id": "987",
  "anchor_user_id": "123",
  "created_at": "2026-03-05T18:30:00Z"
}
```

#### Chat Participant

##### Key Schema

```
PK = CHAT#{chat_id}
SK = PARTICIPANT#{user_id}
```

##### Example

```json
{
  "PK": "CHAT#321",
  "SK": "PARTICIPANT#456",
  "role": "MEMBER",
  "joined_at": "2026-03-05T18:35:00Z"
}
```

#### Chat Message

##### Key Schema

```
PK = CHAT#{chat_id}
SK = MSG#{iso_timestamp}#{sender}
```

The SK includes both the timestamp and sender so messages from the same sender never overwrite each other. DynamoDB sorts items by SK lexicographically, so querying by `PK` returns messages in chronological order automatically.

##### Example

```json
{
  "PK": "CHAT#321",
  "SK": "MSG#2026-03-31T19:00:00.123456+00:00#456",
  "sender": "456",
  "text": "Hey, are you coming tonight?",
  "sent_at": "2026-03-31T19:00:00.123456+00:00"
}
```

---

### Notifications Table

#### Key Schema

```
PK = USER#{user_id}
SK = NOTIF#{timestamp}
```

#### Example

```json
{
  "PK": "USER#123",
  "SK": "NOTIF#1710009999",
  "type": "EVENT_INVITE",
  "reference_id": "EVENT#987",
  "is_read": false,
  "created_at": "2026-03-05T17:45:00Z"
}
```

---

### Connections Table

Stores active WebSocket connection records written by the `ws_connect_handler` Lambda on `$connect`. Records expire automatically via DynamoDB TTL on the `ttl` attribute.

**GSIs**: `UserConnectionsIndex` — hash_key=`SK`, projection=ALL. Enables the notification dispatcher to look up all active connections for a given user by querying `SK = USER#{user_id}`.

#### Key Schema

```
PK = CONNECTION#{connection_id}
SK = USER#{user_id}
```

#### Example Item

```json
{
  "PK": "CONNECTION#abc123",
  "SK": "USER#456",
  "ttl": 1770000000
}
```

---

## 2. Deploying the Database (Local Development)

The DynamoDB schema is provisioned using **Terraform** and deployed locally using **LocalStack**, which emulates AWS services.

### Prerequisites

Ensure the following tools are installed and running:

- **Terraform**
- **LocalStack** (running with DynamoDB enabled)
- **AWS CLI**

Start LocalStack if not already running:

```bash
docker run -d -p 4566:4566 -e SERVICES=dynamodb localstack/localstack
```

### Deployment Steps

Clone the repository:
```bash
git clone <repository-url>
cd <repository-folder>
```

from the infra directory:

Initialize, preview and apply Terraform defined infrastructure:

```bash
terraform init
terraform plan
terraform apply
```

### Result

Terraform will create the following DynamoDB tables inside the LocalStack environment:

- Users
- SocialGraph
- Events
- Content
- Chat
- DailyPosts
- Notifications
- Connections

These tables implement the NoSQL schema described in this document and provide the persistence layer for the social media platform.


---

## Related Application README References

- Frontend application: `../../../../README.md`
- Microservices platform: `../../../../microservices/README.md`
---

## Testing

Config tests are in `tests/dynamodb_config.tftest.hcl`. They run at plan time — no LocalStack required. Requires Terraform 1.6+.

```bash
cd terraform/modules/dynamodb
terraform test
```

**Covered assertions**: all 9 table names (`Users`, `SocialGraph`, `Events`, `Content`, `Chat`, `DailyPosts`, `Newsletters`, `Notifications`, `Connections`), `PAY_PER_REQUEST` billing mode, `PK` (HASH) + `SK` (RANGE) key schema on every table, `EventScopeStartIndex` GSI on Events (`event_scope`/`start_time`, ALL projection), `CreatedByTimeIndex` GSI on Events (`created_by`/`start_time`, ALL projection), `EventGeohashIndex` GSI on Events (`geohash5`/`start_time`, ALL projection), `SKIndex` GSI on Users (`SK`, ALL projection), `UserConnectionsIndex` GSI on Connections (`SK`, ALL projection), TTL enabled on Connections.

## Testing

To run the integration tests for the DynamoDB schemas:

```bash
./test_dynamodb.sh
```

**What is Covered:**
- Verifies that all tables are created.
- Asserts that all tables have the correct `PK` and `SK` definitions per the schema design.
- Integrates with LocalStack and `awslocal` for execution.
