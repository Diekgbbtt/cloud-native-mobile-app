import storageClient from './storageClient';

export const DISCOVER_FEED_TTL_MS = 5 * 60 * 1000;
const DISCOVER_FEED_PREFIX = 'discover';

interface CachedData<T> {
    data: T;
    timestamp: number;
}

export function getFeedCacheKey(feedType: string, lat: number, lon: number): string {
    const latRounded = lat.toFixed(2);
    const lonRounded = lon.toFixed(2);
    return `${DISCOVER_FEED_PREFIX}_${feedType}_${latRounded}_${lonRounded}`;
}

export const getCachedFeed = async <T>(feedType: string, lat: number, lon: number): Promise<T | null> => {
    try {
        const key = getFeedCacheKey(feedType, lat, lon);
        const cached = await storageClient.getItem(key);
        if (!cached) return null;

        const parsed = JSON.parse(cached) as CachedData<T>;
        
        if (Date.now() - parsed.timestamp >= DISCOVER_FEED_TTL_MS) {
            await storageClient.removeItem(key);
            return null;
        }

        return parsed.data;
    } catch (e) {
        console.error('[CACHE] Error reading feed cache', e);
        return null;
    }
};

export const setCachedFeed = async <T>(feedType: string, lat: number, lon: number, data: T): Promise<void> => {
    try {
        const key = getFeedCacheKey(feedType, lat, lon);
        const payload: CachedData<T> = {
            data,
            timestamp: Date.now(),
        };
        await storageClient.setItem(key, JSON.stringify(payload));
    } catch (e) {
        console.error('[CACHE] Error setting feed cache', e);
    }
};

export const clearCachedFeed = async (feedType: string, lat: number, lon: number): Promise<void> => {
    try {
        await storageClient.removeItem(getFeedCacheKey(feedType, lat, lon));
    } catch (e) {
        console.error('[CACHE] Error clearing feed cache', e);
    }
};
