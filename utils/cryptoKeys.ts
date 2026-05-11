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
