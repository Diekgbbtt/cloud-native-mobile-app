# E2EE Rich Media Chat System - Build & Deployment Guide

## Installation Commands

Run these commands from the project root (`/Users/sohith/Desktop/team-2`):

```bash
# Install required Expo packages for crypto and file system operations
npx expo install expo-crypto expo-file-system

# If you encounter any peer dependency issues, install these as well:
npx expo install expo-image-picker
npx expo install expo-audio
npx expo install expo-location

# Clean install (if needed)
npm ci
npm start --clear
```

### Package Breakdown

| Package | Purpose | Why Needed |
|---------|---------|-----------|
| `expo-crypto` | Web Crypto API support; AES-256 encryption/decryption | Core E2EE functionality |
| `expo-file-system` | Read/write files to device storage | Local caching of decrypted media |
| `expo-image-picker` | Camera & photo library access | Media selection (already in use) |
| `expo-audio` | Audio recording & playback | Voice note support (already in use) |
| `expo-location` | GPS coordinates | Location sharing (already in use) |

---

## Architecture Overview

### Complete E2EE Media Flow

```
┌─────────────────────────────────────────────────────────────────────┐
│                    USER SENDS ENCRYPTED MEDIA                        │
├─────────────────────────────────────────────────────────────────────┤
│                                                                       │
│  1. User selects image/voice note via media picker                   │
│     ↓                                                                 │
│  2. generateAESKey() + generateIV()  [cryptoMedia.ts]                │
│     ↓                                                                 │
│  3. Download file from URI (fetch)                                   │
│     ↓                                                                 │
│  4. encryptFileData() using AES-256-CBC              [Local Only!]   │
│     ↓                                                                 │
│  5. POST /chat/upload-url → Get presigned S3 URL     [Backend]      │
│     ↓                                                                 │
│  6. PUT encrypted blob → S3 with presigned URL       [S3, Encrypted]│
│     ↓                                                                 │
│  7. Create payload: { url, aes_key, iv, metadata }                   │
│     Entire payload encrypted with E2E chat key       [Local Only!]   │
│     ↓                                                                 │
│  8. POST /chat/send with:                                            │
│     - encrypted_payload: (JSON string)                               │
│     - has_media: true                                                │
│     - media_type: "IMAGE" | "VOICE" | etc                            │
│     ↓                                                                 │
│  9. Backend stores OPAQUE encrypted_payload          [Cannot decrypt]│
│     + indexes with has_media, media_type                             │
│     ↓                                                                 │
│ 10. Recipient receives message via WebSocket/history                 │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                 RECIPIENT DECRYPTS & VIEWS MEDIA                      │
├─────────────────────────────────────────────────────────────────────┤
│                                                                       │
│  1. Message arrives; payload is decrypted (existing E2E mechanism)   │
│     ↓                                                                 │
│  2. renderMessage() detects payload.media with aes_key + iv          │
│     ↓                                                                 │
│  3. useDecryptedMedia hook triggered                 [React Hook]    │
│     ↓                                                                 │
│  4. Check local cache for decrypted file             [expo-fs]       │
│     ↓                                                                 │
│  5a. If CACHED → Render from local file:// URI       [Fast!]        │
│  5b. If NOT CACHED:                                                  │
│     - Download encrypted blob from S3                [Network]       │
│     - decryptFileData() using aes_key + iv           [Local Only!]   │
│     - saveToCacheAsync() to device storage           [expo-fs]       │
│     - Render from local file:// URI                  [Rendered]      │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                    METADATA QUERYING (No Decryption)                  │
├─────────────────────────────────────────────────────────────────────┤
│                                                                       │
│  1. Frontend calls: GET /chat/history?chat_id=X&media_only=true      │
│     ↓                                                                 │
│  2. Backend queries DynamoDB:                                        │
│     - WHERE chat_id = X                                              │
│     - WHERE has_media = true                         [Index query!]  │
│     ↓                                                                 │
│  3. Returns: [{ message_id, sender_id, media_type, created_at }]    │
│     NO encrypted_payload returned!                   [Metadata only] │
│     Backend NEVER decrypts anything                                  │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

---

## File Structure

```
team-2/
├── utils/
│   ├── cryptoMedia.ts               ← NEW: Core crypto functions
│   ├── apiClient.ts                 (existing, used for auth fetch)
│   └── storageClient.ts             (existing, used for caching)
│
├── app/
│   ├── _hooks/
│   │   ├── useDecryptedMedia.ts     ← NEW: Decryption React hook
│   │   └── ...
│   │
│   ├── chat/
│   │   └── [chat_id].tsx            ← UPDATED: Encryption + rendering
│   │
│   └── context/
│       └── AuthContext.tsx          (existing)
│
├── microservices/
│   └── chat/
│       ├── main.py                  ← UPDATED: Schema + metadata
│       ├── dynamo.py                (existing)
│       └── requirements.txt          (existing)
```

---

## DynamoDB Schema Changes

### Before (Legacy)
```python
message_item = {
    "chat_id": "chat-123",
    "message_id": "ulid-456",
    "sender_id": "user-789",
    "encrypted_payload": "{ ... encrypted JSON ... }",
    "created_at": "2026-05-10T12:00:00Z",
}
```

### After (E2EE with Metadata Indexing)
```python
message_item = {
    "chat_id": "chat-123",
    "message_id": "ulid-456",
    "sender_id": "user-789",
    "encrypted_payload": "{ ...encrypted JSON with AES keys... }",
    "created_at": "2026-05-10T12:00:00Z",
    "has_media": True,                    ← NEW: Boolean for indexing
    "media_type": "IMAGE",                ← NEW: Type for filtering
}
```

### Query Examples

**Query 1: All messages in a chat (existing behavior)**
```
GET /chat/history?chat_id=chat-123&limit=100
```

**Query 2: Only media messages (NEW)**
```
GET /chat/history?chat_id=chat-123&media_only=true&limit=50
```

Backend filter:
```python
if media_only:
    FilterExpression=Attr("has_media").eq(True)
