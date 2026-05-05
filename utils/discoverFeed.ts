export type DiscoverFeedItem = {
  event_id: string;
  title: string;
  description?: string;
  place?: {
    name: string;
    formatted_address: string;
    city?: string | null;
    country?: string | null;
    source?: string;
  };
  location_lat?: number;
  location_lon?: number;
  start_time: string;
  event_type: string;
  created_by: string;
  created_by_username?: string;
  created_at: string;
  participant_limit?: number;
  distance_km?: number;
  distance_label?: string;
  radius_km?: number;
  radius_label?: string;
  viewer_rsvp?: 'ATTEND' | 'DECLINE' | 'MAYBE' | null;
};

type FeedEnvelope = {
  items?: unknown[];
};

function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function normalizeDiscoverFeedItems(
  payload: unknown,
  participatingEventIds: string[]
): DiscoverFeedItem[] {
  const rawItems = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as FeedEnvelope | null | undefined)?.items)
      ? (payload as FeedEnvelope).items!
      : [];

  const participatingSet = new Set(participatingEventIds);

  return rawItems
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => {
      const distanceKm = toNumber(item.distance_km ?? item.distance);
      const radiusKm = toNumber(item.radius_km ?? item.radius);
      const eventId = String(item.event_id ?? '');

      return {
        ...item,
        event_id: eventId,
        title: String(item.title ?? ''),
        start_time: String(item.start_time ?? ''),
        event_type: String(item.event_type ?? ''),
        created_by: String(item.created_by ?? ''),
        created_at: String(item.created_at ?? ''),
        created_by_username: String(item.created_by_username ?? item.creator_username ?? ''),
        distance_km: distanceKm,
        distance_label:
          typeof item.distance_label === 'string'
            ? item.distance_label
            : distanceKm != null
              ? `${distanceKm.toFixed(1)} km`
              : undefined,
        radius_km: radiusKm,
        radius_label:
          typeof item.radius_label === 'string'
            ? item.radius_label
            : radiusKm != null
              ? `${radiusKm.toFixed(0)} km radius`
              : undefined,
        viewer_rsvp: participatingSet.has(eventId) ? 'ATTEND' : null,
      } as DiscoverFeedItem;
    });
}
