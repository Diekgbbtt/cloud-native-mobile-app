// Mock native module that loads successfully but is missing the required methods.
// This exercises the if-condition false branch: nativeStorage exists but the check fails.
jest.mock('@react-native-async-storage/async-storage', () => ({
  default: { someOtherMethod: jest.fn() }, // missing getItem / setItem / removeItem
}));

import storage from '@/app/utils/safeAsyncStorage';

describe('safeAsyncStorage — native module missing required methods', () => {
  it('falls back to in-memory storage when native module lacks required methods', () => {
    expect(storage).toBeDefined();
    expect(typeof storage.getItem).toBe('function');
    expect(typeof storage.setItem).toBe('function');
    expect(typeof storage.removeItem).toBe('function');
  });

  it('in-memory fallback stores and retrieves values', async () => {
    await storage.setItem('fallback-key', 'fallback-value');
    const value = await storage.getItem('fallback-key');
    expect(value).toBe('fallback-value');
  });
});
