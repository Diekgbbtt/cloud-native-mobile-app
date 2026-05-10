import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import { generateAESKey, generateIV, encryptFileData, decryptFileData } from '../cryptoMedia';
import CryptoJS from 'crypto-js';

jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: jest.fn(),
  getRandomValues: jest.fn(),
}));

jest.mock('expo-file-system', () => ({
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
}));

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
    it('should read file, encrypt with CryptoJS, and write to temp file', async () => {
      const mockFileUri = 'file:///test.jpg';
      const mockBase64 = 'SGVsbG8='; // "Hello"
      const mockKey = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.random(32));
      const mockIv = CryptoJS.enc.Base64.stringify(CryptoJS.lib.WordArray.random(16));

      (FileSystem.readAsStringAsync as jest.Mock).mockResolvedValue(mockBase64);
      (FileSystem.writeAsStringAsync as jest.Mock).mockResolvedValue(undefined);

      const tempUri = await encryptFileData(mockFileUri, mockKey, mockIv);

      expect(FileSystem.readAsStringAsync).toHaveBeenCalledWith(mockFileUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      expect(FileSystem.writeAsStringAsync).toHaveBeenCalled();
      expect(tempUri).toContain('file:///mock-cache/encrypted_');
    });
  });

  describe('decryptFileData', () => {
    it('should decrypt valid ciphertext and write to temp file', async () => {
      // 1. Create valid encrypted data
      const originalData = 'Hello World';
      const key = CryptoJS.lib.WordArray.random(32);
      const iv = CryptoJS.lib.WordArray.random(16);
      const encrypted = CryptoJS.AES.encrypt(originalData, key, { iv: iv });
      
      // Convert to Uint8Array as decryptFileData expects
      const encryptedBase64 = encrypted.toString();
      const binaryString = atob(encryptedBase64);
      const encryptedBytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        encryptedBytes[i] = binaryString.charCodeAt(i);
      }

      const keyBase64 = CryptoJS.enc.Base64.stringify(key);
      const ivBase64 = CryptoJS.enc.Base64.stringify(iv);

      (FileSystem.writeAsStringAsync as jest.Mock).mockResolvedValue(undefined);

      const tempUri = await decryptFileData(encryptedBytes, keyBase64, ivBase64);

      expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
        expect.stringContaining('decrypted_'),
        btoa(originalData), // Since originalData is text, its base64 should be written
        { encoding: FileSystem.EncodingType.Base64 }
      );
      expect(tempUri).toContain('file:///mock-cache/decrypted_');
    });
  });
});
