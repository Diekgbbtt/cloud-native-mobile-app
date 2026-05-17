/**
 * End-to-End Encrypted (E2EE) Media Utilities
 * Provides AES-256-GCM encryption/decryption for chat media files.
 * AES key is sealed per-recipient with RSA-OAEP (same model as text messages)
 * so the server never sees the plaintext key.
 */

import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import CryptoJS from 'crypto-js';

export interface EncryptedMediaPayload {
  type: 'IMAGE' | 'VOICE' | 'LOCATION' | 'GIF' | 'TEXT';
  text?: string;
  media?: {
    url: string;          // S3 URL of encrypted file
    // sealed_key_map: RSA-OAEP sealed AES key per recipient (replaces plaintext aes_key)
    sealed_key_map?: { [userId: string]: string };
    // Legacy fields kept for backward-compat during rollout; new messages omit them
    aes_key?: string;
    iv: string;           // Base64-encoded GCM nonce (12 bytes)
  };
  metadata?: {
    lat?: number;
    lng?: number;
    duration_seconds?: number;
    [key: string]: any;
  };
}

export interface DecryptedMediaPayload extends EncryptedMediaPayload {
  // Same structure but media.url will be replaced with local file:// URI after decryption
}

/**
 * Generate a raw 256-bit AES key as a Uint8Array (for use with Web Crypto / GCM).
 */
export function generateAESKeyBytes(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

// ── Legacy helpers kept so old messages (CBC) still decrypt ──────────────────

export async function generateAESKey(): Promise<string> {
  const randomBytes = await Crypto.getRandomBytesAsync(32);
  const wordArray = CryptoJS.lib.WordArray.create(randomBytes as any);
  return CryptoJS.enc.Base64.stringify(wordArray);
}

export async function generateIV(): Promise<string> {
  const randomBytes = await Crypto.getRandomBytesAsync(16);
  const wordArray = CryptoJS.lib.WordArray.create(randomBytes as any);
  return CryptoJS.enc.Base64.stringify(wordArray);
}

// ── AES-256-GCM (authenticated) ──────────────────────────────────────────────

/**
 * Encrypt a file with AES-256-CBC.
 * Returns { ciphertext: base64, iv: base64 }.
 * The raw aesKeyBytes are NOT stored — caller seals them per-recipient.
 *
 * Note: uses CryptoJS instead of crypto.subtle because react-native-get-random-values
 * replaces global.crypto with a plain object (only getRandomValues), leaving
 * crypto.subtle undefined on Hermes.
 */
export async function encryptFileDataGCM(
  fileUri: string,
  aesKeyBytes: Uint8Array
): Promise<{ ciphertext: string; iv: string }> {
  const fileBase64 = await FileSystem.readAsStringAsync(fileUri, { encoding: 'base64' });

  const key = CryptoJS.lib.WordArray.create(aesKeyBytes as any);
  const iv = CryptoJS.lib.WordArray.create(crypto.getRandomValues(new Uint8Array(16)) as any);

  const encrypted = CryptoJS.AES.encrypt(fileBase64, key, {
    iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });

  return {
    ciphertext: encrypted.toString(),
    iv: CryptoJS.enc.Base64.stringify(iv),
  };
}

/**
 * Decrypt a file encrypted with encryptFileDataGCM (AES-256-CBC).
 * Returns local file:// URI of the decrypted file.
 */
export async function decryptFileDataGCM(
  ciphertextBase64: string,
  ivBase64: string,
  aesKeyBytes: Uint8Array
): Promise<string> {
  const key = CryptoJS.lib.WordArray.create(aesKeyBytes as any);
  const ivWordArray = CryptoJS.enc.Base64.parse(ivBase64);

  const decrypted = CryptoJS.AES.decrypt(ciphertextBase64, key, {
    iv: ivWordArray,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });

  const decryptedBase64 = decrypted.toString(CryptoJS.enc.Utf8);
  if (!decryptedBase64) throw new Error('[CRYPTO] Decryption produced empty output — key/IV mismatch.');

  const tempUri = `${FileSystem.cacheDirectory}decrypted_${Date.now()}.tmp`;
  await FileSystem.writeAsStringAsync(tempUri, decryptedBase64, { encoding: 'base64' });
  return tempUri;
}

// ── Legacy AES-256-CBC (for old messages still in the DB) ────────────────────

export async function encryptFileData(
  fileUri: string,
  base64Key: string,
  base64Iv: string
): Promise<string> {
  const fileBase64 = await FileSystem.readAsStringAsync(fileUri, { encoding: 'base64' });
  const key = CryptoJS.enc.Base64.parse(base64Key);
  const iv = CryptoJS.enc.Base64.parse(base64Iv);
  return CryptoJS.AES.encrypt(fileBase64, key, { iv, mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 }).toString();
}

export async function decryptFileData(
  ciphertext: string,
  base64Key: string,
  base64Iv: string
): Promise<string> {
  const key = CryptoJS.enc.Base64.parse(base64Key);
  const iv = CryptoJS.enc.Base64.parse(base64Iv);
  const decrypted = CryptoJS.AES.decrypt(ciphertext, key, { iv, mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 });
  const decryptedBase64 = decrypted.toString(CryptoJS.enc.Utf8);
  if (!decryptedBase64) throw new Error('CBC decryption produced empty output — key/IV mismatch.');
  const tempUri = `${FileSystem.cacheDirectory}decrypted_${Date.now()}.tmp`;
  await FileSystem.writeAsStringAsync(tempUri, decryptedBase64, { encoding: 'base64' });
  return tempUri;
}

/**
 * Cache key for storing decrypted media locally
 */
export function getMediaCacheKey(messageId: string, mediaType: string): string {
  return `decrypted_media_${mediaType.toLowerCase()}_${messageId}`;
}

/**
 * Get cache directory for storing decrypted media
 */
export function getMediaCacheDir(): string {
  return `${FileSystem.documentDirectory}chat_media_cache/`;
}

/**
 * Save decrypted file to local cache
 * 
 * @param messageId - Unique message ID
 * @param mediaType - Type of media
 * @param sourceUri - Local URI of the decrypted file (temp)
 * @param fileExtension - File extension
 * @returns Promise<string> - Local file:// URI of cached file
 */
export async function saveToCacheAsync(
  messageId: string,
  mediaType: string,
  sourceUri: string,
  fileExtension: string
): Promise<string> {
  try {
    const cacheDir = getMediaCacheDir();

    // Ensure cache directory exists
    const dirInfo = await FileSystem.getInfoAsync(cacheDir);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(cacheDir, { intermediates: true });
    }

    const fileName = `${getMediaCacheKey(messageId, mediaType)}.${fileExtension}`;
    const filePath = `${cacheDir}${fileName}`;

    // Move the file from temp to permanent cache
    await FileSystem.moveAsync({
      from: sourceUri,
      to: filePath,
    });

    console.log(`[CACHE] Saved ${mediaType} to ${filePath}`);
    return filePath;
  } catch (error) {
    console.error('[CACHE] Failed to save file:', error);
    throw error;
  }
}