```

---

## Message Payload Structure

### Text Message (Legacy)
```json
{
  "type": "TEXT",
  "text": "Hello world!"
}
```

### Image with E2EE (NEW)
```json
{
  "type": "IMAGE",
  "text": "Check this out!",
  "media": {
    "url": "https://s3.eu-west-3.amazonaws.com/app-chat-media-dev/chat-media/abc-123/image_1234.jpg",
    "aes_key": "base64EncodedAES256Key==",
    "iv": "base64EncodedIV=="
  },
  "metadata": {
    "width": 1024,
    "height": 768
  }
}
```

**Security Notes:**
- S3 file is **encrypted** (only encrypted blob stored)
- `aes_key` and `iv` are **included in payload** which is then encrypted with E2E public key
- Backend only stores the opaque encrypted payload
- Only recipient with E2E private key can decrypt payload → extract keys → decrypt media

### Voice Note with E2EE (NEW)
```json
{
  "type": "VOICE",
  "media": {
    "url": "https://s3.eu-west-3.amazonaws.com/app-chat-media-dev/chat-media/def-456/voice_5678.m4a",
    "aes_key": "base64EncodedAES256Key==",
    "iv": "base64EncodedIV=="
  },
  "metadata": {
    "duration_seconds": 45
  }
}
```

### Location (No Encryption Needed - Coordinates Only)
```json
{
  "type": "LOCATION",
  "metadata": {
    "lat": 48.8566,
    "lng": 2.3522
  }
}
```

---

## Testing Checklist

### Unit Tests

- [ ] **Crypto Functions**
  ```bash
  # Test AES encryption/decryption
  npm test -- utils/cryptoMedia.ts
  ```
  - [ ] `generateAESKey()` produces valid base64 32-byte keys
  - [ ] `generateIV()` produces valid base64 16-byte IVs
  - [ ] `encryptFileData()` increases file size (due to padding)
  - [ ] `decryptFileData()` recovers original file content
  - [ ] Round-trip: encrypt → decrypt → matches original

- [ ] **File System Cache**
  ```bash
  npm test -- utils/cryptoMedia.ts --grep "cache"
  ```
  - [ ] `saveToCacheAsync()` creates file in cache dir
  - [ ] `getCachedMediaAsync()` retrieves cached file
  - [ ] `clearMediaCacheAsync()` deletes all cached files
  - [ ] Cache survives app restart

- [ ] **React Hook**
  ```bash
  npm test -- app/_hooks/useDecryptedMedia.ts
  ```
  - [ ] `useDecryptedMedia()` triggers decryption on mount
  - [ ] Hook caches result on second render
  - [ ] Error states handled properly

### Integration Tests

- [ ] **Upload Flow**
  1. Select image from camera
  2. Verify encryption occurs locally
  3. Verify S3 receives encrypted blob (inspect via AWS CLI)
  4. Verify message sent with `has_media: true, media_type: "IMAGE"`
  5. Verify DynamoDB has metadata fields

- [ ] **Download & Render Flow**
  1. Recipient opens chat
  2. Verify message loads with encrypted payload
  3. Verify `useDecryptedMedia` hook triggers
  4. Verify image displays (from local cache)
  5. Verify file:// URI is used (not S3 URL)

- [ ] **Metadata Querying**
  ```bash
  curl -H "Authorization: Bearer TOKEN" \
    "http://localhost:8000/chat/history?chat_id=CHAT_ID&media_only=true"
  ```
  - [ ] Returns only messages with `has_media: true`
  - [ ] Response includes `media_type` field
  - [ ] `encrypted_payload` is NOT exposed in metadata queries (optional, for privacy)

- [ ] **Backward Compatibility**
  - [ ] Old text-only messages still render
  - [ ] Old media messages with `media_url` still render
  - [ ] Mixed old + new messages in same chat work

### End-to-End Tests

- [ ] **Two-User Chat**
  1. User A sends encrypted image
  2. User B receives message
  3. User B can view/download decrypted image
  4. Image is cached locally on User B's device
  5. User B closes/reopens app → image still cached
  6. User B sends encrypted voice note
  7. User A receives and can play voice note

- [ ] **Performance**
  - [ ] Large image (5 MB) encrypts in < 2 seconds
  - [ ] Large voice note (10 MB) encrypts in < 3 seconds
  - [ ] Decryption of cached media is instant
  - [ ] First decryption takes < 3 seconds

- [ ] **Error Handling**
  - [ ] Network failure during upload → retry works
  - [ ] Corrupted encrypted file → graceful error display
  - [ ] Missing AES key → error message shown
  - [ ] Invalid base64 encoding → caught and logged

---

## Environment Variables

### Backend `.env` (microservices/chat/)
```bash
AWS_REGION=eu-west-3
CHAT_MEDIA_BUCKET=app-chat-media-dev
S3_ENDPOINT=http://localstack:4566          # LocalStack (dev)
S3_DOMAIN=localhost:4566                    # LocalStack (dev)
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
DYNAMODB_ENDPOINT=http://localstack:4566    # LocalStack (dev)
```

### Frontend `.env.local` (already set by terraform apply)
```bash
EXPO_PUBLIC_API_BASE_URL=http://localhost:4566/...
EXPO_PUBLIC_COGNITO_CLIENT_ID=...
EXPO_PUBLIC_COGNITO_USER_POOL_ID=...
```

---

## Security Audit

### What the Backend Can See
- ✅ `chat_id`, `sender_id`, `created_at` — necessary for routing
- ✅ `message_id` — for tracking
- ✅ `has_media`, `media_type` — for indexing (no content info)
- ❌ `encrypted_payload` — opaque, cannot decrypt
- ❌ S3 file content — encrypted blob only
- ❌ AES keys — never transmitted to backend

### What the Frontend Encrypts Locally
- ✅ File binary data before S3 upload
- ✅ JSON payload (URL + keys) before E2E encryption
- ✅ All decryption happens on-device

### What S3 Contains
- ✅ Only encrypted file blobs
- ❌ No unencrypted images, audio, or metadata

---

## Deployment Steps

### 1. Deploy Backend Changes
```bash
cd microservices/chat
# Review changes to main.py
git diff main.py

