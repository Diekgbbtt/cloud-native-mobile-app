import {
  normalizeDiscoverFeedItems,
  type DiscoverFeedItem,
} from '@/utils/discoverFeed';

describe('discoverFeed helpers', () => {
  it('reads feed items from the backend envelope and normalizes field names', () => {
    const items = normalizeDiscoverFeedItems(
      {
        count: 1,
        total: 1,
        items: [
          {
            event_id: 'evt-1',
            title: 'Brunch',
            start_time: '2026-05-05T12:00:00.000Z',
            event_type: 'LONG_PLAN',
            created_by: 'creator-1',
            created_at: '2026-05-05T10:00:00.000Z',
            creator_username: 'host-user',
            distance: 12.34,
            radius: 20,
          },
        ],
      },
      []
    );

    expect(items).toEqual<DiscoverFeedItem[]>([
      expect.objectContaining({
        event_id: 'evt-1',
        created_by_username: 'host-user',
        distance_km: 12.34,
        distance_label: '12.3 km',
        radius_km: 20,
        radius_label: '20 km radius',
        viewer_rsvp: null,
      }),
    ]);
  });

  it('supports raw array payloads defensively', () => {
    const items = normalizeDiscoverFeedItems(
      [
        {
          event_id: 'evt-2',
          title: 'Coffee',
          start_time: '2026-05-05T12:00:00.000Z',
          event_type: 'SPONTANEOUS',
          created_by: 'creator-2',
          created_at: '2026-05-05T10:00:00.000Z',
        },
      ],
      []
    );

    expect(items).toHaveLength(1);
    expect(items[0]?.event_id).toBe('evt-2');
  });

  it('marks locally participating events as attending for cached or network results', () => {
    const items = normalizeDiscoverFeedItems(
      {
        items: [
          {
            event_id: 'evt-3',
            title: 'Dinner',
            start_time: '2026-05-05T12:00:00.000Z',
            event_type: 'LONG_PLAN',
            created_by: 'creator-3',
            created_at: '2026-05-05T10:00:00.000Z',
          },
        ],
      },
      ['evt-3']
    );

    expect(items[0]?.viewer_rsvp).toBe('ATTEND');
  });

  it('normalizes string-typed distance and radius to numbers', () => {
    const items = normalizeDiscoverFeedItems(
      {
        items: [
          {
            event_id: 'evt-str',
            title: 'Run',
            start_time: '2026-05-05T12:00:00.000Z',
            event_type: 'SPONTANEOUS',
            created_by: 'creator-s',
            created_at: '2026-05-05T10:00:00.000Z',
            distance: '8.5',
            radius: '15',
          },
        ],
      },
      []
    );
    expect(items[0]?.distance_km).toBe(8.5);
    expect(items[0]?.radius_km).toBe(15);
    expect(items[0]?.distance_label).toBe('8.5 km');
  });

  it('returns undefined distance/radius for non-numeric string values', () => {
    const items = normalizeDiscoverFeedItems(
      {
        items: [
          {
            event_id: 'evt-nan',
            title: 'Walk',
            start_time: '2026-05-05T12:00:00.000Z',
            event_type: 'SPONTANEOUS',
            created_by: 'creator-n',
            created_at: '2026-05-05T10:00:00.000Z',
            distance: 'far away',
            radius: 'unknown',
          },
        ],
      },
      []
    );
    expect(items[0]?.distance_km).toBeUndefined();
    expect(items[0]?.distance_label).toBeUndefined();
    expect(items[0]?.radius_km).toBeUndefined();
    expect(items[0]?.radius_label).toBeUndefined();
  });

  it('returns empty array when payload has no items and is not an array', () => {
    const items = normalizeDiscoverFeedItems({ count: 0 }, []);
    expect(items).toEqual([]);
  });

  it('returns empty array for null payload', () => {
    const items = normalizeDiscoverFeedItems(null, []);
    expect(items).toEqual([]);
  });

  it('uses pre-computed string distance_label and radius_label when provided', () => {
    const items = normalizeDiscoverFeedItems(
      {
        items: [
          {
            event_id: 'evt-label',
            title: 'Meet',
            start_time: '2026-05-05T12:00:00.000Z',
            event_type: 'LONG_PLAN',
            created_by: 'creator-l',
            created_at: '2026-05-05T10:00:00.000Z',
            distance_label: 'Near',
            radius_label: 'Small',
            distance: 1.0,
            radius: 5,
          },
        ],
      },
      []
    );
    expect(items[0]?.distance_label).toBe('Near');
    expect(items[0]?.radius_label).toBe('Small');
  });

  it('uses distance_km and radius_km fields when present (preferred over distance/radius)', () => {
    const items = normalizeDiscoverFeedItems(
      {
        items: [
          {
            event_id: 'evt-km',
            title: 'Sprint',
            start_time: '2026-05-05T12:00:00.000Z',
            event_type: 'SPONTANEOUS',
            created_by: 'creator-k',
            created_at: '2026-05-05T10:00:00.000Z',
            distance_km: 3.5,
            radius_km: 10,
          },
        ],
      },
      []
    );
    expect(items[0]?.distance_km).toBe(3.5);
    expect(items[0]?.radius_km).toBe(10);
  });

  it('filters out null and non-object items from raw arrays', () => {
    const items = normalizeDiscoverFeedItems(
      [
        null,
        'not an object',
        42,
        {
          event_id: 'evt-real',
          title: 'Real',
          start_time: '2026-05-05T12:00:00.000Z',
          event_type: 'SPONTANEOUS',
          created_by: 'creator-r',
          created_at: '2026-05-05T10:00:00.000Z',
        },
      ],
      []
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.event_id).toBe('evt-real');
  });
});
