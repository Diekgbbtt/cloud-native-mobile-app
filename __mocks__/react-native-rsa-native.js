module.exports = {
  RSA: {
    generateKeys: jest.fn().mockResolvedValue({
      public: 'mock-public-key-pem',
      private: 'mock-private-key-pem',
    }),
    encryptOAEP: jest.fn().mockResolvedValue('mock-encrypted-base64'),
    decryptOAEP: jest.fn().mockResolvedValue('mock-decrypted-base64'),
  },
};
