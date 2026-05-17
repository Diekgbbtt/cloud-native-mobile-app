type AsyncStorageLike = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

const memoryStore = new Map<string, string>();

const fallbackAsyncStorage: AsyncStorageLike = {
  getItem: async (key) => memoryStore.get(key) ?? null,
  setItem: async (key, value) => {
    memoryStore.set(key, value);
  },
  removeItem: async (key) => {
    memoryStore.delete(key);
  },
};

let storage: AsyncStorageLike = fallbackAsyncStorage;

try {
  const nativeStorage = require('@react-native-async-storage/async-storage').default;
  if (nativeStorage?.getItem && nativeStorage?.setItem && nativeStorage?.removeItem) {
    storage = nativeStorage as AsyncStorageLike;
  }
} catch (error: any) {
  console.warn(
    '[@RNC/AsyncStorage] Native module unavailable. Falling back to in-memory storage.\n' +
      `Reason: ${error?.message ?? 'unknown error'}`
  );
}

export default storage;