# If using Lambda/Docker:
docker build -t chat-service:latest .
# Push to ECR or deploy as needed
```

### 2. Update DynamoDB Schema (if using GSI)
```bash
# Optional: Create GSI for media_type if you need it
aws dynamodb update-table \
  --table-name Messages \
  --global-secondary-indexes \
    IndexName=MediaTypeIndex,\
    Keys=[{AttributeName=media_type,KeyType=HASH}],\
    Projection={ProjectionType=ALL},\
    BillingMode=PAY_PER_REQUEST
```

### 3. Install Frontend Packages
```bash
cd team-2
npx expo install expo-crypto expo-file-system
npm install
```

### 4. Test Locally
```bash
# Terminal 1: Backend
cd microservices/chat
python main.py

# Terminal 2: LocalStack
localstack start -d

# Terminal 3: Frontend
cd team-2
npm start --clear
```

### 5. Test on Device/Emulator
```bash
# iOS Simulator
npx expo run:ios

# Android Emulator
npx expo run:android

# Or Expo Go (limited functionality)
npx expo start
# Scan QR code from device
```

---

## Troubleshooting

### Issue: "Module not found: expo-crypto"
```bash
Solution:
npx expo install expo-crypto
npm start --clear
```

### Issue: "Failed to encrypt file: crypto is not defined"
```
Cause: Web Crypto API not available in environment
Solution: Update to latest Expo SDK (ensures polyfill)
npx expo@latest
```

### Issue: "S3 upload fails: 403 Forbidden"
```
Cause: Presigned URL expired or incorrect permissions
Solution:
1. Check S3_ENDPOINT and CHAT_MEDIA_BUCKET env vars
2. Verify presigned URL expiration (1 hour in code)
3. Check LocalStack/AWS IAM permissions
```

### Issue: "Decryption fails: Invalid IV or key"
```
Cause: Base64 decoding of AES key/IV failed
Solution:
1. Verify keys are properly base64-encoded during encryption
2. Check key length: AES-256 = 32 bytes, IV = 16 bytes
3. Log keys before decryption to debug
```

### Issue: "Image shows 'Decryption failed' error"
```
Cause: Several possible reasons
Solutions:
1. Verify file was encrypted before upload
2. Check S3 URL is accessible
3. Ensure AES key/IV match what was used for encryption
4. Check FileSystem permissions on device
```

---

## Performance Optimization

### Crypto Optimization
- ✅ Use Web Crypto API (hardware-accelerated on many devices)
- ✅ Process encryption asynchronously to avoid blocking UI
- ⚠️ Large files (> 50 MB) may cause memory issues

### Caching Strategy
- ✅ Decrypted media cached to device storage
- ✅ Cache persists across app restarts
- ✅ Implement cache expiration (optional): 7 days
- ✅ Clear cache on logout

### S3 Optimization
- ✅ Use presigned URLs (no additional auth requests)
- ✅ Direct browser/app upload to S3 (backend not bottleneck)
- ⚠️ Consider S3 transfer acceleration for slow networks

---

## Next Steps

1. ✅ Install packages: `npx expo install expo-crypto expo-file-system`
2. ✅ Test crypto functions locally
3. ✅ Deploy backend changes to production
4. ✅ Test upload flow end-to-end
5. ✅ Test download & decryption flow
6. ✅ Monitor CloudWatch logs for errors
7. ✅ Gather user feedback on performance

---

## Support & Documentation

- [expo-crypto docs](https://docs.expo.dev/modules/expo-crypto/)
- [expo-file-system docs](https://docs.expo.dev/modules/expo-file-system/)
- [Web Crypto API spec](https://www.w3.org/TR/WebCryptoAPI/)
- [AES-256-CBC mode](https://en.wikipedia.org/wiki/Block_cipher_mode_of_operation#CBC)
