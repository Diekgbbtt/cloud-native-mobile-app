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
});
