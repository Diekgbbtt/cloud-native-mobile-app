# Chat Service

Handles sending and retrieving messages for both direct message (DM) conversations and event group chats. Runs on port **3005**.

All message content is **end-to-end encrypted** on the client before being sent to this service. The backend stores only ciphertext — plaintext is never visible server-side.

---

## Responsibilities

- Accept encrypted message payloads (text, image, voice note, video) and persist to DynamoDB.
- Return paginated chat history, including the encrypted payload for each message.
- Generate presigned S3 URLs for encrypted media uploads.
- Dispatch `CHAT_MESSAGE` notifications to recipients via SQS.
- Track conversation affinity (for future ranking).

---

## API Endpoints

All routes require a valid Cognito `IdToken` in `Authorization: Bearer <token>`.

| Method | Path | Description |
|---|---|---|
| `POST` | `/chat/send` | Send an encrypted message |
| `GET` | `/chat/history` | Fetch paginated message history |
| `POST` | `/chat/media/upload-url` | Get presigned S3 URL for encrypted media |
| `GET` | `/metrics` | Prometheus metrics |

### `POST /chat/send`

```json
{
  "chat_id": "string",
  "sender_id": "string",
  "encrypted_payload": "string (JSON-serialised ciphertext)",
  "recipient_ids": ["user_id_1", "user_id_2"]
}
```

`encrypted_payload` is an opaque JSON string produced by `encryptGroupMessage()` on the client. It contains:
- `type` — `text | image | voice_note | video`
- `ciphertext` — AES-256-CBC encrypted content
- `iv` — base64-encoded initialisation vector
- `sealed_key_map` — `{ userId: rsaEncryptedAesKey }` per recipient

Returns `{ "message_id": "...", "created_at": "..." }`.

### `GET /chat/history`

Query parameters:

| Param | Required | Description |
|---|---|---|
| `chat_id` | Yes | Chat identifier (DM or group) |
| `limit` | No | Max messages to return (default 50) |
| `before` | No | ISO timestamp — return messages before this time (pagination) |

Returns `{ "messages": [...], "has_more": bool }`.

### `POST /chat/media/upload-url`

```json
{
  "chat_id": "string",
  "file_name": "voice_note.m4a",
  "content_type": "audio/m4a"
}
```

Returns `{ "upload_url": "...", "public_url": "..." }`. The client encrypts the file locally and uploads the ciphertext to the presigned URL.

---

## Encryption Model

```
Client A                              Server                         Client B
────────                              ──────                         ────────
Generate AES-256 key
Encrypt content → ciphertext
RSA-encrypt AES key for B
POST /chat/send { ciphertext,      → Store ciphertext only     → GET /chat/history
  iv, sealed_key_map }                                              RSA-decrypt AES key
                                                                    AES-decrypt content
```

The server stores `encrypted_payload` as a string and never inspects its contents. Recipients use their device-stored RSA private key to unseal the AES key, then decrypt the message.

---

## DynamoDB Tables

| Table | Access Pattern |
|---|---|
| `Chats` | PK `CHAT#<chat_id>`, SK `METADATA` — participants, type (DM/GROUP), created\_at |
| `Messages` | PK `CHAT#<chat_id>`, SK `MSG#<ulid>` — sorted message log; ULID ensures chronological ordering |
| `AffinityTracker` | PK `USER#<a>`, SK `USER#<b>` — conversation frequency counter |

Messages use **ULID** (Universally Unique Lexicographically Sortable Identifier) as the sort key, giving chronological ordering without requiring a timestamp index.

---

## S3 Buckets

| Bucket env var | Purpose |
|---|---|
| `CHAT_MEDIA_BUCKET` | Encrypted voice notes, images, and video attachments |

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `CHATS_TABLE` | `Chats` | DynamoDB chats table |
| `MESSAGES_TABLE` | `Messages` | DynamoDB messages table |
| `USERS_TABLE` | `Users` | DynamoDB users table (for recipient token lookup) |
| `AFFINITY_TRACKER_TABLE` | `AffinityTracker` | Conversation affinity table |
| `CHAT_MEDIA_BUCKET` | `app-chat-media-dev` | S3 bucket for encrypted media |
| `CHAT_NOTIFICATION_QUEUE_URL` | — | SQS queue URL for CHAT\_MESSAGE notifications |
| `DYNAMODB_ENDPOINT` | — | DynamoDB endpoint |
| `S3_ENDPOINT` | — | S3 endpoint |
| `SQS_ENDPOINT` | — | SQS endpoint |
| `AWS_REGION` | `eu-west-3` | AWS region |

---

## Running Locally

```bash
cd microservices/chat
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 3005 --reload
```

OpenAPI docs at `http://localhost:3005/docs`.
