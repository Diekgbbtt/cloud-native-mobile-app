import { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  Image,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/app/context/AuthContext';
import { getApiBaseUrl } from '@/constants/apiUrl';
import { BubbleColors, DesignSystem } from '@/constants/theme';

const API_BASE_URL = getApiBaseUrl();

// ==========================================
// DEVELOPMENT: BYPASS TIME-GATE FOR TESTING
// ==========================================
// Set to true to bypass the 8:30 AM requirement and test the newsletter feature
const BYPASS_TIME_GATE = false;

// ==========================================
// TYPE DEFINITIONS
// ==========================================

interface DailyPostData {
  content_id: string;
  post_text: string;
  image_url?: string;
  created_at: string;
  likes_count: number;
}

interface EventData {
  event_id: string;
  title: string;
  description?: string;
  location_lat: number;
  location_lon: number;
  location_name?: string;
  event_type: string;
  start_time: string;
  end_time?: string;
  cover_image_url?: string;
  attendees_count: number;
}

interface FriendNewsletterData {
  friend_id: string;
  friend_name: string;
  friend_avatar_url?: string;
  daily_post?: DailyPostData;
  events: EventData[];
}

interface MorningNewsletterPayload {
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

// ==========================================
// COLORS & DESIGN SYSTEM
// ==========================================

const COLORS = {
  background: BubbleColors.background,
  surface: BubbleColors.surface,
  surfaceLight: BubbleColors.surfaceLight,
  purple: BubbleColors.primary,
  blue: BubbleColors.accent,
  text: BubbleColors.text,
  textSecondary: BubbleColors.textSecondary,
  textGrey: BubbleColors.textGrey,
  border: BubbleColors.border,
  shadow: BubbleColors.shadow,
};

const RADIUS = DesignSystem.borderRadius;
const SPACING = DesignSystem.spacing;

// ==========================================
// HEADER COMPONENT
// ==========================================

const NewsletterHeader = ({ date, localTime }: { date: string; localTime: string }) => {
  const formattedDate = new Date(date).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).toUpperCase();

  return (
    <View style={styles.headerContainer}>
      <View style={styles.issueRow}>
        <Text style={styles.issueText}>
          MORNING EDITION // {formattedDate} • {localTime}
        </Text>
      </View>
      <Text style={styles.mainTitle}>YOUR /</Text>
      <Text style={styles.titleHighlight}>NEWSLETTER</Text>
      <View style={styles.headerDivider} />
    </View>
  );
};

// ==========================================
// UNAVAILABLE STATE (Before 8:30 AM)
// ==========================================

const NewsletterUnavailable = ({ userLocalTime }: { userLocalTime: string }) => (
  <View style={styles.unavailableContainer}>
    <View style={styles.unavailableCard}>
      <Ionicons
        name="time"
        size={48}
        color={COLORS.purple}
        style={styles.unavailableIcon}
      />
      <Text style={styles.unavailableTitle}>Newsletter Not Ready Yet</Text>
      <Text style={styles.unavailableSubtitle}>
        Your morning newsletter will be available at 8:30 AM
      </Text>
      <Text style={styles.unavailableTime}>
        Current time: {userLocalTime}
      </Text>
      <View style={styles.unavailableFeatures}>
        <Text style={styles.featureText}>✓ Friends' daily posts</Text>
        <Text style={styles.featureText}>✓ Recent events nearby</Text>
        <Text style={styles.featureText}>✓ Curated in your timezone</Text>
      </View>
    </View>
  </View>
);

// ==========================================
// DAILY POST COMPONENT
// ==========================================

interface PostDisplayProps {
  post: DailyPostData;
  friendName: string;
}

const DailyPostDisplay: React.FC<PostDisplayProps> = ({ post, friendName }) => {
  const [showImage, setShowImage] = useState(!!post.image_url);

  return (
    <View style={styles.postSection}>
      <Text style={styles.postSectionLabel}>Daily Post</Text>

      {post.image_url && (
        <Pressable
          onPress={() => setShowImage(!showImage)}
          style={styles.postImageWrapper}
          accessibilityRole="button"
          accessibilityHint={`Toggle between image and caption for ${friendName}'s post`}
        >
          {showImage ? (
            <Image
              source={{ uri: post.image_url }}
              style={styles.postImage}
              accessible={true}
              accessibilityLabel={`${friendName}'s daily post image`}
            />
          ) : (
            <View style={styles.postTextBox}>
              <Text style={styles.postText}>{post.post_text}</Text>
              <View style={styles.postMetadata}>
                <Ionicons name="heart" size={16} color={COLORS.purple} />
                <Text style={styles.likesCount}>{post.likes_count} likes</Text>
              </View>
            </View>
          )}

          {/* Toggle indicator overlay */}
          <View style={styles.toggleIndicator}>
            <Ionicons
              name={showImage ? 'text' : 'image'}
              size={16}
              color={COLORS.text}
            />
          </View>
        </Pressable>
      )}

      {!post.image_url && (
        <View style={styles.postTextBox}>
          <Text style={styles.postText}>{post.post_text}</Text>
          <View style={styles.postMetadata}>
            <Ionicons name="heart" size={16} color={COLORS.purple} />
            <Text style={styles.likesCount}>{post.likes_count} likes</Text>
          </View>
        </View>
      )}

      <Text style={styles.postTimestamp}>
        {new Date(post.created_at).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })}
      </Text>
    </View>
  );
};

