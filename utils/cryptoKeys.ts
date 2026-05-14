/**
 * E2EE Key Infrastructure — Sprint 1 (v2)
 *
 * Why react-native-rsa-native instead of crypto.subtle:
 *   react-native-get-random-values polyfills global.crypto by assigning a new
 *   plain object { getRandomValues } to global.crypto. On devices where Hermes
 *   does not pre-populate global.crypto, this assignment leaves crypto.subtle
 *   undefined, producing "Cannot read property 'generateKey' of undefined".
 *   react-native-rsa-native calls native Security framework (iOS) and
 *   Bouncy Castle (Android) directly via the JSI bridge — no Web Crypto needed.
 *
 * Key format: PEM strings (not JWK).
 *   PEM private keys are stored in expo-secure-store (iOS Keychain /
 *   Android Keystore). PEM public keys are transmitted to the backend.
 */

import { RSA } from 'react-native-rsa-native';
import * as SecureStore from 'expo-secure-store';
import { getApiBaseUrl } from '@/constants/apiUrl';

// ─── Constants ────────────────────────────────────────────────────────────────

const PRIVATE_KEY_STORE_KEY = 'chat_private_key_pem';

// ─── Key Generation ───────────────────────────────────────────────────────────

/**
 * Generates a fresh RSA-OAEP-4096 key pair on the native layer.
 *
 * - Private key: PEM string saved in the device's hardware-backed secure
 *   enclave via expo-secure-store (iOS Keychain / Android Keystore).
 *   It is NEVER logged, never put in Redux or React state, and never sent
 *   to any network endpoint.
 * - Public key: PEM string returned for registration with the backend.
 *
 * Note: 4096-bit keygen takes 5-30 s depending on device. This is called
 * once, fire-and-forget from the login flow, so it never blocks navigation.
 *
 * @returns The PEM-encoded public key (safe to transmit).
 */
export async function generateAndStoreKeyPair(): Promise<string> {
  const keys = await RSA.generateKeys(4096);

  // Store private key in hardware-backed secure storage.
  // WHEN_UNLOCKED_THIS_DEVICE_ONLY: prevents iCloud Keychain sync and
  // requires the device to be unlocked before the key can be read.
  await SecureStore.setItemAsync(PRIVATE_KEY_STORE_KEY, keys.private, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });

  return keys.public;
}

// ─── Key Retrieval ────────────────────────────────────────────────────────────

/**
 * Fast existence check — reads the SecureStore slot without parsing the key.
 */
export async function hasPrivateKey(): Promise<boolean> {
  const stored = await SecureStore.getItemAsync(PRIVATE_KEY_STORE_KEY);
  return stored !== null && stored.length > 0;
}

/**
 * Returns the raw PEM private key from SecureStore, or null if not present.
 * Callers use this with RSA.decryptOAEP — keep the return value in a local
 * variable and never assign it to component state or log it.
 */
async function _loadPrivateKeyPem(): Promise<string | null> {
  return SecureStore.getItemAsync(PRIVATE_KEY_STORE_KEY);
}

/**
 * Fetches a recipient's PEM public key from the backend.
 *
 * @param recipientUserId  The user_id of the message recipient.
 * @param authToken        The caller's Cognito JWT.
 * @returns PEM-encoded public key string.
 */
export async function getRecipientPublicKey(
  recipientUserId: string,
  authToken: string
): Promise<string> {
  const response = await fetch(
    `${getApiBaseUrl()}/user/public-key?user_id=${encodeURIComponent(recipientUserId)}`,
    { headers: { Authorization: `Bearer ${authToken}` } }
  );

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      body.detail ??
        `Failed to fetch public key for ${recipientUserId} (HTTP ${response.status})`
    );
  }

  const { public_key } = await response.json();
  return public_key as string;
}

// ─── Key Wrapping Helpers ─────────────────────────────────────────────────────

