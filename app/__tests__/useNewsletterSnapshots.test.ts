import * as NewsletterModule from '@/app/_hooks/useNewsletterSnapshots';
import storage from '@/app/utils/safeAsyncStorage';
import { getApiBaseUrl } from '@/constants/apiUrl';

jest.mock('@/app/utils/safeAsyncStorage');
jest.mock('@/constants/apiUrl');

const mockStorage = storage as jest.Mocked<typeof storage>;
const mockGetApiBaseUrl = getApiBaseUrl as jest.Mock;

describe('useNewsletterSnapshots', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetApiBaseUrl.mockReturnValue('http://localhost:3000');
    mockStorage.getItem.mockResolvedValue(null);
    mockStorage.setItem.mockResolvedValue(undefined);
    mockStorage.removeItem.mockResolvedValue(undefined);
    global.fetch = jest.fn();
  });

  describe('cacheNewsletterSnapshot', () => {
    it('should cache a valid newsletter', () => {
      const newsletter: NewsletterModule.MorningNewsletterPayload = {
        newsletter_id: 'nl-1',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [],
        metadata: {
          total_friends_featured: 0,
          total_posts: 0,
          total_events: 0,
          caching_ttl_days: 2,
        },
      };

      const result = NewsletterModule.cacheNewsletterSnapshot(newsletter);

      expect(result).toEqual(newsletter);
    });

    it('should return null for null input', () => {
      const result = NewsletterModule.cacheNewsletterSnapshot(null);
      expect(result).toBeNull();
    });

    it('should return null for undefined input', () => {
      const result = NewsletterModule.cacheNewsletterSnapshot(undefined);
      expect(result).toBeNull();
    });

    it('should return null for newsletter without newsletter_id', () => {
      const newsletter = {
        newsletter_id: '',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [],
        metadata: {
          total_friends_featured: 0,
          total_posts: 0,
          total_events: 0,
          caching_ttl_days: 2,
        },
      };

      const result = NewsletterModule.cacheNewsletterSnapshot(newsletter as any);
      expect(result).toBeNull();
    });
  });

  describe('getCachedNewsletterSnapshot', () => {
    it('should retrieve cached newsletter', () => {
      const newsletter: NewsletterModule.MorningNewsletterPayload = {
        newsletter_id: 'nl-1',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [],
        metadata: {
          total_friends_featured: 0,
          total_posts: 0,
          total_events: 0,
          caching_ttl_days: 2,
        },
      };

      NewsletterModule.cacheNewsletterSnapshot(newsletter);
      const result = NewsletterModule.getCachedNewsletterSnapshot('nl-1');

      expect(result).toEqual(newsletter);
    });

    it('should return null for non-existent cache entry', () => {
      const result = NewsletterModule.getCachedNewsletterSnapshot('non-existent');
      expect(result).toBeNull();
    });

    it('should return null for empty newsletter id', () => {
      const result = NewsletterModule.getCachedNewsletterSnapshot('');
      expect(result).toBeNull();
    });
  });

  describe('clearNewsletterSnapshotCache', () => {
    it('should clear all cached newsletters', () => {
      const newsletter: NewsletterModule.MorningNewsletterPayload = {
        newsletter_id: 'nl-1',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [],
        metadata: {
          total_friends_featured: 0,
          total_posts: 0,
          total_events: 0,
          caching_ttl_days: 2,
        },
      };

      NewsletterModule.cacheNewsletterSnapshot(newsletter);
      NewsletterModule.clearNewsletterSnapshotCache();

      const result = NewsletterModule.getCachedNewsletterSnapshot('nl-1');
      expect(result).toBeNull();
    });
  });

  describe('invalidateNewsletterCache', () => {
    it('should clear cache and persistent storage', async () => {
      const newsletter: NewsletterModule.MorningNewsletterPayload = {
        newsletter_id: 'nl-1',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [],
        metadata: {
          total_friends_featured: 0,
          total_posts: 0,
          total_events: 0,
          caching_ttl_days: 2,
        },
      };

      NewsletterModule.cacheNewsletterSnapshot(newsletter);
      await NewsletterModule.invalidateNewsletterCache();

      expect(mockStorage.removeItem).toHaveBeenCalledWith('@bubble/newsletter_id');
      const result = NewsletterModule.getCachedNewsletterSnapshot('nl-1');
      expect(result).toBeNull();
    });

    it('should handle removeItem failures silently', async () => {
      mockStorage.removeItem.mockRejectedValueOnce(new Error('Storage error'));

      await expect(NewsletterModule.invalidateNewsletterCache()).resolves.toBeUndefined();
    });
  });

  describe('setPersistentNewsletterId', () => {
    it('should save newsletter id to storage', async () => {
      await NewsletterModule.setPersistentNewsletterId('nl-1');

      expect(mockStorage.setItem).toHaveBeenCalledWith('@bubble/newsletter_id', 'nl-1');
    });

    it('should handle storage failures silently', async () => {
      mockStorage.setItem.mockRejectedValueOnce(new Error('Storage error'));

      await expect(
        NewsletterModule.setPersistentNewsletterId('nl-1')
      ).resolves.toBeUndefined();
    });
  });

  describe('fetchLatestNewsletterSnapshot', () => {
    it('should fetch latest newsletter', async () => {
      const mockResponse: NewsletterModule.MorningNewsletterPayload = {
        newsletter_id: 'nl-1',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [],
        metadata: {
          total_friends_featured: 0,
          total_posts: 0,
          total_events: 0,
          caching_ttl_days: 2,
        },
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify(mockResponse),
      });

      const result = await NewsletterModule.fetchLatestNewsletterSnapshot({
        userId: 'user-1',
        authToken: 'token-123',
      });

      expect(result.newsletter_id).toBe('nl-1');
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/newsletter/latest?user_id=user-1'),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer token-123',
          }),
        })
      );
    });

    it('should throw error if user_id is missing', async () => {
      await expect(
        NewsletterModule.fetchLatestNewsletterSnapshot({
          userId: '',
          authToken: 'token-123',
        })
      ).rejects.toThrow('user_id is required');
    });

    it('should throw error if authToken is missing', async () => {
      await expect(
        NewsletterModule.fetchLatestNewsletterSnapshot({
          userId: 'user-1',
          authToken: '',
        })
      ).rejects.toThrow('auth token is required');
    });

    it('should return stub for failed response without newsletter_id', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ user_id: 'user-1' }),
      });

      const result = await NewsletterModule.fetchLatestNewsletterSnapshot({
        userId: 'user-1',
        authToken: 'token-123',
      });

      expect(result.newsletter_id).toBe('');
      expect(result.user_id).toBe('user-1');
      expect(result.friends_data).toEqual([]);
    });

    it('should throw error on failed response', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: 'Not found' }),
      });

      await expect(
        NewsletterModule.fetchLatestNewsletterSnapshot({
          userId: 'user-1',
          authToken: 'token-123',
        })
      ).rejects.toThrow('Not found');
    });

    it('should handle malformed JSON', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        text: async () => 'invalid json {',
      });

      const result = await NewsletterModule.fetchLatestNewsletterSnapshot({
        userId: 'user-1',
        authToken: 'token-123',
      });

      expect(result.newsletter_id).toBe('');
      expect(result.friends_data).toEqual([]);
    });
  });

  describe('fetchNewsletterSnapshot', () => {
    it('should fetch specific newsletter', async () => {
      const mockResponse: NewsletterModule.MorningNewsletterPayload = {
        newsletter_id: 'nl-1',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [],
        metadata: {
          total_friends_featured: 0,
          total_posts: 0,
          total_events: 0,
          caching_ttl_days: 2,
        },
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify(mockResponse),
      });

      const result = await NewsletterModule.fetchNewsletterSnapshot({
        userId: 'user-1',
        authToken: 'token-123',
        newsletterId: 'nl-1',
      });

      expect(result.newsletter_id).toBe('nl-1');
    });

    it('should use cache if forceRefresh is false', async () => {
      const mockResponse: NewsletterModule.MorningNewsletterPayload = {
        newsletter_id: 'nl-1',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [],
        metadata: {
          total_friends_featured: 0,
          total_posts: 0,
          total_events: 0,
          caching_ttl_days: 2,
        },
      };

      NewsletterModule.cacheNewsletterSnapshot(mockResponse);

      const result = await NewsletterModule.fetchNewsletterSnapshot({
        userId: 'user-1',
        authToken: 'token-123',
        newsletterId: 'nl-1',
        forceRefresh: false,
      });

      expect(result).toEqual(mockResponse);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should bypass cache if forceRefresh is true', async () => {
      const mockResponse: NewsletterModule.MorningNewsletterPayload = {
        newsletter_id: 'nl-1',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [],
        metadata: {
          total_friends_featured: 0,
          total_posts: 0,
          total_events: 0,
          caching_ttl_days: 2,
        },
      };

      NewsletterModule.cacheNewsletterSnapshot(mockResponse);

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify(mockResponse),
      });

      const result = await NewsletterModule.fetchNewsletterSnapshot({
        userId: 'user-1',
        authToken: 'token-123',
        newsletterId: 'nl-1',
        forceRefresh: true,
      });

      expect(global.fetch).toHaveBeenCalled();
    });

    it('should throw error if newsletterId is missing', async () => {
      await expect(
        NewsletterModule.fetchNewsletterSnapshot({
          userId: 'user-1',
          authToken: 'token-123',
          newsletterId: '',
        })
      ).rejects.toThrow('newsletter_id is required');
    });
  });

  describe('loadNewsletterSnapshot', () => {
    it('should load from persistent storage', async () => {
      mockStorage.getItem.mockResolvedValueOnce('nl-1');

      const mockResponse: NewsletterModule.MorningNewsletterPayload = {
        newsletter_id: 'nl-1',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [],
        metadata: {
          total_friends_featured: 0,
          total_posts: 0,
          total_events: 0,
          caching_ttl_days: 2,
        },
      };

      NewsletterModule.cacheNewsletterSnapshot(mockResponse);

      const result = await NewsletterModule.loadNewsletterSnapshot({
        userId: 'user-1',
        authToken: 'token-123',
      });

      expect(result).toEqual(mockResponse);
    });

    it('should return null if persistent id is missing', async () => {
      mockStorage.getItem.mockResolvedValueOnce(null);

      const result = await NewsletterModule.loadNewsletterSnapshot({
        userId: 'user-1',
        authToken: 'token-123',
      });

      expect(result).toBeNull();
    });

    it('should clear storage on fetch error', async () => {
      mockStorage.getItem.mockResolvedValueOnce('nl-99');

      (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

      const result = await NewsletterModule.loadNewsletterSnapshot({
        userId: 'user-1',
        authToken: 'token-123',
      });

      expect(result).toBeNull();
      expect(mockStorage.removeItem).toHaveBeenCalledWith('@bubble/newsletter_id');
    });
  });

  describe('newsletter data structures', () => {
    it('should cache newsletter with friends data', () => {
      const newsletter: NewsletterModule.MorningNewsletterPayload = {
        newsletter_id: 'nl-1',
        user_id: 'user-1',
        date: '2025-05-03',
        generated_at_utc: '2025-05-03T08:00:00Z',
        user_local_time: '09:00',
        friends_data: [
          {
            friend_id: 'friend-1',
            friend_name: 'Alice',
            friend_avatar_url: 'https://example.com/alice.jpg',
            daily_post: {
              content_id: 'post-1',
              post_text: 'Hello world',
              image_url: 'https://example.com/post.jpg',
              created_at: '2025-05-03T08:00:00Z',
              likes_count: 10,
            },
            events: [
              {
                event_id: 'event-1',
                title: 'Party',
                event_type: 'party',
                start_time: '2025-05-03T19:00:00Z',
                attendees_count: 5,
              },
            ],
          },
        ],
        metadata: {
          total_friends_featured: 1,
          total_posts: 1,
          total_events: 1,
          caching_ttl_days: 2,
        },
      };

      const result = NewsletterModule.cacheNewsletterSnapshot(newsletter);

      expect(result?.friends_data).toHaveLength(1);
      expect(result?.friends_data[0].friend_name).toBe('Alice');
    });
  });
});
