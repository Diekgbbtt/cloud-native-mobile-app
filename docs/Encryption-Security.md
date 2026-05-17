# Encryption & Security

## Overview

Chat messages and media in Bubble are end-to-end encrypted. The server stores only ciphertext — plaintext content is never visible to the backend or anyone with access to DynamoDB or S3.

---

## Encryption Model

### Sender-Key Architecture

Each message is encrypted **once** with a randomly-generated AES key. That AES key is then individually sealed (RSA-encrypted) for each recipient. This avoids re-encrypting the message body per recipient while still ensuring only designated recipients can read it.

```
For a message to recipients A, B, C:

  Generate random AES-256 key (K)
  Encrypt message body with K  →  ciphertext
  
  RSA-encrypt K with A's public key  →  sealed_key_A
  RSA-encrypt K with B's public key  →  sealed_key_B
  RSA-encrypt K with C's public key  →  sealed_key_C
  
  POST to server:
  {
    ciphertext,
    iv,
    sealed_key_map: {
      A: sealed_key_A,
      B: sealed_key_B,
      C: sealed_key_C
    }
  }

On recipient A's device:
  RSA-decrypt sealed_key_A with A's private key  →  K
  AES-decrypt ciphertext with K                 →  plaintext
```

### Algorithms in Use

| Layer | Algorithm | Key size | Notes |
|---|---|---|---|
| Symmetric (message content) | AES-256-CBC | 256-bit | Intended GCM; downgraded due to Hermes/React Native lacking `crypto.subtle` |
| Asymmetric (key encapsulation) | RSA PKCS1v1.5 | 2048-bit | Intended OAEP; downgraded due to library limitation |
| IV generation | `crypto.getRandomValues` | 128-bit | Cryptographic RNG — correct |
| AES key generation | `crypto.getRandomValues` | 256-bit | Cryptographic RNG — correct |

### Why CBC instead of GCM

The Hermes JavaScript engine (used by React Native) does not expose `crypto.subtle`. The `react-native-get-random-values` polyfill replaces the global `crypto` object with only a `getRandomValues` implementation, omitting the subtle crypto API entirely.

The symmetric layer uses **CryptoJS AES-256-CBC** as a fallback. CBC provides confidentiality but not integrity or authenticity — an adversary who can tamper with ciphertext in transit can produce predictable plaintext changes without detection. GCM's built-in authentication tag prevents this; CBC does not.

### Why PKCS1v1.5 instead of OAEP

The `react-native-rsa-native` library exposes only `RSA.encrypt` and `RSA.decrypt`, which use PKCS1v1.5 padding. PKCS1v1.5 is vulnerable to Bleichenbacher's chosen-ciphertext attack. In practice the risk is limited because no server-side decryption oracle is exposed, but the primitive is known-weak. OAEP is the recommended modern standard.

---

## Key Management

### Key Generation

RSA-2048 key pairs are generated on the device using `react-native-rsa-native` when the user logs in for the first time (`initKeyInfrastructure`).

### Key Storage

| Key | Storage | Protection |
|---|---|---|
| RSA private key | `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) | Hardware-backed Secure Enclave (iOS), Android Keystore; requires device PIN/biometrics |
| RSA public key | `expo-secure-store` | Same protection; also registered to backend user profile |
| Cognito RefreshToken | AsyncStorage | Unencrypted; survives app restart |

### Key Persistence

- Keys are **not wiped on sign-out**. Wiping would permanently destroy the ability to read past messages on re-login. Keys are protected by hardware-backed SecureStore, making sign-out wiping security theatre.
- Keys are wiped only on explicit **account deletion** (`deletePrivateKey()`).
- Keys survive Terraform reapplies because `initKeyInfrastructure` checks for an existing key pair before generating a new one. If a key pair already exists, it re-registers the existing public key with the backend rather than generating a new one.

### Public Key Registration

On each login, the device's public key PEM is sent to `POST /user/complete-registration` (or a key-registration endpoint). Recipients fetch a user's public key from DynamoDB when encrypting messages for them.

---

## Media Encryption

Voice notes, images, and videos are encrypted before S3 upload.

```
Client side:
  Read file as base64
  Generate random AES-256 key + IV
  AES-encrypt base64 content  →  ciphertext
  Upload ciphertext to presigned S3 URL
  
  Seal AES key per recipient (RSA)
  Include { url, iv, sealed_key_map } in message payload
  
  POST /chat/send (encrypted_payload contains above)

Recipient side:
  Unseal AES key from sealed_key_map
  GET <url>  →  fetch ciphertext from S3
  AES-decrypt ciphertext  →  base64
  Write to local filesystem  →  play / display
```

Decrypted media is cached to the device filesystem (`FileSystem.documentDirectory`) so it is not re-downloaded on every playback.

---

## Known Limitations and Risks

| Risk | Severity | Notes |
|---|---|---|
| AES-256-CBC without authentication | High | No integrity/authenticity guarantee; should be GCM |
| RSA PKCS1v1.5 padding | High | Bleichenbacher-vulnerable; should be OAEP |
| Decrypted plaintext in AsyncStorage | Medium | `saveMessagesToCache` includes `decryptedPayload`; AsyncStorage is unencrypted on-disk |
| `_gcmKey` Uint8Array not serialisable to JSON | Medium | Key is lost when message is serialised to AsyncStorage cache; voice notes fail to decrypt on cache reload |
| Message sends to users with no public key | Low-Medium | `missingKeyUserIds` shown as toast but message still sends; recipient gets undecryptable ciphertext |
| No forward secrecy | Low | Same RSA key reused indefinitely; compromise of private key decrypts all past messages |
| Metadata not encrypted | Low | Timestamps, sender IDs, chat IDs, media type visible to backend |

---

## Access Control (Cedar ABAC)

Authorisation is handled by **AWS Verified Permissions** using the Cedar policy language. Policies are stored in `terraform/modules/verifiedpermissions/`.

Cedar policies control:
- Who can read a user's profile (public vs. private accounts).
- Who can see `CLOSE_CIRCLE` events (only designated close friends).
- Who can edit or delete an event (only the creator).
- Who can accept/reject a friend request (only the addressed party).

Cedar evaluation is called from the `_shared/authorization.py` helper. Each service that needs authorisation passes the action, resource, and principal to the Verified Permissions `IsAuthorized` API.

---

## Transport Security

All traffic between the app and API Gateway is over **HTTPS** in production. In local development (LocalStack), HTTP is used for simplicity.

WebSocket connections use **WSS** in production.

Cognito IdTokens are short-lived (1 hour) and refreshed silently by the app's `apiClient.ts` interceptor on 401/403 responses.