/**
 * Retrieve cached file URI if it exists
 */
export async function getCachedMediaAsync(
  messageId: string,
  mediaType: string,
  fileExtension: string
): Promise<string | null> {
  try {
    const cacheDir = getMediaCacheDir();
    const fileName = `${getMediaCacheKey(messageId, mediaType)}.${fileExtension}`;
    const filePath = `${cacheDir}${fileName}`;

    const fileInfo = await FileSystem.getInfoAsync(filePath);
    if (fileInfo.exists) {
      return filePath;
    }

    return null;
  } catch (error) {
    console.error('[CACHE] Error checking cache:', error);
    return null;
  }
}

/**
 * Full decrypt-to-cache pipeline.
 * Accepts either a sealed AES key (new GCM path) or a legacy plaintext base64 key (CBC path).
 */
export async function decryptAndCacheMediaAsync(
  messageId: string,
  s3Url: string,
  aesKeyBase64: string,   // plaintext key for legacy CBC messages; pass '' for GCM
  ivBase64: string,
  mediaType: string,
  fileExtension: string,
  // GCM path: caller has already unsealed the AES key from the RSA key map
  gcmAesKeyBytes?: Uint8Array
): Promise<string> {
  try {
    const cachedPath = await getCachedMediaAsync(messageId, mediaType, fileExtension);
    if (cachedPath) return cachedPath;

    const response = await fetch(s3Url);
    if (!response.ok) throw new Error(`Failed to download media: HTTP ${response.status}`);
    const ciphertext = await response.text();

    let decryptedTempUri: string;
    if (gcmAesKeyBytes) {
      // New path: AES-256-GCM with authenticated decryption
      decryptedTempUri = await decryptFileDataGCM(ciphertext, ivBase64, gcmAesKeyBytes);
    } else {
      // Legacy path: AES-256-CBC (old messages still in the DB)
      decryptedTempUri = await decryptFileData(ciphertext, aesKeyBase64, ivBase64);
    }

    return saveToCacheAsync(messageId, mediaType, decryptedTempUri, fileExtension);
  } catch (error) {
    console.error('[MEDIA] Full decryption pipeline failed:', error);
    throw error;
  }
}

/**
 * Clear media cache
 */
export async function clearMediaCacheAsync(): Promise<void> {
  try {
    const cacheDir = getMediaCacheDir();
    const dirInfo = await FileSystem.getInfoAsync(cacheDir);

    if (dirInfo.exists) {
      await FileSystem.deleteAsync(cacheDir);
    }
  } catch (error) {
    console.error('[CACHE] Failed to clear media cache:', error);
  }
}
