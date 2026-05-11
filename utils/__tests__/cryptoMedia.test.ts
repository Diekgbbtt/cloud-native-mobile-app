import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { generateAESKey, generateIV, encryptFileData, decryptFileData } from '../cryptoMedia';
import CryptoJS from 'crypto-js';

jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: jest.fn(),
  getRandomValues: jest.fn(),
}));

const mockFileSystemModule = {
  readAsStringAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
  getInfoAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  moveAsync: jest.fn(),
  deleteAsync: jest.fn(),
  cacheDirectory: 'file:///mock-cache/',
  documentDirectory: 'file:///mock-doc/',
  EncodingType: {
    Base64: 'base64',
  },
};

jest.mock('expo-file-system', () => mockFileSystemModule);
jest.mock('expo-file-system/legacy', () => mockFileSystemModule);

describe('cryptoMedia', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('generateAESKey', () => {
    it('should generate a 32-byte AES key and return it as base64', async () => {
      const mockBytes = new Uint8Array(32).fill(1);
      (Crypto.getRandomBytesAsync as jest.Mock).mockResolvedValue(mockBytes);

      const key = await generateAESKey();

      expect(Crypto.getRandomBytesAsync).toHaveBeenCalledWith(32);
      const expectedBase64 = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.create(mockBytes as any));
      expect(key).toBe(expectedBase64);
    });
  });

  describe('encryptFileData', () => {
    it('should read file, encrypt with CryptoJS, and return ciphertext string', async () => {
      const mockFileUri = 'file:///test.jpg';
      const mockBase64 = 'SGVsbG8='; // "Hello"
      const mockKey = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.random(32));
      const mockIv = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.random(16));

      (FileSystem.readAsStringAsync as jest.Mock).mockResolvedValue(mockBase64);

      const ciphertext = await encryptFileData(mockFileUri, mockKey, mockIv);

      expect(FileSystem.readAsStringAsync).toHaveBeenCalledWith(mockFileUri, {
        encoding: 'base64',
      });
      // encryptFileData returns a ciphertext string, it does not write a file
      expect(typeof ciphertext).toBe('string');
      expect(ciphertext.length).toBeGreaterThan(0);
    });
  });

  describe('decryptFileData', () => {
    it('should decrypt valid ciphertext string and write recovered data to temp file', async () => {
      const originalData = 'SGVsbG8='; // a base64 string (as the function would receive from encryptFileData)
      const key = CryptoJS.lib.WordArray.random(32);
      const iv = CryptoJS.lib.WordArray.random(16);

      // Encrypt the same way encryptFileData does: AES-CBC-PKCS7 on a UTF-8 string
      const ciphertextString = CryptoJS.AES.encrypt(originalData, key, {
        iv,
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
      }).toString();

      const keyBase64 = CryptoJS.enc.Base64.stringify(key);
      const ivBase64 = CryptoJS.enc.Base64.stringify(iv);

      (FileSystem.writeAsStringAsync as jest.Mock).mockResolvedValue(undefined);

      const tempUri = await decryptFileData(ciphertextString, keyBase64, ivBase64);

      // The function decrypts to a UTF-8 string and writes it as base64-encoded content
      expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
        expect.stringContaining('decrypted_'),
        originalData,
        { encoding: 'base64' }
      );
      expect(tempUri).toContain('file:///mock-cache/decrypted_');
    });
  });
});
