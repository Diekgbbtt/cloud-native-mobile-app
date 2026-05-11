/**
 * End-to-End Encrypted (E2EE) Media Utilities
 * Provides AES-256 encryption/decryption for chat media files
 * Uses expo-crypto for secure key generation and CryptoJS for encryption
 */

import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import CryptoJS from 'crypto-js';

export interface EncryptedMediaPayload {
  type: 'IMAGE' | 'VOICE' | 'LOCATION' | 'GIF' | 'TEXT';
  text?: string;
  media?: {
    url: string; // S3 URL of encrypted file
    aes_key: string; // Base64-encoded AES key
    iv: string; // Base64-encoded IV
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
 * Generate a random 256-bit (32-byte) AES key
 * Returns base64-encoded string
 */
export async function generateAESKey(): Promise<string> {
  try {
    // Ask Expo Crypto to generate 32 secure random bytes
    const randomBytes = await Crypto.getRandomBytesAsync(32);
    
    // Convert the raw bytes to a base64 string for storage/transport
    const wordArray = CryptoJS.lib.WordArray.create(randomBytes as any);
    return CryptoJS.enc.Base64.stringify(wordArray);
  } catch (error) {
    console.error('[CRYPTO] Error generating AES key:', error);
    throw error;
  }
}

/**
 * Generate a random 128-bit (16-byte) Initialization Vector (IV)
 * Returns base64-encoded string
 */
export async function generateIV(): Promise<string> {
  try {
    const randomBytes = await Crypto.getRandomBytesAsync(16);
    const wordArray = CryptoJS.lib.WordArray.create(randomBytes as any);
    return CryptoJS.enc.Base64.stringify(wordArray);
  } catch (error) {
    console.error('[CRYPTO] Error generating IV:', error);
    throw error;
  }
}

/**
 * Encrypt a file using AES-256-CBC with CryptoJS
 * 
 * @param fileUri - Local URI of the file to encrypt
 * @param base64Key - Base64-encoded AES key
 * @param base64Iv - Base64-encoded IV
 * @returns Promise<string> - The raw ciphertext string
 */
export async function encryptFileData(
  fileUri: string,
  base64Key: string,
  base64Iv: string
): Promise<string> {
  try {
    // 1. Read file as base64 using literal string — EncodingType enum is undefined in new API
    const fileBase64 = await FileSystem.readAsStringAsync(fileUri, {
      encoding: 'base64',
    });

    // 2. Parse keys
    const key = CryptoJS.enc.Base64.parse(base64Key);
    const iv = CryptoJS.enc.Base64.parse(base64Iv);

    // 3. Encrypt the base64 string as UTF-8 text.
    //    Decrypt side must use .toString(CryptoJS.enc.Utf8) to recover it.
    return CryptoJS.AES.encrypt(fileBase64, key, {
      iv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    }).toString();
  } catch (error) {
    console.error('[CRYPTO] Encryption failed:', error);
    throw error;
  }
}

/**
 * Decrypt a file using AES-256-CBC with CryptoJS
 * 
 * @param ciphertext - The raw ciphertext string from S3
 * @param base64Key - Base64-encoded AES key
 * @param base64Iv - Base64-encoded IV
 * @returns Promise<string> - The URI of the temporary decrypted file
 */
export async function decryptFileData(
  ciphertext: string,
  base64Key: string,
  base64Iv: string
): Promise<string> {
  try {
    // 1. Parse the keys for CryptoJS
    const key = CryptoJS.enc.Base64.parse(base64Key);
    const iv = CryptoJS.enc.Base64.parse(base64Iv);

    // 2. Decrypt
    const decrypted = CryptoJS.AES.decrypt(ciphertext, key, {
      iv: iv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    });

    // 3. Recover the original base64 string (encryption used Utf8 text mode)
    const decryptedBase64 = decrypted.toString(CryptoJS.enc.Utf8);

    if (!decryptedBase64) {
        throw new Error('Decryption produced empty output — keys or IV likely mismatch.');
    }

    // 4. Write binary audio to temp file by interpreting the base64 string
    const tempUri = `${FileSystem.cacheDirectory}decrypted_${Date.now()}.tmp`;
    await FileSystem.writeAsStringAsync(tempUri, decryptedBase64, {
      encoding: 'base64',
    });

    console.log(`[CRYPTO] Decrypted data to: ${tempUri}`);
    return tempUri;
  } catch (error) {
    console.error('[CRYPTO] Decryption failed:', error);
    throw error;
  }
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
 * Full decrypt-to-cache pipeline
 */
export async function decryptAndCacheMediaAsync(
  messageId: string,
  s3Url: string,
  aesKeyBase64: string,
  ivBase64: string,
  mediaType: string,
  fileExtension: string
): Promise<string> {
  try {
    const cachedPath = await getCachedMediaAsync(messageId, mediaType, fileExtension);
    if (cachedPath) {
      return cachedPath;
    }

    console.log(`[MEDIA] Downloading encrypted media from S3...`);
    const response = await fetch(s3Url);
    if (!response.ok) {
      throw new Error(`Failed to download media: HTTP ${response.status}`);
    }
    const ciphertext = await response.text();

    console.log(`[MEDIA] Decrypting media...`);
    const decryptedTempUri = await decryptFileData(ciphertext, aesKeyBase64, ivBase64);

    console.log(`[MEDIA] Caching decrypted media...`);
    const localPath = await saveToCacheAsync(messageId, mediaType, decryptedTempUri, fileExtension);

    return localPath;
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
