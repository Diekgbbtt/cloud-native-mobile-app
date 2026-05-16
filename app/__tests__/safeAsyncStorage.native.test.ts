// Mock @react-native-async-storage/async-storage with a working native implementation.
// This is hoisted before safeAsyncStorage.ts is loaded, so the module's try block
// succeeds and the if-condition (has all required methods) evaluates to true.
jest.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: jest.fn().mockResolvedValue('native-value'),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
  },
}));

import storage from '@/app/utils/safeAsyncStorage';

describe('safeAsyncStorage — native path (all required methods present)', () => {
  it('exports the native storage object when all methods are available', () => {
    expect(storage).toBeDefined();
    expect(typeof storage.getItem).toBe('function');
    expect(typeof storage.setItem).toBe('function');
    expect(typeof storage.removeItem).toBe('function');
  });

  it('getItem delegates to the native module', async () => {
    const value = await storage.getItem('any-key');
    expect(value).toBe('native-value');
  });

  it('setItem delegates to the native module', async () => {
    await expect(storage.setItem('key', 'value')).resolves.toBeUndefined();
  });

  it('removeItem delegates to the native module', async () => {
    await expect(storage.removeItem('key')).resolves.toBeUndefined();
  });
});
