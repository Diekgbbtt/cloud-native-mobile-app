/**
 * End-to-End Encrypted (E2EE) Media Utilities
 * Provides AES-256 encryption/decryption for chat media files
 * Uses expo-crypto for secure key generation and crypto operations
 */

import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import { Platform } from 'react-native';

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
    // Generate 32 random bytes for AES-256
    const randomBytes = await Crypto.getRandomValues(32);
    const base64Key = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      // Convert bytes to hex then to base64 for transport
      Buffer.from(randomBytes).toString('hex')
    );
    
    // Actually generate random bytes and encode to base64 properly
    const key = Crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode.apply(null, Array.from(key)));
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
    const iv = Crypto.getRandomValues(new Uint8Array(16));
    return btoa(String.fromCharCode.apply(null, Array.from(iv)));
  } catch (error) {
    console.error('[CRYPTO] Error generating IV:', error);
    throw error;
  }
}

/**
 * Encrypt a file binary data using AES-256-CBC
 * 
 * @param fileData - The binary file content (Uint8Array or ArrayBuffer)
 * @param aesKeyBase64 - Base64-encoded AES key
 * @param ivBase64 - Base64-encoded IV
 * @returns Promise<Uint8Array> - The encrypted file data
 */
export async function encryptFileData(
  fileData: Uint8Array | ArrayBuffer,
  aesKeyBase64: string,
  ivBase64: string
): Promise<Uint8Array> {
  try {
    // Decode base64 keys
    const keyStr = atob(aesKeyBase64);
    const keyArray = new Uint8Array(keyStr.length);
    for (let i = 0; i < keyStr.length; i++) {
      keyArray[i] = keyStr.charCodeAt(i);
    }

    const ivStr = atob(ivBase64);
    const ivArray = new Uint8Array(ivStr.length);
    for (let i = 0; i < ivStr.length; i++) {
      ivArray[i] = ivStr.charCodeAt(i);
    }

    // Normalize fileData to Uint8Array
    const dataArray = fileData instanceof Uint8Array ? fileData : new Uint8Array(fileData);

    // Use Web Crypto API (available in React Native via expo-crypto polyfill)
    const algorithm = {
      name: 'AES-CBC',
      iv: ivArray,
    };

    const key = await crypto.subtle.importKey(
      'raw',
      keyArray,
      algorithm,
      false,
      ['encrypt']
    );

    const encryptedData = await crypto.subtle.encrypt(
      algorithm,
      key,
      dataArray
    );

    console.log(`[CRYPTO] Encrypted ${dataArray.length} bytes → ${encryptedData.byteLength} bytes`);
    return new Uint8Array(encryptedData);
  } catch (error) {
    console.error('[CRYPTO] Encryption failed:', error);
    throw error;
  }
}

/**
 * Decrypt a file binary data using AES-256-CBC
 * 
 * @param encryptedData - The encrypted file content (Uint8Array)
 * @param aesKeyBase64 - Base64-encoded AES key
 * @param ivBase64 - Base64-encoded IV
 * @returns Promise<Uint8Array> - The decrypted file data
 */
export async function decryptFileData(
  encryptedData: Uint8Array,
  aesKeyBase64: string,
  ivBase64: string
): Promise<Uint8Array> {
  try {
    // Decode base64 keys
    const keyStr = atob(aesKeyBase64);
    const keyArray = new Uint8Array(keyStr.length);
    for (let i = 0; i < keyStr.length; i++) {
      keyArray[i] = keyStr.charCodeAt(i);
    }

    const ivStr = atob(ivBase64);
    const ivArray = new Uint8Array(ivStr.length);
    for (let i = 0; i < ivStr.length; i++) {
      ivArray[i] = ivStr.charCodeAt(i);
    }

    const algorithm = {
      name: 'AES-CBC',
      iv: ivArray,
    };

    const key = await crypto.subtle.importKey(
      'raw',
      keyArray,
      algorithm,
      false,
      ['decrypt']
    );

    const decryptedData = await crypto.subtle.decrypt(
      algorithm,
      key,
      encryptedData
    );

    console.log(`[CRYPTO] Decrypted ${encryptedData.length} bytes → ${decryptedData.byteLength} bytes`);
    return new Uint8Array(decryptedData);
  } catch (error) {
    console.error('[CRYPTO] Decryption failed:', error);
    throw error;
  }
}

/**
 * Cache key for storing decrypted media locally
 * Ensures the same encrypted media always maps to the same cache file
 */
