import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import {
  generateAESKey,
  generateIV,
  encryptFileData,
  decryptFileData,
  getMediaCacheKey,
  getMediaCacheDir,
  saveToCacheAsync,
  getCachedMediaAsync,
  decryptAndCacheMediaAsync,
  clearMediaCacheAsync,
} from '../cryptoMedia';
import CryptoJS from 'crypto-js';

jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: jest.fn(),
  getRandomValues: jest.fn(),
}));

jest.mock('expo-file-system/legacy', () => ({
  readAsStringAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
  getInfoAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  moveAsync: jest.fn(),
  deleteAsync: jest.fn(),
  cacheDirectory: 'file:///mock-cache/',
  documentDirectory: 'file:///mock-doc/',
  EncodingType: { Base64: 'base64' },
}));

describe('cryptoMedia', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // ── generateAESKey ──────────────────────────────────────────────────────────

  describe('generateAESKey', () => {
    it('generates a 32-byte AES key and returns it as base64', async () => {
      const mockBytes = new Uint8Array(32).fill(1);
      (Crypto.getRandomBytesAsync as jest.Mock).mockResolvedValue(mockBytes);

      const key = await generateAESKey();

      expect(Crypto.getRandomBytesAsync).toHaveBeenCalledWith(32);
      const expected = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.create(mockBytes as any));
      expect(key).toBe(expected);
    });

    it('propagates errors from getRandomBytesAsync', async () => {
      (Crypto.getRandomBytesAsync as jest.Mock).mockRejectedValue(new Error('rng failed'));
      await expect(generateAESKey()).rejects.toThrow('rng failed');
    });
  });

  // ── generateIV ──────────────────────────────────────────────────────────────

  describe('generateIV', () => {
    it('generates a 16-byte IV and returns it as base64', async () => {
      const mockBytes = new Uint8Array(16).fill(2);
      (Crypto.getRandomBytesAsync as jest.Mock).mockResolvedValue(mockBytes);

      const iv = await generateIV();

      expect(Crypto.getRandomBytesAsync).toHaveBeenCalledWith(16);
      const expected = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.create(mockBytes as any));
      expect(iv).toBe(expected);
    });

    it('propagates errors from getRandomBytesAsync', async () => {
      (Crypto.getRandomBytesAsync as jest.Mock).mockRejectedValue(new Error('iv rng failed'));
      await expect(generateIV()).rejects.toThrow('iv rng failed');
    });
  });

  // ── encryptFileData ─────────────────────────────────────────────────────────

  describe('encryptFileData', () => {
    it('reads file as base64 and returns a non-empty ciphertext string', async () => {
      const mockBase64 = 'SGVsbG8=';
      const key = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.random(32));
      const iv = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.random(16));
      (FileSystem.readAsStringAsync as jest.Mock).mockResolvedValue(mockBase64);

      const ciphertext = await encryptFileData('file:///test.jpg', key, iv);

      expect(FileSystem.readAsStringAsync).toHaveBeenCalledWith('file:///test.jpg', { encoding: 'base64' });
      expect(typeof ciphertext).toBe('string');
      expect(ciphertext.length).toBeGreaterThan(0);
    });

    it('propagates errors when file read fails', async () => {
      (FileSystem.readAsStringAsync as jest.Mock).mockRejectedValue(new Error('read error'));
      const key = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.random(32));
      const iv = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.random(16));

      await expect(encryptFileData('file:///bad.jpg', key, iv)).rejects.toThrow('read error');
    });
  });

  // ── decryptFileData ─────────────────────────────────────────────────────────

  describe('decryptFileData', () => {
    it('decrypts valid ciphertext and writes result to temp file', async () => {
      const originalData = 'SGVsbG8=';
      const key = CryptoJS.lib.WordArray.random(32);
      const iv = CryptoJS.lib.WordArray.random(16);
      const ciphertext = CryptoJS.AES.encrypt(originalData, key, {
        iv,
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
      }).toString();
      (FileSystem.writeAsStringAsync as jest.Mock).mockResolvedValue(undefined);

      const tempUri = await decryptFileData(
        ciphertext,
        CryptoJS.enc.Base64.stringify(key),
        CryptoJS.enc.Base64.stringify(iv)
      );

      expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
        expect.stringContaining('decrypted_'),
        originalData,
        { encoding: 'base64' }
      );
      expect(tempUri).toContain('file:///mock-cache/decrypted_');
    });

    it('throws when decryption produces empty output (wrong key/IV)', async () => {
      const wrongKey = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.random(32));
      const wrongIv = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.random(16));
      // Random noise — won't decrypt to valid UTF-8
      const garbage = CryptoJS.lib.WordArray.random(48).toString(CryptoJS.enc.Base64);

      await expect(decryptFileData(garbage, wrongKey, wrongIv)).rejects.toThrow();
    });

    it('propagates errors when writeAsStringAsync fails', async () => {
      const key = CryptoJS.lib.WordArray.random(32);
      const iv = CryptoJS.lib.WordArray.random(16);
      const ciphertext = CryptoJS.AES.encrypt('SGVsbG8=', key, {
        iv,
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
      }).toString();
      (FileSystem.writeAsStringAsync as jest.Mock).mockRejectedValue(new Error('write error'));

      await expect(
        decryptFileData(ciphertext, CryptoJS.enc.Base64.stringify(key), CryptoJS.enc.Base64.stringify(iv))
      ).rejects.toThrow('write error');
    });
  });

  // ── getMediaCacheKey ────────────────────────────────────────────────────────

  describe('getMediaCacheKey', () => {
    it('returns a key string incorporating messageId and mediaType', () => {
      expect(getMediaCacheKey('msg-123', 'IMAGE')).toBe('decrypted_media_image_msg-123');
    });

    it('lowercases the mediaType', () => {
      expect(getMediaCacheKey('abc', 'VOICE')).toBe('decrypted_media_voice_abc');
    });
  });

  // ── getMediaCacheDir ────────────────────────────────────────────────────────

  describe('getMediaCacheDir', () => {
    it('returns documentDirectory + chat_media_cache/', () => {
      expect(getMediaCacheDir()).toBe('file:///mock-doc/chat_media_cache/');
    });
  });

  // ── saveToCacheAsync ────────────────────────────────────────────────────────

  describe('saveToCacheAsync', () => {
    it('creates dir when it does not exist, moves file, returns path', async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: false });
      (FileSystem.makeDirectoryAsync as jest.Mock).mockResolvedValue(undefined);
      (FileSystem.moveAsync as jest.Mock).mockResolvedValue(undefined);

      const path = await saveToCacheAsync('msg1', 'IMAGE', 'file:///tmp/dec.tmp', 'jpg');

      expect(FileSystem.makeDirectoryAsync).toHaveBeenCalledWith(
        'file:///mock-doc/chat_media_cache/',
        { intermediates: true }
      );
      expect(FileSystem.moveAsync).toHaveBeenCalledWith({
        from: 'file:///tmp/dec.tmp',
        to: 'file:///mock-doc/chat_media_cache/decrypted_media_image_msg1.jpg',
      });
      expect(path).toBe('file:///mock-doc/chat_media_cache/decrypted_media_image_msg1.jpg');
    });

    it('skips makeDirectoryAsync when dir already exists', async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: true });
      (FileSystem.moveAsync as jest.Mock).mockResolvedValue(undefined);

      await saveToCacheAsync('msg2', 'VOICE', 'file:///tmp/dec.tmp', 'm4a');

      expect(FileSystem.makeDirectoryAsync).not.toHaveBeenCalled();
    });

    it('propagates errors from moveAsync', async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: true });
      (FileSystem.moveAsync as jest.Mock).mockRejectedValue(new Error('move error'));

      await expect(saveToCacheAsync('msg3', 'IMAGE', 'file:///tmp/dec.tmp', 'jpg')).rejects.toThrow('move error');
    });
  });

  // ── getCachedMediaAsync ─────────────────────────────────────────────────────

  describe('getCachedMediaAsync', () => {
    it('returns file path when cached file exists', async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: true });

      const result = await getCachedMediaAsync('msg1', 'IMAGE', 'jpg');

      expect(result).toBe('file:///mock-doc/chat_media_cache/decrypted_media_image_msg1.jpg');
    });

    it('returns null when file does not exist', async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: false });

      const result = await getCachedMediaAsync('msg2', 'VOICE', 'm4a');

      expect(result).toBeNull();
    });

    it('returns null on error', async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockRejectedValue(new Error('fs error'));

      const result = await getCachedMediaAsync('msg3', 'IMAGE', 'jpg');

      expect(result).toBeNull();
    });
  });

  // ── decryptAndCacheMediaAsync ───────────────────────────────────────────────

  describe('decryptAndCacheMediaAsync', () => {
    const key = CryptoJS.lib.WordArray.random(32);
    const iv = CryptoJS.lib.WordArray.random(16);
    const keyBase64 = CryptoJS.enc.Base64.stringify(key);
    const ivBase64 = CryptoJS.enc.Base64.stringify(iv);
    const originalData = 'SGVsbG8=';
    const ciphertext = CryptoJS.AES.encrypt(originalData, key, {
      iv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    }).toString();

    it('returns cached path immediately if file is already cached', async () => {
      const cachedPath = 'file:///mock-doc/chat_media_cache/decrypted_media_image_msg1.jpg';
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: true });

      const result = await decryptAndCacheMediaAsync('msg1', 'http://s3/file', keyBase64, ivBase64, 'IMAGE', 'jpg');

      expect(result).toBe(cachedPath);
    });

    it('downloads, decrypts, and caches when not cached', async () => {
      (FileSystem.getInfoAsync as jest.Mock)
        .mockResolvedValueOnce({ exists: false })  // getCachedMediaAsync check
        .mockResolvedValueOnce({ exists: true });  // saveToCacheAsync dir check

      const mockFetch = jest.fn().mockResolvedValue({
        ok: true,
        text: jest.fn().mockResolvedValue(ciphertext),
      });
      global.fetch = mockFetch as any;

      (FileSystem.writeAsStringAsync as jest.Mock).mockResolvedValue(undefined);
      (FileSystem.moveAsync as jest.Mock).mockResolvedValue(undefined);

      const result = await decryptAndCacheMediaAsync('msg2', 'http://s3/file', keyBase64, ivBase64, 'IMAGE', 'jpg');

      expect(mockFetch).toHaveBeenCalledWith('http://s3/file');
      expect(result).toContain('decrypted_media_image_msg2');
    });

    it('throws when fetch response is not ok', async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: false });
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403 }) as any;

      await expect(
        decryptAndCacheMediaAsync('msg3', 'http://s3/file', keyBase64, ivBase64, 'IMAGE', 'jpg')
      ).rejects.toThrow('Failed to download media: HTTP 403');
    });
  });

  // ── clearMediaCacheAsync ────────────────────────────────────────────────────

  describe('clearMediaCacheAsync', () => {
    it('deletes the cache directory when it exists', async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: true });
      (FileSystem.deleteAsync as jest.Mock).mockResolvedValue(undefined);

      await clearMediaCacheAsync();

      expect(FileSystem.deleteAsync).toHaveBeenCalledWith('file:///mock-doc/chat_media_cache/');
    });

    it('does nothing when directory does not exist', async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: false });

      await clearMediaCacheAsync();

      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
    });

    it('does not throw on error', async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockRejectedValue(new Error('fs error'));
      await expect(clearMediaCacheAsync()).resolves.toBeUndefined();
    });
  });
});
