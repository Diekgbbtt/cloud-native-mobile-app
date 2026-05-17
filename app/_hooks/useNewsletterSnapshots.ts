import AsyncStorage from '@/app/utils/safeAsyncStorage';
import { authenticatedFetch } from '@/utils/apiClient';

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

function requireNewsletterInputs(userId: string, authToken: string) {
  if (!userId) throw new Error('user_id is required to load a newsletter');
  if (!authToken) throw new Error('An auth token is required to load a newsletter');
}

function applyNewsletterStub(data: any, userId: string): MorningNewsletterPayload {
  if (data?.newsletter_id) {
    return cacheNewsletterSnapshot(data as MorningNewsletterPayload) as MorningNewsletterPayload;
  }
  const today = new Date().toISOString().split('T')[0];
  return {
    newsletter_id: '',
    user_id: data?.user_id || userId,
    date: data?.date || today,
    generated_at_utc: data?.generated_at_utc || new Date().toISOString(),
    user_local_time: data?.user_local_time || '',
    friends_data: [],
    metadata: { total_friends_featured: 0, total_posts: 0, total_events: 0, caching_ttl_days: 2 },
  };
}

export async function fetchLatestNewsletterSnapshot({
  userId,
  authToken,
}: {
  userId: string;
  authToken: string;
}) {
  requireNewsletterInputs(userId, authToken);
  const data = await authenticatedFetch(
    `/newsletter/latest?user_id=${encodeURIComponent(userId)}`,
    authToken,
  );
  return applyNewsletterStub(data, userId);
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

  const data = await authenticatedFetch(
    `/newsletter/fetch?user_id=${encodeURIComponent(userId)}&newsletter_id=${encodeURIComponent(newsletterId)}`,
    authToken,
  );
  return applyNewsletterStub(data, userId);
}

export async function loadNewsletterSnapshot({
  userId,
  authToken,
}: {
  userId: string;
  authToken: string;
}): Promise<MorningNewsletterPayload | null> {
  const persistentId = await getPersistentNewsletterId();

  if (!persistentId) {
    return null;
  }

  const memoryHit = getCachedNewsletterSnapshot(persistentId);
  if (memoryHit) {
    return memoryHit;
  }

  try {
    return await fetchNewsletterSnapshot({ userId, authToken, newsletterId: persistentId });
  } catch {
    // stale, mismatched-owner, or missing snapshot — clear and wait for next WS push
    await clearPersistentNewsletterId();
    return null;
  }
}

