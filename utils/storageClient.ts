/**
 * Storage Client - Provides AsyncStorage with fallback support
 * Handles cases where native AsyncStorage isn't properly linked (common in Expo development)
 */

// In-memory fallback storage for development
const fallbackStorage: Record<string, string> = {};

/**
 * Fallback storage implementation using in-memory object
 */
const fallbackAsyncStorage = {
    setItem: async (key: string, value: string) => {
        fallbackStorage[key] = value;
        return null;
    },
    getItem: async (key: string) => {
        return fallbackStorage[key] ?? null;
    },
    removeItem: async (key: string) => {
        delete fallbackStorage[key];
        return null;
    },
    clear: async () => {
        Object.keys(fallbackStorage).forEach(key => delete fallbackStorage[key]);
        return null;
    },
};

/**
 * Storage client with automatic fallback
 * First tries to use native AsyncStorage, falls back to in-memory if not available
 */
const storageClient = (() => {
    try {
        // Lazy load to avoid import-time errors
        const AsyncStorageNative = require('@react-native-async-storage/async-storage').default;
        
        // Test if native AsyncStorage is available
        if (AsyncStorageNative && AsyncStorageNative.setItem) {
            console.log('[STORAGE] Using native AsyncStorage');
            return AsyncStorageNative;
        }
    } catch (error) {
        console.warn('[STORAGE] Native AsyncStorage not available, using fallback', error);
    }

    console.warn('[STORAGE] Using in-memory fallback storage (development mode)');
    return fallbackAsyncStorage;
})();

export default storageClient;

