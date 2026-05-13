module.exports = {
  getRandomBytesAsync: jest.fn().mockResolvedValue(new Uint8Array(32)),
  getRandomValues: jest.fn((arr) => arr),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256', SHA512: 'SHA-512' },
  digestStringAsync: jest.fn().mockResolvedValue('mock-digest'),
};
