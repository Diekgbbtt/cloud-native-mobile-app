/**
 * Custom React Hook for managing E2EE media decryption and caching
 * Handles:
 * - Checking if media is already cached locally
 * - Downloading encrypted media from S3
 * - Decrypting media using AES-256
 * - Saving decrypted media to device cache
 * - Error handling and retry logic
 */

import { useEffect, useState } from 'react';
import {
  decryptAndCacheMediaAsync,
  getCachedMediaAsync,
  EncryptedMediaPayload,
} from '@/utils/cryptoMedia';

export interface DecryptedMediaState {
  uri: string | null; // Local file:// URI of decrypted media
  isLoading: boolean;
  error: string | null;
}

/**
 * Hook for managing encrypted media decryption
 * 
 * Usage:
 * ```tsx
 * const { uri, isLoading, error } = useDecryptedMedia({
 *   messageId: 'msg-123',
 *   payload: messagePayload,
 * });
 * 
 * if (isLoading) return <ActivityIndicator />;
 * if (error) return <Text>Failed to decrypt: {error}</Text>;
 * if (uri) return <Image source={{ uri }} />;
 * ```
 */
export function useDecryptedMedia({
  messageId,
  payload,
  mediaType,
}: {
  messageId: string;
  payload: Partial<EncryptedMediaPayload> | null;
  mediaType?: string;
}): DecryptedMediaState {
  const [uri, setUri] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!payload?.media || !messageId) return;

    const decrypt = async () => {
      try {
        setIsLoading(true);
        setError(null);

        const { url, aes_key, iv } = payload.media;
        const type = payload.type || mediaType || 'IMAGE';

        // Determine file extension from media type
        let fileExtension = 'jpg';
        if (type === 'IMAGE') fileExtension = 'jpg';
        else if (type === 'VOICE') fileExtension = 'm4a';
        else if (type === 'GIF') fileExtension = 'gif';

        console.log(`[DECRYPT] Starting decrypt for ${type} message ${messageId}`);

        // Full pipeline: check cache → download → decrypt → cache → return
        const decryptedUri = await decryptAndCacheMediaAsync(
          messageId,
          url,
          aes_key,
          iv,
          type,
          fileExtension
        );

        setUri(decryptedUri);
        console.log(`[DECRYPT] Successfully decrypted and cached at ${decryptedUri}`);
      } catch (err: any) {
        const errorMsg = err?.message || 'Unknown error';
        console.error('[DECRYPT] Decryption failed:', errorMsg);
        setError(errorMsg);
      } finally {
        setIsLoading(false);
      }
    };

    decrypt();
  }, [messageId, payload, mediaType]);

  return { uri, isLoading, error };
}

/**
 * Simpler hook for just getting cached media URI if it exists
 * Useful for optimistic rendering where you don't want to trigger decryption
 */
export function useCachedMedia({
  messageId,
  mediaType = 'IMAGE',
}: {
  messageId: string;
  mediaType?: string;
}): string | null {
  const [cachedUri, setCachedUri] = useState<string | null>(null);

  useEffect(() => {
    if (!messageId) return;

    const check = async () => {
      try {
        const fileExtension = mediaType === 'VOICE' ? 'm4a' : 
                             mediaType === 'GIF' ? 'gif' : 'jpg';
        const cached = await getCachedMediaAsync(messageId, mediaType, fileExtension);
        setCachedUri(cached);
      } catch (err) {
        console.error('[CACHE] Error checking cached media:', err);
      }
    };

    check();
  }, [messageId, mediaType]);

  return cachedUri;
}
