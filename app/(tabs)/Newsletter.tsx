import React, { useState, useCallback, useEffect, useRef, memo } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  FlatList,
  Platform,
  ListRenderItemInfo,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/app/context/AuthContext';
import EventDetailModal, { EventData as ModalEventData } from '@/components/EventDetailModal';
import { authenticatedFetch } from '@/utils/apiClient';
import { BubbleColors, DesignSystem } from '@/constants/theme';
import {
  loadNewsletterSnapshot as loadPersistedNewsletter,
  fetchNewsletterSnapshot,
  type DailyPostData,
  type EventData,
  type FriendNewsletterData,
  type MorningNewsletterPayload,
} from '@/app/_hooks/useNewsletterSnapshots';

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
// DAILY POST COMPONENT
// ==========================================

interface PostDisplayProps {
  post: DailyPostData;
  friendName: string;
}

const DailyPostDisplay = ({ post, friendName }: PostDisplayProps) => (
  <View style={styles.postSection}>
    <Text style={styles.postSectionLabel}>Daily Post</Text>
    <View style={styles.postTextBox}>
      {post.image_url && (
        <Image
          source={{ uri: post.image_url }}
          style={styles.postImageCompact}
          accessible={true}
          accessibilityLabel={`${friendName}'s daily post image`}
        />
      )}
      <Text style={styles.postText}>{post.post_text}</Text>
    </View>
  </View>
);

// ==========================================
// EVENT CARD COMPONENT
// ==========================================

interface EventCardProps {
  event: EventData;
  onPress?: () => void;
}

const EventCard = ({ event, onPress }: EventCardProps) => {
  const startTime = new Date(event.start_time).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <Pressable onPress={onPress} style={styles.eventCard}>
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
          {(event.location_name != null || (event.location_lat != null && event.location_lon != null)) && (
            <View style={styles.eventDetail}>
              <Ionicons name="location" size={14} color={COLORS.blue} />
              <Text style={styles.eventDetailText}>
                {event.location_name != null
                  ? event.location_name
                  : `${event.location_lat!.toFixed(2)}, ${event.location_lon!.toFixed(2)}`}
              </Text>
            </View>
          )}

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
    </Pressable>
  );
};

// ==========================================
// FRIEND SECTION COMPONENT
// ==========================================

interface FriendSectionProps {
  friend: FriendNewsletterData;
  onEventPress: (eventId: string) => void;
  onAvatarPress: (friendId: string) => void;
}

const FriendSection = memo(({ friend, onEventPress, onAvatarPress }: FriendSectionProps) => {
  const hasContent = friend.daily_post || friend.events.length > 0;

  if (!hasContent) {
    return null;
  }

  return (
    <View style={styles.friendSection}>
      {/* Friend Header */}
      <View style={styles.friendHeader}>
        <Pressable onPress={() => onAvatarPress(friend.friend_id)}>
          <Image
            source={{
              uri: friend.friend_avatar_url || `https://i.pravatar.cc/150?u=${friend.friend_id}`,
            }}
            style={styles.friendAvatar}
            accessible={true}
            accessibilityLabel={`${friend.friend_name}'s avatar`}
          />
        </Pressable>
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
              <EventCard
                key={event.event_id || index}
                event={event}
                onPress={() => onEventPress(event.event_id)}
              />
            ))}
          </View>
        </View>
      )}

      <View style={styles.friendDivider} />
    </View>
  );
});
FriendSection.displayName = 'FriendSection';

// ==========================================
// EMPTY STATE COMPONENT
// ==========================================