export function getMediaCacheKey(messageId: string, mediaType: string): string {
  return `decrypted_media_${mediaType.toLowerCase()}_${messageId}`;
}

/**
 * Get cache directory for storing decrypted media
 * Uses device's document directory (persists across app sessions)
 */
export function getMediaCacheDir(): string {
  // Use FileSystem.documentDirectory for persistent cache
  return `${FileSystem.documentDirectory}chat_media_cache/`;
}

/**
 * Save decrypted file to local cache
 * 
 * @param messageId - Unique message ID
 * @param mediaType - Type of media (IMAGE, VOICE, etc)
 * @param fileData - Decrypted file binary data
 * @param fileExtension - File extension (e.g., 'jpg', 'm4a')
 * @returns Promise<string> - Local file:// URI of cached file
 */
export async function saveToCacheAsync(
  messageId: string,
  mediaType: string,
  fileData: Uint8Array,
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

    // Write file as base64 (expo-file-system requires base64 for binary data)
    const base64Data = btoa(String.fromCharCode.apply(null, Array.from(fileData)));
    await FileSystem.writeAsStringAsync(filePath, base64Data, {
      encoding: FileSystem.EncodingType.Base64,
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
 * 
 * @param messageId - Unique message ID
 * @param mediaType - Type of media
 * @param fileExtension - File extension
 * @returns Promise<string | null> - Local file:// URI if exists, null otherwise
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
      console.log(`[CACHE] Found cached ${mediaType} at ${filePath}`);
      return filePath;
    }

    return null;
  } catch (error) {
    console.error('[CACHE] Error checking cache:', error);
    return null;
  }
}

/**
 * Download encrypted media from S3 URL
 * Returns the raw encrypted binary data
 * 
 * @param s3Url - Full S3 URL of encrypted media
 * @returns Promise<Uint8Array> - Encrypted file binary data
 */
export async function downloadEncryptedMediaAsync(s3Url: string): Promise<Uint8Array> {
  try {
    const response = await fetch(s3Url);
    if (!response.ok) {
      throw new Error(`Failed to download media: HTTP ${response.status}`);
    }

    const blob = await response.blob();
    const arrayBuffer = await blob.arrayBuffer();
    console.log(`[DOWNLOAD] Downloaded ${arrayBuffer.byteLength} bytes from S3`);

    return new Uint8Array(arrayBuffer);
  } catch (error) {
    console.error('[DOWNLOAD] Failed to download encrypted media:', error);
    throw error;
  }
}

/**
 * Full decrypt-to-cache pipeline
 * Downloads encrypted media, decrypts it, and caches locally
 * 
 * @param messageId - Unique message ID
 * @param s3Url - S3 URL of encrypted media
 * @param aesKeyBase64 - Base64-encoded AES key
 * @param ivBase64 - Base64-encoded IV
 * @param mediaType - Type of media (IMAGE, VOICE, etc)
 * @param fileExtension - File extension (jpg, m4a, png, etc)
 * @returns Promise<string> - Local file:// URI ready for rendering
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
    // 1. Check if already cached
    const cachedPath = await getCachedMediaAsync(messageId, mediaType, fileExtension);
    if (cachedPath) {
      return cachedPath;
    }

    // 2. Download encrypted blob
    console.log(`[MEDIA] Downloading encrypted media from S3...`);
    const encryptedData = await downloadEncryptedMediaAsync(s3Url);

    // 3. Decrypt
    console.log(`[MEDIA] Decrypting media...`);
    const decryptedData = await decryptFileData(encryptedData, aesKeyBase64, ivBase64);

    // 4. Cache locally
    console.log(`[MEDIA] Caching decrypted media...`);
    const localPath = await saveToCacheAsync(messageId, mediaType, decryptedData, fileExtension);

    return localPath;
  } catch (error) {
    console.error('[MEDIA] Full decryption pipeline failed:', error);
    throw error;
  }
}

/**
 * Clear media cache (e.g., on logout or storage cleanup)
 * Removes all cached decrypted media files
 */
export async function clearMediaCacheAsync(): Promise<void> {
  try {
    const cacheDir = getMediaCacheDir();
    const dirInfo = await FileSystem.getInfoAsync(cacheDir);

    if (dirInfo.exists) {
      await FileSystem.deleteAsync(cacheDir);
      console.log('[CACHE] Cleared media cache');
    }
  } catch (error) {
    console.error('[CACHE] Failed to clear media cache:', error);
  }
}
