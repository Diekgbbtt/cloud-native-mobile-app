import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApiBaseUrl } from '@/constants/apiUrl';

const NEWSLETTER_ID_KEY = '@bubble/newsletter_id';

async function getPersistentNewsletterId(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(NEWSLETTER_ID_KEY);
  } catch {
    return null;
  }
}

export async function setPersistentNewsletterId(id: string): Promise<void> {
  try {
    await AsyncStorage.setItem(NEWSLETTER_ID_KEY, id);
  } catch {
    // silently fail — in-memory cache still works
  }
}

async function clearPersistentNewsletterId(): Promise<void> {
  try {
    await AsyncStorage.removeItem(NEWSLETTER_ID_KEY);
  } catch {
    // silently fail
  }
}

export async function invalidateNewsletterCache(): Promise<void> {
  newsletterCache.clear();
  await clearPersistentNewsletterId();
}

export interface DailyPostData {
  content_id: string;
  post_text: string;
  image_url?: string;
  created_at: string;
  likes_count: number;
}

export interface EventData {
  event_id: string;
  title: string;
  description?: string;
  location_lat?: number;
  location_lon?: number;
  location_name?: string;
  event_type: string;
  start_time: string;
  end_time?: string;
  cover_image_url?: string;
  attendees_count: number;
}

export interface FriendNewsletterData {
  friend_id: string;
  friend_name: string;
  friend_avatar_url?: string;
  daily_post?: DailyPostData;
  events: EventData[];
}

export interface MorningNewsletterPayload {
  newsletter_id: string;
  user_id: string;
  date: string;
  generated_at_utc: string;
  user_local_time: string;
  friends_data: FriendNewsletterData[];
  metadata: {
    total_friends_featured: number;
    total_posts: number;
    total_events: number;
    caching_ttl_days: number;
  };
}

const newsletterCache = new Map<string, MorningNewsletterPayload>();

export function cacheNewsletterSnapshot(newsletter: MorningNewsletterPayload | null | undefined) {
  if (!newsletter?.newsletter_id) {
    return null;
  }

  newsletterCache.set(newsletter.newsletter_id, newsletter);
  return newsletter;
}

export function getCachedNewsletterSnapshot(newsletterId: string) {
  return newsletterCache.get(newsletterId) ?? null;
}

export function clearNewsletterSnapshotCache() {
  newsletterCache.clear();
}

async function readNewsletterResponse(response: Response): Promise<MorningNewsletterPayload> {
  const rawText = await response.text();
  let parsedBody: any = {};

  if (rawText) {
    try {
      parsedBody = JSON.parse(rawText);
    } catch {
      parsedBody = {};
    }
  }

  if (!response.ok) {
    throw new Error(parsedBody.error || `Failed to load newsletter (${response.status})`);
  }

  if (!parsedBody?.newsletter_id) {
    const today = new Date().toISOString().split('T')[0];
    const stub: MorningNewsletterPayload = {
      newsletter_id: '',
      user_id: parsedBody.user_id || '',
      date: parsedBody.date || today,
      generated_at_utc: parsedBody.generated_at_utc || new Date().toISOString(),
      user_local_time: parsedBody.user_local_time || '',
      friends_data: [],
      metadata: {
        total_friends_featured: 0,
        total_posts: 0,
        total_events: 0,
        caching_ttl_days: 2,
      },
    };
    return stub;
  }

  return cacheNewsletterSnapshot(parsedBody as MorningNewsletterPayload) as MorningNewsletterPayload;
}

function buildHeaders(authToken: string) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${authToken}`,
  };
}

function requireNewsletterInputs(userId: string, authToken: string) {
  if (!userId) {
    throw new Error('user_id is required to load a newsletter');
  }

  if (!authToken) {
    throw new Error('An auth token is required to load a newsletter');
  }
}

export async function fetchLatestNewsletterSnapshot({
  userId,
  authToken,
}: {
  userId: string;
  authToken: string;
}) {
  requireNewsletterInputs(userId, authToken);

  const response = await fetch(
    `${getApiBaseUrl()}/newsletter/latest?user_id=${encodeURIComponent(userId)}`,
    {
      headers: buildHeaders(authToken),
    },
  );

  return readNewsletterResponse(response);
}

export async function fetchNewsletterSnapshot({
  userId,
  authToken,
  newsletterId,
  forceRefresh = false,
}: {
  userId: string;
  authToken: string;
  newsletterId: string;
  forceRefresh?: boolean;
}) {
  requireNewsletterInputs(userId, authToken);

  if (!newsletterId) {
    throw new Error('newsletter_id is required to load a snapshot');
  }

  if (!forceRefresh) {
    const cachedNewsletter = getCachedNewsletterSnapshot(newsletterId);
    if (cachedNewsletter) {
      return cachedNewsletter;
    }
  }

  const response = await fetch(
    `${getApiBaseUrl()}/newsletter/fetch?user_id=${encodeURIComponent(userId)}&newsletter_id=${encodeURIComponent(newsletterId)}`,
    {
      headers: buildHeaders(authToken),
    },
  );

  return readNewsletterResponse(response);
}

export async function loadNewsletterSnapshot({
  userId,
  authToken,
}: {
  userId: string;
  authToken: string;
}): Promise<MorningNewsletterPayload> {
  const persistentId = await getPersistentNewsletterId();

  if (persistentId) {
    const memoryHit = getCachedNewsletterSnapshot(persistentId);
    if (memoryHit) {
      return memoryHit;
    }

    try {
      return await fetchNewsletterSnapshot({ userId, authToken, newsletterId: persistentId });
    } catch {
      // stale, mismatched-owner, or missing snapshot — clear and fall through to /latest
      await clearPersistentNewsletterId();
    }
  }

  const result = await fetchLatestNewsletterSnapshot({ userId, authToken });
  if (result.newsletter_id) {
    await setPersistentNewsletterId(result.newsletter_id);
  }
  return result;
}

export default fetchLatestNewsletterSnapshot;