const EmptyState = () => (
  <View style={styles.emptyStateContainer}>
    <Ionicons name="newspaper" size={64} color={COLORS.purple} />
    <Text style={styles.emptyStateTitle}>Nothing from your circle today</Text>
    <Text style={styles.emptyStateText}>
      No friend activity in the past 24 hours. Check back after 8:30 AM for a fresh newsletter.
    </Text>
  </View>
);

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function Newsletter() {
  const { user } = useAuth();
  const navigation = useNavigation<any>();
  const router = useRouter();
  const route = useRoute<RouteProp<Record<string, { newsletterId?: string; refreshNonce?: number }>, string>>();
  const [newsletter, setNewsletter] = useState<MorningNewsletterPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [fetched, setFetched] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<ModalEventData | null>(null);
  const activeNewsletterIdRef = useRef<string | null>(null);
  const activeModeRef = useRef<'latest' | 'snapshot'>('latest');

  const userId = (user as any)?.user_id || (user as any)?.userId || (user as any)?.sub || '';
  const authToken = (user as any)?.token || (user as any)?.idToken;

  const hasNewsletter = newsletter !== null;

  const applyNewsletter = useCallback((data: MorningNewsletterPayload, mode: 'latest' | 'snapshot') => {
    activeModeRef.current = mode;
    activeNewsletterIdRef.current = data.newsletter_id;
    setNewsletter(data);
    setError(null);
  }, []);

  const loadLatestNewsletter = useCallback(async () => {
    if (!userId || !authToken) {
      return;
    }

    setError(null);
    if (hasNewsletter) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const data = await loadPersistedNewsletter({ userId, authToken });
      if (data) {
        applyNewsletter(data, 'latest');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error occurred';
      setError(message);
      console.error('Newsletter fetch error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setFetched(true);
    }
  }, [applyNewsletter, authToken, hasNewsletter, userId]);

  const loadNewsletterSnapshot = useCallback(
    async (newsletterId: string, forceRefresh = false) => {
      if (!userId || !authToken) {
        return;
      }

      setError(null);
      if (hasNewsletter) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const data = await fetchNewsletterSnapshot({
          userId,
          authToken,
          newsletterId,
          forceRefresh,
        });
        applyNewsletter(data, 'snapshot');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error occurred';
        setError(message);
        console.error('Newsletter snapshot fetch error:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [applyNewsletter, authToken, hasNewsletter, userId],
  );

  useEffect(() => {
    const refreshNonce = route.params?.refreshNonce;
    if (!refreshNonce) {
      return;
    }

    const newsletterId = typeof route.params?.newsletterId === 'string'
      ? route.params.newsletterId.trim()
      : '';

    const shouldForceRefresh =
      activeModeRef.current === 'snapshot' && !!newsletterId && activeNewsletterIdRef.current === newsletterId;

    (async () => {
      try {
        if (newsletterId) {
          await loadNewsletterSnapshot(newsletterId, shouldForceRefresh);
        } else {
          await loadLatestNewsletter();
        }
      } finally {
        navigation.setParams({ newsletterId: undefined, refreshNonce: undefined });
      }
    })();
  }, [loadLatestNewsletter, loadNewsletterSnapshot, navigation, route.params?.newsletterId, route.params?.refreshNonce]);

  useFocusEffect(
    useCallback(() => {
      if (route.params?.refreshNonce) {
        return;
      }

      if (!newsletter || activeModeRef.current === 'latest') {
        void loadLatestNewsletter();
      }
    }, [loadLatestNewsletter, newsletter, route.params?.refreshNonce])
  );

  const onRefresh = useCallback(() => {
    if (activeModeRef.current === 'snapshot' && activeNewsletterIdRef.current) {
      void loadNewsletterSnapshot(activeNewsletterIdRef.current, true);
      return;
    }

    void loadLatestNewsletter();
  }, [loadLatestNewsletter, loadNewsletterSnapshot]);

  const handleEventPress = useCallback(async (eventId: string) => {
    if (!authToken) return;
    try {
      const event: ModalEventData = await authenticatedFetch(
        `/event/details?event_id=${encodeURIComponent(eventId)}`,
        authToken,
      );
      setSelectedEvent(event);
    } catch {}
  }, [authToken]);

  const handleAvatarPress = useCallback((friendId: string) => {
    router.push(`/user/${friendId}` as any);
  }, [router]);

  const visibleFriends = newsletter?.friends_data.filter((friend) => friend.daily_post || friend.events.length > 0) ?? [];

  const isEmptySnapshot = newsletter !== null && newsletter.newsletter_id === '';

  const renderFriend = useCallback(({ item }: ListRenderItemInfo<FriendNewsletterData>) => (
    <FriendSection
      friend={item}
      onEventPress={handleEventPress}
      onAvatarPress={handleAvatarPress}
    />
  ), [handleEventPress, handleAvatarPress]);

  const keyExtractor = useCallback((item: FriendNewsletterData) => item.friend_id, []);

  const listHeader = newsletter && !isEmptySnapshot ? (
    <>
      <NewsletterHeader date={newsletter.date} localTime={newsletter.user_local_time} />

      <View style={styles.metadataBar}>
        <View style={styles.metadataItem}>
          <Ionicons name="people" size={16} color={COLORS.blue} />
          <Text style={styles.metadataText}>{newsletter.metadata.total_friends_featured} friends</Text>
        </View>
        <View style={styles.metadataDivider} />
        <View style={styles.metadataItem}>
          <Ionicons name="document" size={16} color={COLORS.blue} />
          <Text style={styles.metadataText}>{newsletter.metadata.total_posts} posts</Text>
        </View>
        <View style={styles.metadataDivider} />
        <View style={styles.metadataItem}>
          <Ionicons name="calendar" size={16} color={COLORS.blue} />
          <Text style={styles.metadataText}>{newsletter.metadata.total_events} events</Text>
        </View>
      </View>
    </>
  ) : null;

  const listFooter = newsletter ? (
    <View style={styles.footer}>
      <Text style={styles.footerText}>That&apos;s all for today. See you tomorrow morning!</Text>
    </View>
  ) : null;

  if (loading && !newsletter) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color={COLORS.purple} style={styles.loader} />
      </View>
    );
  }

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

  return (
    <>
      <FlatList
        style={styles.container}
        data={visibleFriends}
        keyExtractor={keyExtractor}
        renderItem={renderFriend}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={fetched ? <EmptyState /> : null}
        ListFooterComponent={listFooter}
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={styles.scrollContent}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
      />
      <EventDetailModal
        event={selectedEvent}
        currentUserId={userId}
        token={authToken ?? undefined}
        isParticipating={false}
        onClose={() => setSelectedEvent(null)}
        onChatPress={async () => {
          if (!selectedEvent?.event_id || !authToken) return;
          try {
            const data = await authenticatedFetch(`/chat/group/${selectedEvent.event_id}`, authToken);
            if (data?.chat_id) {
              setSelectedEvent(null);
              router.push(`/chat/${data.chat_id}` as any);
            }
          } catch {}
        }}
        onParticipantPress={(uid) => {
          setSelectedEvent(null);
          router.push(`/user/${uid}` as any);
        }}
      />
    </>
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
  postImageCompact: {
    width: '100%',
    height: 160,
    borderRadius: RADIUS.medium,
    marginBottom: SPACING.sm,
    backgroundColor: COLORS.surface,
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
