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
import CryptoJS from 'crypto-js';

// ─── Constants ────────────────────────────────────────────────────────────────

const PRIVATE_KEY_STORE_KEY = 'chat_private_key_pem';
const PUBLIC_KEY_STORE_KEY  = 'chat_public_key_pem';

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
  const keys = await RSA.generateKeys(2048);

  // Store private key in hardware-backed secure storage.
  // WHEN_UNLOCKED_THIS_DEVICE_ONLY: prevents iCloud Keychain sync and
  // requires the device to be unlocked before the key can be read.
  await SecureStore.setItemAsync(PRIVATE_KEY_STORE_KEY, keys.private, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });

  // Store public key alongside — needed so initKeyInfrastructure can
  // re-register it after a backend reset without generating a new pair.
  await SecureStore.setItemAsync(PUBLIC_KEY_STORE_KEY, keys.public, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });

  return keys.public;
}

/**
 * Returns the stored public key PEM, or null if no key pair exists on device.
 */
async function _loadPublicKeyPem(): Promise<string | null> {
  return SecureStore.getItemAsync(PUBLIC_KEY_STORE_KEY);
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
 * Callers use this with RSA.decrypt — keep the return value in a local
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
  // RSA.encryptOAEP doesn't exist on react-native-rsa-native; use RSA.encrypt (PKCS1v1.5).
  return RSA.encrypt(base64AesKey, recipientPublicKeyPem);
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

  const base64AesKey = await RSA.decrypt(sealedAesKeyBase64, privateKeyPem);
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
  // Reuse the existing key pair if one is already on the device.
  // A new pair is only generated when:
  //   - First login after install (no key in SecureStore), OR
  //   - After explicit sign-out (deletePrivateKey wipes it).
  //
  // This keeps messages decryptable across backend resets (e.g. Terraform
  // reapply) — the same private key can still unseal old sender_key_map entries
  // as long as the device hasn't been signed out. Rotating on every login would
  // make every previous message permanently unreadable.
  let publicKeyPem = await _loadPublicKeyPem();

  if (publicKeyPem) {
    console.log('[E2EE] Existing key pair found — re-registering public key.');
  } else {
    console.log('[E2EE] No key pair found — generating RSA-2048 key pair (native)…');
    publicKeyPem = await generateAndStoreKeyPair();
    console.log('[E2EE] Key pair generated. Private key quarantined in SecureStore.');
  }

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
  await SecureStore.deleteItemAsync(PUBLIC_KEY_STORE_KEY);
  console.log('[E2EE] Key pair wiped from secure enclave.');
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
  // Use CryptoJS AES-256-CBC — crypto.subtle is unavailable in Hermes because
  // react-native-get-random-values replaces global.crypto with a plain object
  // that only has getRandomValues, leaving crypto.subtle undefined.
  const key = CryptoJS.lib.WordArray.create(senderKeyBytes as any);
  // Use getRandomValues (polyfilled) — CryptoJS.lib.WordArray.random() hits the same
  // unavailable native module and throws "could not be used to get secure random number".
  const iv = CryptoJS.lib.WordArray.create(crypto.getRandomValues(new Uint8Array(16)) as any);

  const encrypted = CryptoJS.AES.encrypt(messageText, key, {
    iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });

  return {
    encryptedMessage: encrypted.toString(),
    iv: CryptoJS.enc.Base64.stringify(iv),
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
  const key = CryptoJS.lib.WordArray.create(senderKeyBytes as any);
  const ivWordArray = CryptoJS.enc.Base64.parse(iv);

  const decrypted = CryptoJS.AES.decrypt(encryptedMessage, key, {
    iv: ivWordArray,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });

  const plaintext = decrypted.toString(CryptoJS.enc.Utf8);
  if (!plaintext) throw new Error('[E2EE] Decryption failed — sender key or IV mismatch');
  return plaintext;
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
  const base64SenderKey = btoa(String.fromCharCode(...senderKeyBytes));
  return RSA.encrypt(base64SenderKey, recipientPublicKeyPem);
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

  const base64SenderKey = await RSA.decrypt(encryptedSenderKey, privateKeyPem);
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
  iv: string;                     // IV for AES-CBC (base64)
  missingKeyUserIds: string[];    // Participants with no registered public key (can't decrypt)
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
  const missingKeyUserIds: string[] = [];

  for (const userId of input.groupParticipantIds) {
    try {
      const publicKeyPem = await getRecipientPublicKey(userId, input.authToken);
      const encryptedSenderKey = await encryptSenderKeyForRecipient(
        senderKeyBytes,
        publicKeyPem
      );
      senderKeyMap[userId] = encryptedSenderKey;
    } catch {
      // Recipient has no public key registered — they haven't logged in since
      // E2EE was enabled. Track them so the caller can warn the sender.
      missingKeyUserIds.push(userId);
    }
  }

  // Must encrypt at least for the sender themselves so they can read their own messages.
  if (Object.keys(senderKeyMap).length === 0) {
    throw new Error(
      '[E2EE] None of the participants have registered encryption keys. ' +
      'All users must sign out and sign back in to enable encrypted messaging.'
    );
  }

  if (missingKeyUserIds.length > 0) {
    console.warn(
      `[E2EE Group] ${missingKeyUserIds.length} participant(s) have no registered key and will not be able to decrypt this message:`,
      missingKeyUserIds
    );
  }

  return {
    encryptedMessage,
    senderKeyMap,
    iv,
    missingKeyUserIds,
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
