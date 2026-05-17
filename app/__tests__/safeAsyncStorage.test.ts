import storage from '@/app/utils/safeAsyncStorage';

describe('safeAsyncStorage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('fallback in-memory storage', () => {
    it('should provide a valid storage object', () => {
      expect(storage).toBeDefined();
      expect(storage).toHaveProperty('getItem');
      expect(storage).toHaveProperty('setItem');
      expect(storage).toHaveProperty('removeItem');
    });

    it('should have getItem method', async () => {
      expect(typeof storage.getItem).toBe('function');
      const result = await storage.getItem('test-key');
      expect(result).toBeNull();
    });

    it('should have setItem method', async () => {
      expect(typeof storage.setItem).toBe('function');
      await storage.setItem('test-key', 'test-value');
    });

    it('should have removeItem method', async () => {
      expect(typeof storage.removeItem).toBe('function');
      await storage.removeItem('test-key');
    });
  });

  describe('storage operations', () => {
    it('should store and retrieve values', async () => {
      await storage.setItem('key1', 'value1');
      const value = await storage.getItem('key1');
      expect(value).toBe('value1');
    });

    it('should return null for missing keys', async () => {
      const value = await storage.getItem('nonexistent-key-' + Date.now());
      expect(value).toBeNull();
    });

    it('should update existing values', async () => {
      await storage.setItem('key2', 'original');
      await storage.setItem('key2', 'updated');
      const value = await storage.getItem('key2');
      expect(value).toBe('updated');
    });

    it('should remove values', async () => {
      await storage.setItem('key3', 'value3');
      await storage.removeItem('key3');
      const value = await storage.getItem('key3');
      expect(value).toBeNull();
    });

    it('should handle multiple keys independently', async () => {
      await storage.setItem('keyA', 'valueA');
      await storage.setItem('keyB', 'valueB');
      
      const valueA = await storage.getItem('keyA');
      const valueB = await storage.getItem('keyB');
      
      expect(valueA).toBe('valueA');
      expect(valueB).toBe('valueB');
    });

    it('should handle empty string values', async () => {
      await storage.setItem('empty', '');
      const value = await storage.getItem('empty');
      expect(value).toBe('');
    });

    it('should handle special characters in values', async () => {
      const specialValue = '{"key": "value"}\n\t\r';
      await storage.setItem('special', specialValue);
      const value = await storage.getItem('special');
      expect(value).toBe(specialValue);
    });

    it('should handle special characters in keys', async () => {
      const specialKey = 'key.with.dots:and:colons';
      await storage.setItem(specialKey, 'value');
      const value = await storage.getItem(specialKey);
      expect(value).toBe('value');
    });
  });

  describe('edge cases', () => {
    it('should handle rapid setItem/getItem calls', async () => {
      await storage.setItem('rapid1', 'value1');
      await storage.setItem('rapid2', 'value2');
      await storage.setItem('rapid3', 'value3');
      
      const v1 = await storage.getItem('rapid1');
      const v2 = await storage.getItem('rapid2');
      const v3 = await storage.getItem('rapid3');
      
      expect(v1).toBe('value1');
      expect(v2).toBe('value2');
      expect(v3).toBe('value3');
    });

    it('should handle removeItem on non-existent key', async () => {
      await expect(storage.removeItem('never-existed')).resolves.toBeUndefined();
    });

    it('should handle duplicate removals', async () => {
      await storage.setItem('dup', 'value');
      await storage.removeItem('dup');
      await storage.removeItem('dup');
      const value = await storage.getItem('dup');
      expect(value).toBeNull();
    });

    it('should handle large values', async () => {
      const largeValue = 'x'.repeat(10000);
      await storage.setItem('large', largeValue);
      const value = await storage.getItem('large');
      expect(value).toBe(largeValue);
    });

    it('should handle unicode characters', async () => {
      const unicodeValue = '你好世界 🌍 مرحبا العالم';
      await storage.setItem('unicode', unicodeValue);
      const value = await storage.getItem('unicode');
      expect(value).toBe(unicodeValue);
    });
  });

  describe('fallback behavior when native module unavailable', () => {
    it('should provide storage interface', () => {
      // When native module is unavailable, storage should still be available
      expect(storage).toBeDefined();
      expect(typeof storage.getItem).toBe('function');
      expect(typeof storage.setItem).toBe('function');
      expect(typeof storage.removeItem).toBe('function');
    });

    it('should all methods return promises', async () => {
      const getItemPromise = storage.getItem('test');
      const setItemPromise = storage.setItem('test', 'value');
      const removeItemPromise = storage.removeItem('test');
      
      expect(getItemPromise).toBeInstanceOf(Promise);
      expect(setItemPromise).toBeInstanceOf(Promise);
      expect(removeItemPromise).toBeInstanceOf(Promise);
      
      await getItemPromise;
      await setItemPromise;
      await removeItemPromise;
    });
  });
});
