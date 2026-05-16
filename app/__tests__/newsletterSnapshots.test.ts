import {
  cacheNewsletterSnapshot,
  clearNewsletterSnapshotCache,
  fetchLatestNewsletterSnapshot,
  fetchNewsletterSnapshot,
  getCachedNewsletterSnapshot,
} from '../_hooks/useNewsletterSnapshots';

jest.mock('@/constants/apiUrl', () => ({
  getApiBaseUrl: () => 'http://test-api.example.com',
}));

function buildNewsletter(overrides: Record<string, unknown> = {}) {
  return {
    newsletter_id: 'newsletter-1',
    user_id: 'user-1',
    date: '2026-04-23',
    generated_at_utc: '2026-04-23T08:30:00Z',
    user_local_time: '08:30',
    friends_data: [],
    metadata: {
      total_friends_featured: 0,
      total_posts: 0,
      total_events: 0,
      caching_ttl_days: 30,
    },
    ...overrides,
  };
}

function mockFetchOk(body: Record<string, unknown>) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  clearNewsletterSnapshotCache();
  global.fetch = jest.fn();
});

describe('newsletter snapshot helpers', () => {
  it('caches the latest newsletter snapshot keyed by newsletter_id', async () => {
    const payload = buildNewsletter();
    mockFetchOk(payload);

    const result = await fetchLatestNewsletterSnapshot({
      userId: 'user-1',
      authToken: 'token-1',
    });

    expect(result).toEqual(payload);
    expect(getCachedNewsletterSnapshot('newsletter-1')).toEqual(payload);
    expect(global.fetch).toHaveBeenCalledWith(
      'http://test-api.example.com/newsletter/latest?user_id=user-1',
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-1',
        },
      },
    );
  });

  it('returns a cached snapshot without refetching when newsletter_id is already cached', async () => {
    const cachedNewsletter = buildNewsletter({ newsletter_id: 'newsletter-2' });
    cacheNewsletterSnapshot(cachedNewsletter);

    const result = await fetchNewsletterSnapshot({
      userId: 'user-1',
      authToken: 'token-1',
      newsletterId: 'newsletter-2',
    });

    expect(result).toBe(cachedNewsletter);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('throws an error when newsletter_id is missing', async () => {
    await expect(
      fetchNewsletterSnapshot({
        userId: 'user-1',
        authToken: 'token-1',
        newsletterId: '',
      }),
    ).rejects.toThrow('newsletter_id is required to load a snapshot');
  });
});