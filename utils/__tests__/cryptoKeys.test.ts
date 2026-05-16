import { RSA } from 'react-native-rsa-native';
import * as SecureStore from 'expo-secure-store';
import {
  generateAndStoreKeyPair,
  hasPrivateKey,
  getRecipientPublicKey,
  sealAesKey,
  unsealAesKey,
  initKeyInfrastructure,
  deletePrivateKey,
} from '../cryptoKeys';

jest.mock('@/constants/apiUrl', () => ({
  getApiBaseUrl: () => 'http://test-api.example.com',
}));

describe('cryptoKeys', () => {
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
  });

  // ── generateAndStoreKeyPair ─────────────────────────────────────────────────

  describe('generateAndStoreKeyPair', () => {
    it('generates 4096-bit RSA key pair, stores private key, returns public key', async () => {
      const publicKey = await generateAndStoreKeyPair();

      expect(RSA.generateKeys).toHaveBeenCalledWith(4096);
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        'chat_private_key_pem',
        'mock-private-key-pem',
        { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
      );
      expect(publicKey).toBe('mock-public-key-pem');
    });

    it('propagates errors from RSA.generateKeys', async () => {
      (RSA.generateKeys as jest.Mock).mockRejectedValueOnce(new Error('keygen failed'));
      await expect(generateAndStoreKeyPair()).rejects.toThrow('keygen failed');
    });
  });

  // ── hasPrivateKey ───────────────────────────────────────────────────────────

  describe('hasPrivateKey', () => {
    it('returns true when SecureStore has a non-empty key', async () => {
      (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce('-----BEGIN RSA PRIVATE KEY-----');
      expect(await hasPrivateKey()).toBe(true);
    });

    it('returns false when SecureStore returns null', async () => {
      (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(null);
      expect(await hasPrivateKey()).toBe(false);
    });

    it('returns false when SecureStore returns an empty string', async () => {
      (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce('');
      expect(await hasPrivateKey()).toBe(false);
    });
  });

  // ── getRecipientPublicKey ───────────────────────────────────────────────────

  describe('getRecipientPublicKey', () => {
    it('fetches and returns public_key on success', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ public_key: 'recipient-pem' }),
      });

      const key = await getRecipientPublicKey('user-123', 'jwt-token');

      expect(global.fetch).toHaveBeenCalledWith(
        'http://test-api.example.com/user/public-key?user_id=user-123',
        { headers: { Authorization: 'Bearer jwt-token' } }
      );
      expect(key).toBe('recipient-pem');
    });

    it('throws the detail message from an error response', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({ detail: 'User not found' }),
      });

      await expect(getRecipientPublicKey('missing', 'jwt-token')).rejects.toThrow('User not found');
    });

    it('throws a fallback message when the error response has no detail', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({}),
      });

      await expect(getRecipientPublicKey('user-123', 'jwt-token')).rejects.toThrow('HTTP 500');
    });
  });

  // ── sealAesKey ──────────────────────────────────────────────────────────────

  describe('sealAesKey', () => {
    it('base64-encodes key bytes and encrypts with RSA-OAEP/sha256', async () => {
      const keyBytes = new Uint8Array([1, 2, 3]);
      const sealed = await sealAesKey(keyBytes, 'recipient-pem');

      expect(RSA.encryptOAEP).toHaveBeenCalledWith(
        btoa(String.fromCharCode(1, 2, 3)),
        'sha256',
        'recipient-pem'
      );
      expect(sealed).toBe('mock-encrypted-base64');
    });
  });

  // ── unsealAesKey ────────────────────────────────────────────────────────────

  describe('unsealAesKey', () => {
    it('decrypts sealed key and returns raw bytes as Uint8Array', async () => {
      const base64Payload = btoa('ABC'); // decodes to [65, 66, 67]
      (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce('private-pem');
      (RSA.decryptOAEP as jest.Mock).mockResolvedValueOnce(base64Payload);

      const bytes = await unsealAesKey('sealed-ciphertext');

      expect(RSA.decryptOAEP).toHaveBeenCalledWith('sealed-ciphertext', 'sha256', 'private-pem');
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(Array.from(bytes)).toEqual([65, 66, 67]);
    });

    it('throws when no private key is stored on the device', async () => {
      (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(null);
      await expect(unsealAesKey('sealed')).rejects.toThrow('[E2EE] No private key found on device');
    });
  });

  // ── initKeyInfrastructure ───────────────────────────────────────────────────

  describe('initKeyInfrastructure', () => {
    it('skips key generation when a private key already exists', async () => {
      (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce('existing-pem');

      await initKeyInfrastructure('user-123', 'jwt-token');

      expect(RSA.generateKeys).not.toHaveBeenCalled();
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('generates a key pair and registers the public key when none exists', async () => {
      (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(null);
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, status: 200 });

      await initKeyInfrastructure('user-123', 'jwt-token');

      expect(RSA.generateKeys).toHaveBeenCalledWith(4096);
      expect(global.fetch).toHaveBeenCalledWith(
        'http://test-api.example.com/user/public-key?user_id=user-123',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({ public_key: 'mock-public-key-pem' }),
        })
      );
    });

    it('throws when registration returns a non-ok, non-204 status', async () => {
      (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(null);
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 500 });

      await expect(initKeyInfrastructure('user-123', 'jwt-token')).rejects.toThrow(
        '[E2EE] Public key registration failed: HTTP 500'
      );
    });

    it('succeeds when registration returns HTTP 204 (no content)', async () => {
      (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(null);
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 204 });

      await expect(initKeyInfrastructure('user-123', 'jwt-token')).resolves.toBeUndefined();
    });
  });

  // ── deletePrivateKey ────────────────────────────────────────────────────────

  describe('deletePrivateKey', () => {
    it('removes the private key from SecureStore', async () => {
      await deletePrivateKey();
      expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('chat_private_key_pem');
    });
  });
});