/**
 * Seals a raw AES-256 key with the recipient's RSA-OAEP public key.
 *
 * The AES key bytes are base64-encoded, then encrypted with RSA-OAEP/SHA-256.
 * The output is a base64 ciphertext string that is safe to embed in a payload.
 *
 * @param aesKeyBytes          Raw 32-byte AES key (from crypto.getRandomValues).
 * @param recipientPublicKeyPem  PEM public key from getRecipientPublicKey().
 * @returns base64 RSA-OAEP ciphertext.
 */
export async function sealAesKey(
  aesKeyBytes: Uint8Array,
  recipientPublicKeyPem: string
): Promise<string> {
  const base64AesKey = btoa(String.fromCharCode(...aesKeyBytes));
  return RSA.encryptOAEP(base64AesKey, 'sha256', recipientPublicKeyPem);
}

/**
 * Unseals a base64 RSA-OAEP ciphertext using the device's private key,
 * recovering the raw AES-256 key bytes.
 *
 * @param sealedAesKeyBase64  Ciphertext produced by sealAesKey().
 * @returns Raw 32-byte AES key.
 */
export async function unsealAesKey(sealedAesKeyBase64: string): Promise<Uint8Array> {
  const privateKeyPem = await _loadPrivateKeyPem();
  if (!privateKeyPem) {
    throw new Error(
      '[E2EE] No private key found on device. Sign out and sign in again to regenerate.'
    );
  }

  const base64AesKey = await RSA.decryptOAEP(sealedAesKeyBase64, 'sha256', privateKeyPem);
  return Uint8Array.from(atob(base64AesKey), c => c.charCodeAt(0));
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

/**
 * Idempotent key initialisation — generates a new key pair only if the device
 * has none, then registers the public key with the backend.
 * Designed to be called fire-and-forget from the login flow.
 *
 * @param userId     Authenticated user's Cognito sub.
 * @param authToken  Cognito JWT for the PUT request.
 */
export async function initKeyInfrastructure(
  userId: string,
  authToken: string
): Promise<void> {
  if (await hasPrivateKey()) {
    console.log('[E2EE] Key pair already present — skipping keygen');
    return;
  }

  console.log('[E2EE] Generating RSA-OAEP-4096 key pair (native)…');
  const publicKeyPem = await generateAndStoreKeyPair();
  console.log('[E2EE] Key pair generated. Private key quarantined in SecureStore.');

  const response = await fetch(
    `${getApiBaseUrl()}/user/public-key?user_id=${encodeURIComponent(userId)}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ public_key: publicKeyPem }),
    }
  );

  if (response.status !== 204 && !response.ok) {
    throw new Error(`[E2EE] Public key registration failed: HTTP ${response.status}`);
  }

  console.log('[E2EE] Public key registered with backend.');
}

/**
 * Wipes the private key from SecureStore.
 * Call ONLY on explicit account deletion, never on sign-out.
 * iOS Keychain survives app reinstall; this operation is permanent.
 */
export async function deletePrivateKey(): Promise<void> {
  await SecureStore.deleteItemAsync(PRIVATE_KEY_STORE_KEY);
  console.log('[E2EE] Private key wiped from secure enclave.');
}

// ═════════════════════════════════════════════════════════════════════════════
// PHASE 3: Group E2EE — Symmetric Sender Key Model
// ═════════════════════════════════════════════════════════════════════════════
/**
 * Group Chat E2EE Implementation:
 *
 * Problem: In 1-on-1 chats, we encrypt with recipient's public key. But in
 * groups, encrypting the same message N times (once for each recipient) is
 * inefficient and leaks metadata about group membership.
 *
 * Solution: Symmetric Sender Key model:
 * 1. Message encrypted once with random AES-GCM "sender key"
 * 2. Sender key encrypted individually for each recipient (using their RSA public key)
 * 3. Backend stores opaque encrypted message + sender_key_map
 * 4. Each recipient decrypts their copy of sender key, then decrypts message
 *
 * Benefits:
 * - O(1) message encryption (not O(n) per recipient)
 * - Each recipient has unique encrypted copy of sender key (no metadata leakage)
 * - If one recipient's key is compromised, only that user can read the message
 */

/**
 * Generate a random 256-bit AES-GCM sender key for group message encryption.
 *
 * This key encrypts the message once. Then it's encrypted individually for
 * each recipient using their RSA public key.
 *
 * @returns Raw 32 bytes of cryptographic randomness for AES-GCM.
 */
export function generateGroupSenderKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

/**
 * Encrypt message with AES-GCM using the sender key.
 *
 * All group participants will decrypt with the same sender key (after decrypting
 * their personal copy from the sender_key_map).
 *
 * @param messageText      Plain text message to encrypt.
 * @param senderKeyBytes   Raw 32-byte AES-GCM sender key.
 * @returns { encryptedMessage, iv } both base64-encoded.
 */
export async function encryptMessageWithSenderKey(
  messageText: string,
  senderKeyBytes: Uint8Array
): Promise<{ encryptedMessage: string; iv: string }> {
  const encoder = new TextEncoder();
  const messageBuffer = encoder.encode(messageText);

  // AES-GCM requires a 96-bit (12-byte) nonce
  const iv = crypto.getRandomValues(new Uint8Array(12));

  // Import sender key as a CryptoKey
  const senderKey = await crypto.subtle.importKey(
    'raw',
    senderKeyBytes,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    senderKey,
    messageBuffer
  );

  return {
    encryptedMessage: btoa(String.fromCharCode(...new Uint8Array(encryptedBuffer))),
    iv: btoa(String.fromCharCode(...iv))
  };
}

/**
 * Decrypt message with AES-GCM using the sender key.
 *
 * Frontend decrypts the sender key first (from sender_key_map using own private key),
 * then decrypts the message with that sender key.
 *
 * @param encryptedMessage  Base64 ciphertext from encryptMessageWithSenderKey().
 * @param iv                Base64 IV from encryptMessageWithSenderKey().
 * @param senderKeyBytes    Raw 32-byte AES-GCM sender key (after decrypting from map).
 * @returns Plain text message.
 */
export async function decryptMessageWithSenderKey(
  encryptedMessage: string,
  iv: string,
  senderKeyBytes: Uint8Array
): Promise<string> {
  const encryptedBuffer = Uint8Array.from(atob(encryptedMessage), c => c.charCodeAt(0));
  const ivBuffer = Uint8Array.from(atob(iv), c => c.charCodeAt(0));

  // Import sender key as a CryptoKey
  const senderKey = await crypto.subtle.importKey(
    'raw',
    senderKeyBytes,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBuffer },
    senderKey,
    encryptedBuffer
  );

  const decoder = new TextDecoder();
  return decoder.decode(decryptedBuffer);
}

/**
 * Encrypt sender key for a specific recipient using their RSA public key.
 *
 * Each participant gets their own encrypted copy of the sender key.
 * This ensures only authorized group members can decrypt the message.
 *
 * @param senderKeyBytes       Raw 32-byte AES-GCM sender key.
 * @param recipientPublicKeyPem  Recipient's PEM public key.
 * @returns Base64 RSA-OAEP ciphertext (safe to store/transmit).
 */
export async function encryptSenderKeyForRecipient(
  senderKeyBytes: Uint8Array,
  recipientPublicKeyPem: string
): Promise<string> {
  // Encode sender key as base64, then RSA-encrypt
  const base64SenderKey = btoa(String.fromCharCode(...senderKeyBytes));
  return RSA.encryptOAEP(base64SenderKey, 'sha256', recipientPublicKeyPem);
}

/**
 * Decrypt sender key using the device's private RSA key.
 *
 * Recovers the AES-GCM sender key that was encrypted for this user.
 *
 * @param encryptedSenderKey  Base64 ciphertext from encryptSenderKeyForRecipient().
 * @returns Raw 32-byte AES-GCM sender key.
 */
export async function decryptSenderKeyForRecipient(
  encryptedSenderKey: string
): Promise<Uint8Array> {
  const privateKeyPem = await _loadPrivateKeyPem();
  if (!privateKeyPem) {
    throw new Error(
      '[E2EE Group] No private key found. Sign out and sign in again to regenerate.'
    );
  }

  const base64SenderKey = await RSA.decryptOAEP(
    encryptedSenderKey,
    'sha256',
    privateKeyPem
  );
  return Uint8Array.from(atob(base64SenderKey), c => c.charCodeAt(0));
}

export interface SendGroupMessageInput {
  messageText: string;
  groupParticipantIds: string[];  // All users in group (including self)
  myUserId: string;
  authToken: string;
}

export interface SendGroupMessageOutput {
  encryptedMessage: string;       // Single encrypted message (base64)
  senderKeyMap: {
    [userId: string]: string;     // Encrypted sender key per recipient (base64)
  };
  iv: string;                     // IV for AES-GCM (base64)
}

/**
 * Complete pipeline: encrypt message + distribute sender key to all recipients.
 *
 * Process:
 * 1. Generate random sender key (AES-256-GCM)
 * 2. Encrypt message once with sender key
 * 3. Fetch RSA public keys of all group participants
 * 4. Encrypt sender key individually for each participant
 * 5. Return encrypted message + sender_key_map
 *
 * @param input  Message, participants, user context.
 * @returns Encrypted message + sender_key_map ready to send to backend.
 */
export async function encryptGroupMessage(
  input: SendGroupMessageInput
): Promise<SendGroupMessageOutput> {
  console.log(
    `[E2EE Group] Encrypting message for ${input.groupParticipantIds.length} recipients…`
  );

  // Step 1: Generate sender key
  const senderKeyBytes = generateGroupSenderKey();

  // Step 2: Encrypt message
  const { encryptedMessage, iv } = await encryptMessageWithSenderKey(
    input.messageText,
    senderKeyBytes
  );

  // Step 3: Build sender_key_map (encrypt sender key for each recipient)
  const senderKeyMap: { [userId: string]: string } = {};

  for (const userId of input.groupParticipantIds) {
    try {
      const publicKeyPem = await getRecipientPublicKey(userId, input.authToken);
      const encryptedSenderKey = await encryptSenderKeyForRecipient(
        senderKeyBytes,
        publicKeyPem
      );
      senderKeyMap[userId] = encryptedSenderKey;
      console.log(`[E2EE Group] Encrypted sender key for user ${userId}`);
    } catch (error) {
      console.error(
        `[E2EE Group] Failed to encrypt sender key for ${userId}:`,
        error
      );
      // Continue with other users; message send may partially fail
    }
  }

  if (Object.keys(senderKeyMap).length === 0) {
    throw new Error(
      '[E2EE Group] Failed to encrypt sender key for any recipient'
    );
  }

  console.log(
    `[E2EE Group] Successfully encrypted sender key for ${Object.keys(senderKeyMap).length} recipients`
  );

  return {
    encryptedMessage,
    senderKeyMap,
    iv
  };
}

/**
 * Decrypt group message (frontend receiving side).
 *
 * Process:
 * 1. Retrieve my encrypted sender key from sender_key_map
 * 2. Decrypt sender key using my RSA private key
 * 3. Decrypt message using sender key
 * 4. Return plain text message
 *
 * @param encryptedMessage     Base64 encrypted message.
 * @param iv                   Base64 IV.
 * @param senderKeyMap         Map of {user_id: encrypted_sender_key}.
 * @param myUserId             Current user's ID.
 * @returns Plain text message.
 */
export async function decryptGroupMessage(
  encryptedMessage: string,
  iv: string,
  senderKeyMap: { [userId: string]: string },
  myUserId: string
): Promise<string> {
  console.log(`[E2EE Group] Decrypting message for user ${myUserId}…`);

  // Step 1: Get my encrypted sender key
  const mySenderKey = senderKeyMap[myUserId];
  if (!mySenderKey) {
    throw new Error(
      `[E2EE Group] No encrypted sender key found for user ${myUserId}`
    );
  }

  // Step 2: Decrypt sender key
  const senderKeyBytes = await decryptSenderKeyForRecipient(mySenderKey);

  // Step 3: Decrypt message
  const plaintext = await decryptMessageWithSenderKey(
    encryptedMessage,
    iv,
    senderKeyBytes
  );

  console.log('[E2EE Group] Message decrypted successfully');
  return plaintext;
}