// ==========================================
// EVENT CARD COMPONENT
// ==========================================

interface EventCardProps {
  event: EventData;
}

const EventCard: React.FC<EventCardProps> = ({ event }) => {
  const startTime = new Date(event.start_time).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <View style={styles.eventCard}>
      {event.cover_image_url && (
        <Image
          source={{ uri: event.cover_image_url }}
          style={styles.eventImage}
          accessible={true}
          accessibilityLabel={`${event.title} event image`}
        />
      )}

      <View style={styles.eventContent}>
        <View style={styles.eventHeader}>
          <Text style={styles.eventTitle}>{event.title}</Text>
          {event.event_type === 'SPONTANEOUS' && (
            <View style={styles.eventTypeBadge}>
              <Ionicons name="flash" size={12} color={COLORS.background} />
              <Text style={styles.eventTypeText}>LIVE</Text>
            </View>
          )}
        </View>

        {event.description && (
          <Text style={styles.eventDescription} numberOfLines={2}>
            {event.description}
          </Text>
        )}

        <View style={styles.eventDetails}>
          <View style={styles.eventDetail}>
            <Ionicons name="location" size={14} color={COLORS.blue} />
            <Text style={styles.eventDetailText}>
              {event.location_name || `${event.location_lat.toFixed(2)}, ${event.location_lon.toFixed(2)}`}
            </Text>
          </View>

          <View style={styles.eventDetail}>
            <Ionicons name="time" size={14} color={COLORS.blue} />
            <Text style={styles.eventDetailText}>{startTime}</Text>
          </View>

          {event.attendees_count > 0 && (
            <View style={styles.eventDetail}>
              <Ionicons name="people" size={14} color={COLORS.blue} />
              <Text style={styles.eventDetailText}>
                {event.attendees_count} {event.attendees_count === 1 ? 'attendee' : 'attendees'}
              </Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
};

// ==========================================
// FRIEND SECTION COMPONENT
// ==========================================

interface FriendSectionProps {
  friend: FriendNewsletterData;
}

const FriendSection: React.FC<FriendSectionProps> = ({ friend }) => {
  const hasContent = friend.daily_post || friend.events.length > 0;

  if (!hasContent) {
    return null;
  }

  return (
    <View style={styles.friendSection}>
      {/* Friend Header */}
      <View style={styles.friendHeader}>
        <Image
          source={{
            uri: friend.friend_avatar_url || `https://i.pravatar.cc/150?u=${friend.friend_id}`,
          }}
          style={styles.friendAvatar}
          accessible={true}
          accessibilityLabel={`${friend.friend_name}'s avatar`}
        />
        <View style={styles.friendInfo}>
          <Text style={styles.friendName}>{friend.friend_name}</Text>
          <Text style={styles.friendHandle}>@{friend.friend_id}</Text>
        </View>
      </View>

      {/* Daily Post */}
      {friend.daily_post && <DailyPostDisplay post={friend.daily_post} friendName={friend.friend_name} />}

      {/* Events */}
      {friend.events.length > 0 && (
        <View style={styles.eventSection}>
          <Text style={styles.eventSectionLabel}>
            Events ({friend.events.length})
          </Text>
          <View style={styles.eventsList}>
            {friend.events.map((event, index) => (
              <EventCard key={event.event_id || index} event={event} />
            ))}
          </View>
        </View>
      )}

      <View style={styles.friendDivider} />
    </View>
  );
};

// ==========================================
// EMPTY STATE COMPONENT
// ==========================================

const EmptyState = () => (
  <View style={styles.emptyStateContainer}>
    <Ionicons name="newspaper" size={64} color={COLORS.purple} />
    <Text style={styles.emptyStateTitle}>No Stories Today</Text>
    <Text style={styles.emptyStateText}>
      Your friends haven't posted or created events in the last 24 hours.
    </Text>
    <Text style={styles.emptyStateText}>Check back later!</Text>
  </View>
);

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function Newsletter() {
  const { user } = useAuth();
  const [newsletter, setNewsletter] = useState<MorningNewsletterPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  const userId = (user as any)?.userId || (user as any)?.sub || '999';
  const authToken = (user as any)?.token || (user as any)?.idToken;

  // Fetch newsletter data
  const fetchNewsletter = useCallback(async () => {
    if (!userId) return;

    try {
      setError(null);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
      }

      const response = await fetch(`${API_BASE_URL}/newsletter/daily?user_id=${userId}`, {
        headers,
      });

      if (!response.ok) {
        const data = await response.json();
        if (data.error?.includes('8:30')) {
          // Newsletter not yet available
          if (!BYPASS_TIME_GATE) {
            setUnavailable(true);
            setNewsletter(null);
            return;
          }
          // BYPASS_TIME_GATE is true, so ignore the time error and try to fetch anyway
        } else {
          throw new Error(data.error || 'Failed to fetch newsletter');
        }
      }

      const data: MorningNewsletterPayload = await response.json();
      setNewsletter(data);
      setUnavailable(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error occurred';
      setError(message);
      console.error('Newsletter fetch error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userId, authToken]);

  // Load newsletter on focus
  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchNewsletter();
    }, [fetchNewsletter])
  );

  // Handle refresh
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchNewsletter();
  }, [fetchNewsletter]);

  // Loading state
  if (loading && !newsletter) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color={COLORS.purple} style={styles.loader} />
      </View>
    );
  }

  // Unavailable state (before 8:30 AM)
  if (unavailable) {
    return (
      <ScrollView
        style={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <NewsletterUnavailable userLocalTime="Loading..." />
      </ScrollView>
    );
  }

  // Error state
  if (error && !newsletter) {
    return (
      <View style={styles.container}>
        <View style={styles.errorContainer}>
          <Ionicons name="alert-circle" size={48} color={COLORS.purple} />
          <Text style={styles.errorTitle}>Something went wrong</Text>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable style={styles.retryButton} onPress={onRefresh}>
            <Text style={styles.retryButtonText}>Try Again</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // Success state
  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {newsletter && (
        <>
          <NewsletterHeader
            date={newsletter.date}
            localTime={newsletter.user_local_time}
          />

          {/* Metadata Bar */}
          <View style={styles.metadataBar}>
            <View style={styles.metadataItem}>
              <Ionicons name="people" size={16} color={COLORS.blue} />
              <Text style={styles.metadataText}>
                {newsletter.metadata.total_friends_featured} friends
              </Text>
            </View>
            <View style={styles.metadataDivider} />
            <View style={styles.metadataItem}>
              <Ionicons name="document" size={16} color={COLORS.blue} />
              <Text style={styles.metadataText}>
                {newsletter.metadata.total_posts} posts
              </Text>
            </View>
            <View style={styles.metadataDivider} />
            <View style={styles.metadataItem}>
              <Ionicons name="calendar" size={16} color={COLORS.blue} />
              <Text style={styles.metadataText}>
                {newsletter.metadata.total_events} events
              </Text>
            </View>
          </View>

          {/* Friends Content */}
          {newsletter.friends_data.length > 0 ? (
            newsletter.friends_data.map((friend) => (
              <FriendSection key={friend.friend_id} friend={friend} />
            ))
          ) : (
            <EmptyState />
          )}

          {/* Footer */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              That's all for today. See you tomorrow morning!
            </Text>
          </View>
        </>
      )}
    </ScrollView>
  );
}

// ==========================================
// STYLES
// ==========================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    paddingBottom: SPACING.xl,
  },
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Header
  headerContainer: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.lg,
    borderBottomWidth: 2,
    borderBottomColor: COLORS.border,
  },
  issueRow: {
    marginBottom: SPACING.sm,
  },
  issueText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textGrey,
    letterSpacing: 1,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  mainTitle: {
    fontSize: 32,
    fontWeight: '900',
    color: COLORS.text,
    letterSpacing: -0.5,
    lineHeight: 36,
  },
  titleHighlight: {
    fontSize: 32,
    fontWeight: '900',
    color: COLORS.purple,
    letterSpacing: -0.5,
    marginBottom: SPACING.md,
  },
  headerDivider: {
    height: 2,
    backgroundColor: COLORS.purple,
    marginTop: SPACING.md,
  },

  // Metadata Bar
  metadataBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: SPACING.md,
    marginVertical: SPACING.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.large,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  metadataItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  metadataDivider: {
    width: 1,
    height: 20,
    backgroundColor: COLORS.border,
  },
  metadataText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },

  // Unavailable State
  unavailableContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    minHeight: 400,
  },
  unavailableCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.large,
    borderWidth: 2,
    borderColor: COLORS.border,
    padding: SPACING.lg,
    alignItems: 'center',
    width: '100%',
  },
  unavailableIcon: {
    marginBottom: SPACING.md,
  },
  unavailableTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.text,
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  unavailableSubtitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  unavailableTime: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.purple,
    marginBottom: SPACING.lg,
    letterSpacing: 0.5,
  },
  unavailableFeatures: {
    gap: SPACING.sm,
    alignItems: 'flex-start',
    width: '100%',
  },
  featureText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },

  // Friend Section
  friendSection: {
    marginHorizontal: SPACING.md,
    marginVertical: SPACING.md,
    paddingVertical: SPACING.lg,
  },
  friendHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  friendAvatar: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.full,
    marginRight: SPACING.md,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.purple,
  },
  friendInfo: {
    flex: 1,
  },
  friendName: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.text,
  },
  friendHandle: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  friendDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginTop: SPACING.lg,
  },

  // Post Section
  postSection: {
    marginTop: SPACING.md,
  },
  postSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textGrey,
    letterSpacing: 1,
    marginBottom: SPACING.sm,
  },
  postImageWrapper: {
    borderRadius: RADIUS.large,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: COLORS.border,
    marginBottom: SPACING.md,
    backgroundColor: COLORS.surface,
  },
  postImage: {
    width: '100%',
    height: 280,
    backgroundColor: COLORS.surface,
  },
  toggleIndicator: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    padding: SPACING.sm,
    borderRadius: RADIUS.medium,
  },
  postTextBox: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.lg,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.large,
    borderWidth: 2,
    borderColor: COLORS.border,
    marginBottom: SPACING.md,
  },
  postText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.text,
    lineHeight: 22,
    marginBottom: SPACING.sm,
  },
  postMetadata: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
  likesCount: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.purple,
  },
  postTimestamp: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textGrey,
    marginLeft: SPACING.xs,
  },

  // Event Section
  eventSection: {
    marginTop: SPACING.lg,
  },
  eventSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textGrey,
    letterSpacing: 1,
    marginBottom: SPACING.md,
  },
  eventsList: {
    gap: SPACING.md,
  },
  eventCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.large,
    borderWidth: 2,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  eventImage: {
    width: '100%',
    height: 180,
    backgroundColor: COLORS.surfaceLight,
  },
  eventContent: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
  },
  eventHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  eventTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.text,
  },
  eventTypeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    backgroundColor: COLORS.purple,
    borderRadius: RADIUS.small,
  },
  eventTypeText: {
    fontSize: 10,
    fontWeight: '900',
    color: COLORS.background,
    letterSpacing: 0.5,
  },
  eventDescription: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.textSecondary,
    lineHeight: 18,
    marginBottom: SPACING.sm,
  },
  eventDetails: {
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  eventDetail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  eventDetailText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },

  // Empty State
  emptyStateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 80,
    paddingHorizontal: SPACING.md,
  },
  emptyStateTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.text,
    marginTop: SPACING.md,
    marginBottom: SPACING.sm,
  },
  emptyStateText: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: SPACING.sm,
  },

  // Error State
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    minHeight: 400,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.text,
    marginTop: SPACING.md,
    marginBottom: SPACING.sm,
  },
  errorText: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: SPACING.lg,
  },
  retryButton: {
    paddingVertical: 12,
    paddingHorizontal: 28,
    backgroundColor: COLORS.purple,
    borderRadius: RADIUS.medium,
    borderWidth: 2,
    borderColor: COLORS.purple,
  },
  retryButtonText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.background,
    letterSpacing: 0.5,
  },

  // Footer
  footer: {
    alignItems: 'center',
    marginVertical: SPACING.xl,
    paddingHorizontal: SPACING.md,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    fontStyle: 'italic',
  },
});
