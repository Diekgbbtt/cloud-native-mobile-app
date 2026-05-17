jest.mock('@/utils/storageClient', () => {
  const store = new Map<string, string>();

  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (key: string) => store.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        store.delete(key);
      }),
      clear: jest.fn(async () => {
        store.clear();
      }),
    },
  };
});

import storageClient from '@/utils/storageClient';
import {
  DISCOVER_FEED_TTL_MS,
  clearCachedFeed,
  getCachedFeed,
  getFeedCacheKey,
  setCachedFeed,
} from '@/utils/feedCache';

describe('feedCache', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-05-05T10:00:00.000Z'));
    jest.clearAllMocks();
    await storageClient.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('builds cache keys from rounded coordinates', () => {
    expect(getFeedCacheKey('around', 41.1234, 12.9876)).toBe('discover_around_41.12_12.99');
    expect(getFeedCacheKey('beyond', 41.125, 12.984)).toBe('discover_beyond_41.13_12.98');
  });

  it('returns cached page-zero data inside the ttl window', async () => {
    const payload = [{ event_id: 'evt-1' }];

    await setCachedFeed('around', 41.1234, 12.9876, payload);

    jest.advanceTimersByTime(DISCOVER_FEED_TTL_MS - 1);

    await expect(getCachedFeed('around', 41.1234, 12.9876)).resolves.toEqual(payload);
  });

  it('expires stale cache entries and removes them', async () => {
    const payload = [{ event_id: 'evt-1' }];

    await setCachedFeed('around', 41.1234, 12.9876, payload);

    jest.advanceTimersByTime(DISCOVER_FEED_TTL_MS + 1);

    await expect(getCachedFeed('around', 41.1234, 12.9876)).resolves.toBeNull();
    expect(storageClient.removeItem).toHaveBeenCalledWith('discover_around_41.12_12.99');
  });

  it('treats materially different rounded coordinates as separate cache buckets', async () => {
    const payload = [{ event_id: 'evt-1' }];

    await setCachedFeed('around', 41.1234, 12.9876, payload);

    await expect(getCachedFeed('around', 41.1351, 12.9876)).resolves.toBeNull();
  });

  it('clears a specific cache bucket on demand', async () => {
    await setCachedFeed('beyond', 41.1234, 12.9876, [{ event_id: 'evt-2' }]);

    await clearCachedFeed('beyond', 41.1234, 12.9876);

    await expect(getCachedFeed('beyond', 41.1234, 12.9876)).resolves.toBeNull();
    expect(storageClient.removeItem).toHaveBeenCalledWith('discover_beyond_41.12_12.99');
  });
});
