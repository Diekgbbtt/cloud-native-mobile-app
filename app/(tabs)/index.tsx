import { useState, useCallback, useRef, useEffect } from 'react';
import {
    View,
    Text,
    ScrollView,
    Image,
    StyleSheet,
    TouchableOpacity,
    Platform,
    RefreshControl,
    ActivityIndicator,
    Modal,
    useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { authenticatedFetch } from '@/utils/apiClient';
import { getApiBaseUrl } from '@/constants/apiUrl';
import PostLockOverlay from '@/components/PostLockOverlay';
import FeedView from '@/components/FeedView';
import EventDetailModal, { EventData } from '@/components/EventDetailModal';
import { addDeletedEvent } from '@/utils/deletedEventsStore';
import { addParticipatingEvent, removeParticipatingEvent, getParticipatingEvents } from '@/utils/participatingEventsStore';
import { formatPlace } from '@/app/utils/formatPlace';
import { useNotifications } from '@/app/context/NotificationContext';

// ==========================================
// BUBBLE ELECTRIC BRAND PALETTE
// ==========================================
const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    red: '#E53935',
    green: '#22C55E',
    offWhite: '#F4F4F4',
    black: '#000000',
};

// ==========================================
// TYPES
// ==========================================

interface DeliveredPost {
    post_id: string;
    sender_id: string;
    sender_name?: string;
    sender_picture_url?: string;
    post: string;
    media_url?: string;
    media_type?: string;
    created_at: string;
    delivered_at?: string;
    expires_at?: number;
}

interface FriendEvent {
    event_id: string;
    title: string;
    description?: string;
    place?: { name: string; formatted_address?: string; city?: string | null; country?: string | null; source?: string };
    location_lat?: number;
    location_lon?: number;
    start_time: string;
    event_type: string;
    created_by: string;
    created_by_username?: string;
    created_by_profile_picture_url?: string;
    created_at: string;
    participant_limit?: number;
    visibility?: string;
    creator_is_close_friend?: boolean;
    chat_id?: string;
}

// ==========================================
// FEED REFRESH CONSTANTS & HELPERS
// ==========================================

// Minimum ms between full-feed loads triggered by useFocusEffect.
// Pull-to-refresh and EVENT_PING/DAILY_POST reactions bypass this guard.
const FEED_STALE_MS = 15_000;

function sortEvents(a: FriendEvent, b: FriendEvent): number {
    if (a.event_type !== b.event_type)
        return a.event_type === 'SPONTANEOUS' ? -1 : 1;
    return new Date(a.start_time).getTime() - new Date(b.start_time).getTime();
}

interface AppliedEventData {
    friendEvents: FriendEvent[];
    globalBubbleEvents: FriendEvent[];
    participatingIds: Set<string>;
}

// Splits a raw list of friend events into the two feed buckets (Inner vs Feed)
// and merges in any events the user is already participating in from the
// in-memory store (so attending events stay visible even if the backend
// omits them from the friends-events response).
// Inner  = events whose creator the viewer has marked as a close friend,
//          excluding GLOBAL_BUBBLE events (those always go to Feed).
// Feed   = everything else (non-close creators or GLOBAL_BUBBLE visibility).
function applyEventData(friendItems: FriendEvent[], userId: string): AppliedEventData {
    const innerCircleEvents = friendItems.filter(
        ev => ev.creator_is_close_friend === true && ev.visibility !== 'GLOBAL_BUBBLE'
    );
    const feedEvents = friendItems.filter(
        ev => ev.creator_is_close_friend !== true || ev.visibility === 'GLOBAL_BUBBLE'
    );

    const storedParticipating = getParticipatingEvents(userId);
    const nowMs = Date.now();
    const participating24h = storedParticipating.filter(ev => {
        if (ev.event_type === 'SPONTANEOUS') return true;
        return (new Date(ev.start_time).getTime() - nowMs) <= 24 * 60 * 60 * 1000;
    });

    const mergedIds = new Set([...innerCircleEvents, ...feedEvents].map(e => e.event_id));
    const extra = participating24h
        .filter(e => !mergedIds.has(e.event_id))
        .map(e => e as unknown as FriendEvent);

    const extraInner = extra.filter(e => e.creator_is_close_friend === true && e.visibility !== 'GLOBAL_BUBBLE');
    const extraFeed  = extra.filter(e => e.creator_is_close_friend !== true || e.visibility === 'GLOBAL_BUBBLE');

    return {
        friendEvents:       [...innerCircleEvents, ...extraInner].sort(sortEvents),
        globalBubbleEvents: [...feedEvents,        ...extraFeed ].sort(sortEvents),
        participatingIds:   new Set(storedParticipating.map(e => e.event_id)),
    };
}

// ==========================================
// HEADER
// ==========================================

const FeedHeader = ({ toggleTest }: { toggleTest: () => void }) => {
    return (
        <TouchableOpacity activeOpacity={1} onLongPress={toggleTest} style={styles.headerContainer}>
            {/* Intentionally empty for spacing */}
        </TouchableOpacity>
    );
};

// ==========================================
// MAIN NEWSLETTER SCREEN
// ==========================================
export default function FeedPage() {
    const router = useRouter();
    const { user } = useAuth();
    const { showToast } = useToast();
    const { width: screenWidth } = useWindowDimensions();
    const tabFontSize = screenWidth < 380 ? 30 : screenWidth < 410 ? 34 : 38;
    const [refreshing, setRefreshing] = useState(false);
    const [hasPostedToday, setHasPostedToday] = useState(false);
    const [pingRemaining, setPingRemaining] = useState<number | null>(null);
    const [pingLimit, setPingLimit] = useState(5);
    const [activeView, setActiveView] = useState<'inner-circle' | 'feed'>('inner-circle');
    const [innerSubView, setInnerSubView] = useState<'all' | 'posts' | 'events'>('all');
    const [eventTypeFilter, setEventTypeFilter] = useState<'all' | 'spontaneous' | 'long_plan'>('all');

    const userId = user?.user_id;

    // Tracks when the last full loadAll() completed so useFocusEffect can
    // skip redundant refetches when the user swipes between tabs rapidly.
    const lastFetchedRef = useRef<number>(0);
    // True only while this tab is the active screen. Prevents the EVENT_PING
    // reaction from triggering a background refresh on non-focused tabs.
    const isFocusedRef = useRef(false);

    const [innerCirclePosts, setInnerCirclePosts] = useState<DeliveredPost[]>([]);
    const [friendsPosts, setFriendsPosts] = useState<DeliveredPost[]>([]);
    const [postsLoading, setPostsLoading] = useState(false);
    const [friendEvents, setFriendEvents] = useState<FriendEvent[]>([]);
    const [globalBubbleEvents, setGlobalBubbleEvents] = useState<FriendEvent[]>([]);
    const [participatingIds, setParticipatingIds] = useState<Set<string>>(new Set());
    const [eventsLoading, setEventsLoading] = useState(false);
    const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
    const [selectedEvent, setSelectedEvent] = useState<EventData | null>(null);

    async function loadAll() {
        if (!userId) {
            setPostsLoading(false);
            setEventsLoading(false);
            return;
        }
        try {
            const token = user?.token ?? '';
            const [innerCircleResult, eventsResult, friendsPostResult, ownResult, pingResult] = await Promise.allSettled([
                authenticatedFetch(`/feed/inner-circle?user_id=${userId}`, token),
                authenticatedFetch(`/event/friends-events?user_id=${userId}`, token),
                authenticatedFetch(`/dailypost/friends-post?user_id=${userId}`, token),
                authenticatedFetch(`/dailypost/posts?user_id=${userId}`, token),
                authenticatedFetch(`/event/daily-count?user_id=${userId}`, token),
            ]);

            const innerCircleData = innerCircleResult.status === 'fulfilled' ? innerCircleResult.value : { items: [] };
            const friendsPostData = friendsPostResult.status === 'fulfilled' ? friendsPostResult.value : { items: [] };

            setInnerCirclePosts(innerCircleData.items ?? []);
            setFriendsPosts(friendsPostData.items ?? []);

            // 8:30 AM UTC window — determine if user has posted today
            if (ownResult.status === 'fulfilled') {
                const ownData = ownResult.value;
                const now = new Date();
                const windowStart = new Date(now);
                windowStart.setUTCHours(8, 30, 0, 0);
                if (now < windowStart) windowStart.setUTCDate(windowStart.getUTCDate() - 1);
                const posted = (ownData.items ?? []).some(
                    (p: any) => new Date(p.created_at) >= windowStart
                );
                setHasPostedToday(posted);
            }

            if (pingResult.status === 'fulfilled') {
                const pingData = pingResult.value;
                setPingRemaining(pingData.remaining ?? null);
                setPingLimit(pingData.limit ?? 5);
            }

            const friendItems: FriendEvent[] = eventsResult.status === 'fulfilled' ? (eventsResult.value.items ?? []) : [];
            const applied = applyEventData(friendItems, userId);
            setFriendEvents(applied.friendEvents);
            setGlobalBubbleEvents(applied.globalBubbleEvents);
            setParticipatingIds(applied.participatingIds);
        } catch {
            // keep state as-is
        } finally {
            setPostsLoading(false);
            setEventsLoading(false);
            lastFetchedRef.current = Date.now();
        }
    }

    // Fetches only the events portion of the feed and re-applies the Inner/Feed
    // bucket split. Used for surgical refreshes triggered by EVENT_PING so we
    // don't re-fetch posts unnecessarily.
    async function refreshEventsOnly() {
        if (!userId || !user?.token) return;
        try {
            const eventsResult = await authenticatedFetch(
                `/event/friends-events?user_id=${userId}`,
                user.token
            );
            const freshItems: FriendEvent[] = eventsResult.items ?? [];
            const applied = applyEventData(freshItems, userId);
            setFriendEvents(applied.friendEvents);
            setGlobalBubbleEvents(applied.globalBubbleEvents);
            setParticipatingIds(applied.participatingIds);
        } catch {
            // keep state as-is on network error
        }
    }

    async function refreshPostsOnly() {
        if (!userId || !user?.token) return;
        try {
            const token = user.token;
            const [innerCircleResult, friendsPostResult] = await Promise.allSettled([
                authenticatedFetch(`/feed/inner-circle?user_id=${userId}`, token),
                authenticatedFetch(`/dailypost/friends-post?user_id=${userId}`, token),
            ]);
            if (innerCircleResult.status === 'fulfilled') setInnerCirclePosts(innerCircleResult.value.items ?? []);
            if (friendsPostResult.status === 'fulfilled') setFriendsPosts(friendsPostResult.value.items ?? []);
        } catch {
            // keep state as-is on network error
        }
    }

    useFocusEffect(
        useCallback(() => {
            isFocusedRef.current = true;
            if (Date.now() - lastFetchedRef.current >= FEED_STALE_MS) {
                setPostsLoading(true);
                setEventsLoading(true);
                loadAll();
            } else if (userId) {
                setParticipatingIds(new Set(getParticipatingEvents(userId).map(e => e.event_id)));
            }

            // Poll for new friend posts every 30s while this tab is focused.
            // Falls back gracefully until the WebSocket backend is deployed.
            const pollInterval = setInterval(() => {
                if (isFocusedRef.current && userId) refreshPostsOnly();
            }, 30_000);

            return () => {
                isFocusedRef.current = false;
                clearInterval(pollInterval);
            };
        }, [userId])
    );

    // React to incoming EVENT_PING WebSocket messages by refreshing only the
    // events section — only when this tab is currently active so background
    // tabs don't fire silent network requests.
    const { latestWsMessage } = useNotifications();
    useEffect(() => {
        if (!latestWsMessage || !userId) return;
        if (!isFocusedRef.current) return;
        if (latestWsMessage.type === 'EVENT_PING') refreshEventsOnly();
        if (latestWsMessage.type === 'DAILY_POST') refreshPostsOnly();
    }, [latestWsMessage, userId]);

    const onRefresh = async () => {
        setRefreshing(true);
        await loadAll();
        setRefreshing(false);
    };

    // FEED uses friendsPosts which now contains all friends (close + non-close).
    // INNER CIRCLE uses innerCirclePosts which is close-friends-only ranked by affinity.
    const displayedPosts = activeView === 'inner-circle' ? innerCirclePosts : friendsPosts;

    const eventsForCurrentView = (() => {
        const base = activeView === 'feed' ? globalBubbleEvents : friendEvents;
        return eventTypeFilter === 'all'
            ? base
            : base.filter(ev =>
                eventTypeFilter === 'spontaneous'
                    ? ev.event_type === 'SPONTANEOUS'
                    : ev.event_type === 'LONG_PLAN'
            );
    })();

    async function handleRsvp(eventId: string, response: 'ATTEND' | 'DECLINE') {
        if (!userId || !user?.token) return;
        setSelectedEvent(null);
        // On DECLINE: remove from feed immediately.
        // On ATTEND: keep in feed — participatingIds update below flips the card to ATTENDING badge.
        if (response === 'DECLINE') {
            setFriendEvents(prev => prev.filter(e => e.event_id !== eventId));
            setGlobalBubbleEvents(prev => prev.filter(e => e.event_id !== eventId));
        }
        
        let targetEvent = friendEvents.find((event) => event.event_id === eventId);
        if (!targetEvent) {
            targetEvent = globalBubbleEvents.find((event) => event.event_id === eventId);
        }
        
        if (targetEvent) {
            if (response === 'ATTEND') {
                addParticipatingEvent(userId, {
                    ...targetEvent,
                    location: targetEvent.place ? formatPlace(targetEvent.place) : '',
                    viewer_rsvp: 'ATTEND',
                });
            } else {
                removeParticipatingEvent(userId, eventId);
            }
        }
        setParticipatingIds(new Set(getParticipatingEvents(userId).map(e => e.event_id)));
        try {
            await authenticatedFetch('/event/rsvp', user.token, {
                method: 'POST',
                body: JSON.stringify({ user_id: userId, event_id: eventId, response }),
            });
            if (response === 'ATTEND') {
                // Give the background task a moment to provision/join the chat, then look it up
                setTimeout(async () => {
                    try {
                        const chatRes = await fetch(`${getApiBaseUrl()}/chat/group/${eventId}`, {
                            headers: { Authorization: `Bearer ${user.token}` },
                        });
                        if (chatRes.ok) {
                            const { chat_id } = await chatRes.json();
                            showToast("You're in! Group chat is ready", 'success', 5000, () =>
                                router.push(`/chat/${chat_id}` as any)
                            );
                        }
                    } catch {}
                }, 1500);
            }
        } catch {}
    }

    async function handleLeave(eventId: string) {
        if (!userId || !user?.token) return;
        setSelectedEvent(null);
        setFriendEvents(prev => prev.filter(e => e.event_id !== eventId));
        setGlobalBubbleEvents(prev => prev.filter(e => e.event_id !== eventId));
        removeParticipatingEvent(userId, eventId);
        setParticipatingIds(new Set(getParticipatingEvents(userId).map(e => e.event_id)));
        try {
            await authenticatedFetch('/event/rsvp', user.token, {
                method: 'POST',
                body: JSON.stringify({ user_id: userId, event_id: eventId, response: 'DECLINE' }),
            });
        } catch {}
    }

    async function confirmDelete() {
        if (!deleteConfirmId || !userId || !user?.token) return;
        const eventId = deleteConfirmId;
        let deletedEvent = friendEvents.find((e) => e.event_id === eventId);
        if (!deletedEvent) {
            deletedEvent = globalBubbleEvents.find((e) => e.event_id === eventId);
        }
        setDeleteConfirmId(null);
        const previousFriendEvents = friendEvents;
        const previousGlobalEvents = globalBubbleEvents;
        setFriendEvents(prev => prev.filter(e => e.event_id !== eventId));
        setGlobalBubbleEvents(prev => prev.filter(e => e.event_id !== eventId));
        try {
            await authenticatedFetch('/event/delete', user.token, {
                method: 'DELETE',
                body: JSON.stringify({ user_id: userId, event_id: eventId }),
            });
            if (deletedEvent && deletedEvent.created_by === userId) {
                addDeletedEvent(userId, {
                    ...deletedEvent,
                    location: deletedEvent.place ? formatPlace(deletedEvent.place) : '',
                });
            }
            await loadAll();
        } catch {
            // Restore local state if backend delete fails
            setFriendEvents(previousFriendEvents);
            setGlobalBubbleEvents(previousGlobalEvents);
        }
    }

    return (
        <View style={styles.container}>
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
                refreshControl={
                    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.purple} />
                }
            >
                <FeedHeader toggleTest={() => setHasPostedToday(!hasPostedToday)} />

                {/* LOUD TYPOGRAPHIC HEADER - Inner Circle / Feed */}
                <View style={styles.loudHeader}>
                    <TouchableOpacity onPress={() => setActiveView('inner-circle')}>
                        <Text style={[styles.massiveTab, activeView === 'inner-circle' && styles.massiveTabActive, { fontSize: tabFontSize }]}>
                            INNER
                        </Text>
                    </TouchableOpacity>

                    <Text style={[styles.slash, { fontSize: tabFontSize }]}>/</Text>

                    <TouchableOpacity onPress={() => setActiveView('feed')}>
                        <Text style={[styles.massiveTab, activeView === 'feed' && styles.massiveTabActive, { fontSize: tabFontSize }]}>
                            FEED
                        </Text>
                    </TouchableOpacity>
                </View>

                {/* SUB-TABS: ALL / POSTS / EVENTS */}
                <View style={styles.subTabRow}>
                    {(['all', 'posts', 'events'] as const).map((tab) => {
                        const label = tab === 'all' ? 'ALL' : tab === 'posts' ? 'POSTS' : 'EVENTS';
                        const active = innerSubView === tab;
                        return (
                            <TouchableOpacity
                                key={tab}
                                onPress={() => {
                                    setInnerSubView(tab);
                                    if (tab === 'events') setEventTypeFilter('all');
                                }}
                                style={[styles.subTab, active && styles.subTabActive]}
                            >
                                <Text style={[styles.subTabText, active && styles.subTabTextActive]} numberOfLines={1}>
                                    {label}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                    {innerSubView !== 'posts' && (
                        <TouchableOpacity
                            onPress={() => setEventTypeFilter(prev =>
                                prev === 'all' ? 'spontaneous' : prev === 'spontaneous' ? 'long_plan' : 'all'
                            )}
                            style={styles.eventCycleBtn}
                        >
                            <Text style={styles.eventCycleText} numberOfLines={1}>
                                {eventTypeFilter === 'spontaneous' ? 'SPONTANEOUS' : eventTypeFilter === 'long_plan' ? 'LONG-TERM' : 'ALL'}
                            </Text>
                        </TouchableOpacity>
                    )}
                </View>

                {/* LIVE EVENTS / PINGS */}
                {innerSubView !== 'posts' && (eventsLoading ? (
                    <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 20 }} />
                ) : (() => {
                    const displayedEvents = eventsForCurrentView;
                    return displayedEvents.length > 0 ? (
                    displayedEvents.map((ev) => (
                        <TouchableOpacity 
                            key={ev.event_id} 
                            style={styles.blockWrapper}
                            onPress={() => setSelectedEvent(ev as unknown as EventData)}
                            activeOpacity={0.7}
                        >
                            <View style={[
                                styles.darkCard,
                                ev.event_type === 'SPONTANEOUS'
                                    ? { backgroundColor: COLORS.purple, borderColor: COLORS.purple }
                                    : { backgroundColor: COLORS.cardDark }
                            ]}>
                                <View style={[
                                    styles.urgentHeader,
                                    { borderBottomColor: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.borderColor }
                                ]}>
                                    <View style={[styles.blinkingDot, { backgroundColor: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.purple }]} />
                                    <Text style={[
                                        styles.urgentHeaderText,
                                        { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText, flex: 1 }
                                    ]}>
                                        {ev.event_type === 'SPONTANEOUS' ? 'LIVE PING // SPONTANEOUS' : 'PING // LONG PLAN'}
                                    </Text>
                                    {ev.created_by === userId ? (
                                        <View style={styles.cardByRow}>
                                            {user?.profile_picture_url ? (
                                                <Image
                                                    source={{ uri: user.profile_picture_url }}
                                                    style={styles.cardByAvatar}
                                                />
                                            ) : (
                                                <View style={[styles.cardByAvatar, styles.cardByAvatarPlaceholder,
                                                    ev.event_type === 'SPONTANEOUS' && styles.cardByAvatarPlaceholderLight
                                                ]}>
                                                    <Ionicons name="person" size={10} color={ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.purple} />
                                                </View>
                                            )}
                                            <Text style={[
                                                styles.urgentHeaderText,
                                                { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText, opacity: 0.7 }
                                            ]}>
                                                BY // YOU
                                            </Text>
                                        </View>
                                    ) : ev.created_by_username ? (
                                        <View style={styles.cardByRow}>
                                            {ev.created_by_profile_picture_url ? (
                                                <Image
                                                    source={{ uri: ev.created_by_profile_picture_url }}
                                                    style={styles.cardByAvatar}
                                                />
                                            ) : (
                                                <View style={[styles.cardByAvatar, styles.cardByAvatarPlaceholder,
                                                    ev.event_type === 'SPONTANEOUS' && styles.cardByAvatarPlaceholderLight
                                                ]}>
                                                    <Ionicons name="person" size={10} color={ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.purple} />
                                                </View>
                                            )}
                                            <Text style={[
                                                styles.urgentHeaderText,
                                                { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText, opacity: 0.7 }
                                            ]}>
                                                {'BY // @' + ev.created_by_username.toUpperCase()}
                                            </Text>
                                        </View>
                                    ) : null}
                                </View>
                                <View style={styles.spontaneousContent}>
                                    <Text style={[
                                        styles.headlineText,
                                        {
                                            color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.white,
                                            fontSize: 22,
                                        }
                                    ]}>
                                        {ev.title.toUpperCase()}
                                    </Text>
                                    {ev.description ? (
                                        <Text style={[
                                            styles.eventDesc,
                                            { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText }
                                        ]}>
                                            {ev.description}
                                        </Text>
                                    ) : null}
                                    <View style={styles.eventMeta}>
                                        <Ionicons
                                            name="location-outline"
                                            size={13}
                                            color={ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText}
                                        />
                                        <Text style={[
                                            styles.eventMetaText,
                                            { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText }
                                        ]}>
                                            {(ev.place ? formatPlace(ev.place) : '').toUpperCase()}
                                        </Text>
                                        <Text style={[
                                            styles.eventMetaText,
                                            { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText, marginLeft: 12 }
                                        ]}>
                                            {new Date(ev.start_time).toLocaleTimeString('en-US', {
                                                hour: '2-digit', minute: '2-digit', timeZone: 'UTC'
                                            })} UTC
                                            {ev.event_type === 'LONG_PLAN'
                                                ? ` · ${new Date(ev.start_time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase()}`
                                                : (() => {
                                                    const d = new Date();
                                                    d.setUTCDate(d.getUTCDate() + 1);
                                                    return new Date(ev.start_time).toISOString().slice(0, 10) === d.toISOString().slice(0, 10) ? ' · TOMORROW' : '';
                                                })()
                                            }
                                        </Text>
                                    </View>
                                    {ev.created_by === userId ? null : participatingIds.has(ev.event_id) ? (
                                        <View style={styles.attendingBadge}>
                                            <Ionicons name="checkmark-circle" size={14} color={ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.purple} />
                                            <Text style={[styles.attendingBadgeText, { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.purple }]}>
                                                ATTENDING
                                            </Text>
                                        </View>
                                    ) : (
                                        <View style={styles.actionRow}>
                                            <TouchableOpacity
                                                style={[
                                                    styles.rsvpButton,
                                                    ev.event_type === 'SPONTANEOUS' && styles.rsvpButtonOnSpontaneous,
                                                ]}
                                                onPress={() => handleRsvp(ev.event_id, 'ATTEND')}
                                            >
                                                <Text style={styles.rsvpButtonText}>ATTEND</Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                style={[
                                                    styles.rsvpButtonOutline,
                                                    ev.event_type === 'SPONTANEOUS' && styles.rsvpButtonOutlineOnSpontaneous,
                                                ]}
                                                onPress={() => handleRsvp(ev.event_id, 'DECLINE')}
                                            >
                                                <Text style={[
                                                    styles.rsvpButtonTextOutline,
                                                    ev.event_type === 'SPONTANEOUS' && { color: COLORS.white },
                                                ]}>DECLINE</Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}
                                </View>
                            </View>
                        </TouchableOpacity>
                    ))
                ) : innerSubView === 'events' ? (
                    <View style={styles.blockWrapper}>
                        <View style={[styles.darkCard, { padding: 28, alignItems: 'center' }]}>
                            <Ionicons name="calendar-outline" size={36} color={COLORS.purple} style={{ marginBottom: 12 }} />
                            <Text style={styles.inlineLockTitle}>NO EVENTS</Text>
                            <Text style={styles.inlineLockSubtitle}>
                                YOUR CIRCLE HAS NOT POSTED ANY EVENTS YET.
                            </Text>
                        </View>
                    </View>
                ) : null;
                })())}

                {/* DAILY POSTS */}
                {innerSubView !== 'events' && (!hasPostedToday ? (
                    <View style={styles.blockWrapper}>
                        <View
                            style={[styles.darkCard, { backgroundColor: COLORS.offWhite, opacity: 0.15 }]}
                            pointerEvents="none"
                        >
                            <View style={styles.postContent}>
                                <Text style={styles.newsletterCategory}>RECAP // MORNING DISPATCH</Text>
                                <Text style={[styles.headlineText, { color: COLORS.black, fontSize: 28 }]}>
                                    {"YOUR CIRCLE'S DAILY POSTS ARRIVE AT 8:30 AM."}
                                </Text>
                                <Text style={styles.articleBody}>
                                    {"Post your daily update to unlock this morning's dispatches from your inner circle"}
                                </Text>
                            </View>
                        </View>
                        <View style={styles.inlineLockOverlay}>
                            <View style={styles.inlineLockBox}>
                                <Ionicons name="eye-off" size={36} color={COLORS.purple} style={{ marginBottom: 10 }} />
                                <Text style={styles.inlineLockTitle}>VISION / OBSCURED</Text>
                                <Text style={styles.inlineLockSubtitle}>
                                    CONTRIBUTE TO THE NETWORK TO UNLOCK THE DAILY RECAP.
                                </Text>
                                <TouchableOpacity
                                    style={styles.inlineUnlockButton}
                                    onPress={() => router.push('/create-post')}
                                >
                                    <Text style={styles.inlineUnlockText}>UPLOAD UPDATE</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                ) : activeView === 'feed' ? (
                    <FeedView posts={displayedPosts} loading={postsLoading} hasPostedToday={hasPostedToday} />
                ) : postsLoading ? (
                    <View style={styles.blockWrapper}>
                        <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 40 }} />
                    </View>
                ) : (
                    <PostLockOverlay isLocked={!hasPostedToday}>
                        {displayedPosts.length === 0 ? (
                            <View style={styles.blockWrapper}>
                                <View style={[styles.darkCard, { padding: 24 }]}>
                                    <Text style={styles.newsletterCategory}>DISPATCH // MORNING</Text>
                                    <Text style={[styles.headlineText, { fontSize: 20 }]}>NO DISPATCHES YET TODAY.</Text>
                                    <Text style={styles.articleBody}>Your inner circle has not posted yet.</Text>
                                </View>
                            </View>
                        ) : (
                        displayedPosts.map((item) => (
                            <View key={item.post_id} style={styles.blockWrapper}>
                                <View style={[styles.darkCard, { backgroundColor: COLORS.offWhite }]}>
                                    {item.media_url && (
                                        <Image source={{ uri: item.media_url }} style={styles.postImage} />
                                    )}
                                    <View style={styles.postContent}>
                                        <Text style={styles.newsletterCategory}>
                                            DISPATCH // FROM {item.sender_id === 'you' ? 'YOU' : (item.sender_name ?? item.sender_id).toUpperCase()}
                                        </Text>
                                        <Text style={[styles.headlineText, { color: COLORS.black, fontSize: 20 }]}>
                                            {item.post.toUpperCase()}
                                        </Text>
                                        <View style={[styles.editorialActions, { borderTopColor: '#DDDDDD' }]}>
                                            <Text style={[styles.authorName, { color: COLORS.black }]}>
                                                DELIVERED //{' '}
                                                {new Date(item.delivered_at ?? item.created_at).toLocaleDateString('en-US', {
                                                    month: 'short', day: 'numeric', timeZone: 'UTC',
                                                }).toUpperCase()}
                                            </Text>
                                        </View>
                                    </View>
                                </View>
                            </View>
                        ))
                    )}
                    </PostLockOverlay>
                ))}


                {/* No-events note at bottom of ALL tab when circle has no events */}
                {innerSubView === 'all' && !eventsLoading && eventsForCurrentView.length === 0 && (
                    <View style={styles.blockWrapper}>
                        <View style={[styles.darkCard, { padding: 20, alignItems: 'center' }]}>
                            <Ionicons name="calendar-outline" size={28} color={COLORS.purple} style={{ marginBottom: 8 }} />
                            <Text style={styles.inlineLockTitle}>NO EVENTS</Text>
                            <Text style={styles.inlineLockSubtitle}>
                                YOUR CIRCLE HAS NOT POSTED ANY EVENTS YET.
                            </Text>
                        </View>
                    </View>
                )}


            </ScrollView>

            {/* EVENT DETAILS MODAL */}
            <EventDetailModal
                event={selectedEvent}
                currentUserId={userId}
                currentUsername={user?.username}
                token={user?.token}
                isParticipating={selectedEvent ? participatingIds.has(selectedEvent.event_id) : false}
                onClose={() => setSelectedEvent(null)}
                onDelete={(eventId) => {
                    setSelectedEvent(null);
                    setDeleteConfirmId(eventId);
                }}
                onLeave={handleLeave}
                onChatPress={async () => {
                    if (!selectedEvent?.event_id || !user?.token) return;
                    try {
                        // Use chat_id directly from the event data if already present
                        let chatId: string | undefined = selectedEvent.chat_id;
                        if (!chatId) {
                            const res = await fetch(`${getApiBaseUrl()}/chat/group/${selectedEvent.event_id}`, {
                                headers: { Authorization: `Bearer ${user.token}` },
                            });
                            if (res.ok) {
                                chatId = (await res.json()).chat_id;
                            }
                        }
                        if (chatId) {
                            setSelectedEvent(null);
                            router.push(`/chat/${chatId}` as any);
                        } else {
                            showToast('Group chat not available yet', 'error');
                        }
                    } catch {
                        showToast('Could not open group chat', 'error');
                    }
                }}
                onAttend={(eventId) => handleRsvp(eventId, 'ATTEND')}
                onDecline={(eventId) => handleRsvp(eventId, 'DECLINE')}
                onParticipantPress={(uid) => router.push(`/user/${uid}`)}
                onEventUpdated={(updated) => {
                    setSelectedEvent(updated);
                    setFriendEvents(prev => prev.map(e => e.event_id === updated.event_id ? { ...e, ...updated } : e));
                }}
            />

            {/* DELETE CONFIRMATION MODAL */}
            <Modal
                visible={deleteConfirmId !== null}
                transparent
                animationType="fade"
                onRequestClose={() => setDeleteConfirmId(null)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.modalBox}>
                        <Text style={styles.modalTitle}>DELETE /</Text>
                        <Text style={styles.modalTitleSub}>EVENT</Text>
                        <Text style={styles.modalBody}>
                            ARE YOU SURE YOU WANT TO DELETE THIS EVENT? THIS CANNOT BE UNDONE.
                        </Text>
                        <View style={styles.modalActions}>
                            <TouchableOpacity
                                style={styles.modalNo}
                                onPress={() => setDeleteConfirmId(null)}
                            >
                                <Text style={styles.modalNoText}>NO</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.modalYes}
                                onPress={confirmDelete}
                            >
                                <Text style={styles.modalYesText}>YES</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* FLOATING CONTROL DECK */}
            <View style={styles.floatingDeck}>
                <TouchableOpacity
                    style={styles.deckButtonOutline}
                    onPress={() => router.push('/create-post')}
                    disabled={hasPostedToday}
                >
                    <Ionicons
                        name={hasPostedToday ? 'checkmark-circle' : 'document-text'}
                        size={18}
                        color={hasPostedToday ? COLORS.lightText : COLORS.white}
                    />
                    <Text style={[styles.deckButtonText, hasPostedToday && { color: COLORS.lightText }]}>
                        {hasPostedToday ? 'POSTED TODAY' : 'POST'}
                    </Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={[styles.deckButtonSolid, pingRemaining === 0 && { backgroundColor: COLORS.greyText }]}
                    onPress={() => router.push('/create-event')}
                    disabled={pingRemaining === 0}
                >
                    <Ionicons name="flash" size={18} color={COLORS.background} />
                    <Text style={styles.deckButtonTextSolid}>
                        {pingRemaining === null || pingRemaining === pingLimit
                            ? 'PING'
                            : `PING (${pingRemaining})`}
                    </Text>
                </TouchableOpacity>
            </View>
        </View>
    );
}

// ==========================================
// STYLES
// ==========================================
const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.background },
    scrollContent: { paddingTop: 0, paddingBottom: 140 },

    headerContainer: { paddingHorizontal: 20, marginBottom: 4, alignItems: 'flex-start' },
    issueRow: {
        borderWidth: 2, borderColor: COLORS.purple,
        paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, marginBottom: 15,
    },
    issueText: { color: COLORS.purple, fontSize: 10, fontWeight: '900', letterSpacing: 2 },
    mainTitle: { fontSize: 56, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: { fontSize: 56, fontWeight: '900', color: COLORS.lightText, letterSpacing: -2, marginTop: -15 },
    headerDivider: { height: 4, backgroundColor: COLORS.white, marginTop: 20, width: '100%', borderRadius: 2 },

    // Loud Header - Inner Circle / Feed toggle
    loudHeader: {
        flexDirection: 'row',
        alignItems: 'baseline',
        paddingHorizontal: 16,
        paddingTop: 2,
        marginBottom: 10,
    },
    massiveTab: {
        fontSize: 38,
        fontWeight: '900',
        color: COLORS.greyText,
        letterSpacing: -1,
    },
    massiveTabActive: {
        color: COLORS.white,
    },
    slash: {
        fontSize: 38,
        fontWeight: '900',
        color: COLORS.purple,
        marginHorizontal: 10,
        letterSpacing: -1.5,
    },

    blockWrapper: { paddingHorizontal: 16, marginBottom: 30, position: 'relative' },
    darkCard: {
        borderRadius: 24, backgroundColor: COLORS.cardDark,
        overflow: 'hidden', borderWidth: 2, borderColor: COLORS.borderColor,
    },

    // Events
    urgentHeader: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 2, padding: 16 },
    blinkingDot: { width: 10, height: 10, borderRadius: 5, marginRight: 10 },
    urgentHeaderText: { fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
    spontaneousContent: { padding: 24 },
    eventDesc: { fontSize: 13, fontWeight: '600', lineHeight: 20, marginBottom: 12, marginTop: -10 },
    eventMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 20 },
    eventMetaText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
    actionRow: { flexDirection: 'row', gap: 8, marginBottom: 0 },
    attendingBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 4,
    },
    attendingBadgeText: {
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    rsvpButton: {
        flex: 1, paddingVertical: 14, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
        backgroundColor: COLORS.purple,
    },
    rsvpButtonOnSpontaneous: {
        backgroundColor: 'rgba(255, 255, 255, 0.25)',
        borderWidth: 2,
        borderColor: 'rgba(255, 255, 255, 0.5)',
    },
    rsvpButtonText: { fontSize: 12, fontWeight: '900', letterSpacing: 1.5, color: COLORS.white },
    rsvpButtonOutline: {
        flex: 1, paddingVertical: 14, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
        borderWidth: 2, backgroundColor: COLORS.cardDark, borderColor: COLORS.borderColor,
    },
    rsvpButtonOutlineOnSpontaneous: {
        backgroundColor: 'rgba(0, 0, 0, 0.2)',
        borderColor: 'rgba(255, 255, 255, 0.3)',
    },
    rsvpButtonTextOutline: { fontSize: 12, fontWeight: '900', letterSpacing: 1.5, color: COLORS.lightText },

    // Inline lock
    inlineLockOverlay: {
        ...StyleSheet.absoluteFillObject,
        justifyContent: 'center', alignItems: 'center', paddingHorizontal: 30, zIndex: 10,
    },
    inlineLockBox: {
        backgroundColor: COLORS.cardDark, borderWidth: 2, borderColor: COLORS.borderColor,
        borderRadius: 20, padding: 24, width: '100%', alignItems: 'center',
    },
    inlineLockTitle: { fontSize: 24, fontWeight: '900', color: COLORS.white, letterSpacing: -0.5 },
    inlineLockSubtitle: {
        color: COLORS.lightText, fontSize: 11, fontWeight: '900', letterSpacing: 1,
        textAlign: 'center', lineHeight: 18, marginTop: 10, marginBottom: 20,
    },
    inlineUnlockButton: {
        backgroundColor: COLORS.purple, paddingVertical: 14, paddingHorizontal: 20,
        borderRadius: 20, width: '100%', alignItems: 'center',
    },
    inlineUnlockText: { color: COLORS.background, fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },

    // Posts
    postImage: { width: '100%', height: 350, resizeMode: 'cover', borderBottomWidth: 2, borderColor: COLORS.borderColor },
    postContent: { padding: 24 },
    authorName: { color: COLORS.white, fontSize: 12, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' },
    headlineText: {
        color: COLORS.white, fontSize: 24, fontWeight: '900', lineHeight: 32,
        letterSpacing: -0.5, marginBottom: 20, textTransform: 'uppercase',
    },
    newsletterCategory: { color: COLORS.greyText, fontSize: 11, fontWeight: '900', letterSpacing: 2, marginBottom: 12 },
    articleBody: { color: '#333333', fontSize: 15, fontWeight: '600', lineHeight: 24, marginBottom: 20 },
    editorialActions: {
        flexDirection: 'row', borderTopWidth: 2, borderTopColor: COLORS.borderColor, paddingTop: 16, gap: 16,
    },

    endOfFeed: { alignItems: 'center', paddingVertical: 40, opacity: 0.5 },
    endOfFeedText: { color: COLORS.white, fontSize: 12, fontWeight: '900', letterSpacing: 4 },

    floatingDeck: {
        position: 'absolute', bottom: Platform.OS === 'ios' ? 30 : 20, left: 20, right: 20,
        backgroundColor: 'rgba(17, 17, 17, 0.95)', borderRadius: 30, flexDirection: 'row',
        padding: 6, borderWidth: 2, borderColor: COLORS.borderColor,
    },
    deckButtonOutline: {
        flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
        paddingVertical: 16, borderRadius: 24, gap: 8,
    },
    deckButtonText: { color: COLORS.white, fontSize: 13, fontWeight: '900', letterSpacing: 1.5 },
    deckButtonSolid: {
        flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
        paddingVertical: 16, backgroundColor: COLORS.purple, borderRadius: 24, gap: 8,
    },
    deckButtonTextSolid: { color: COLORS.background, fontSize: 13, fontWeight: '900', letterSpacing: 1.5 },

    modalOverlay: {
        flex: 1, backgroundColor: 'rgba(0,0,0,0.85)',
        justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24,
    },
    modalBox: {
        backgroundColor: COLORS.cardDark, borderWidth: 2, borderColor: COLORS.borderColor,
        borderRadius: 28, padding: 28, width: '100%',
    },
    modalTitle: { fontSize: 36, fontWeight: '900', color: COLORS.white, letterSpacing: -1 },
    modalTitleSub: { fontSize: 36, fontWeight: '900', color: COLORS.greyText, letterSpacing: -1, marginTop: -8, marginBottom: 20 },
    modalBody: {
        color: COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 1.5,
        lineHeight: 20, marginBottom: 28,
    },
    modalActions: { flexDirection: 'row', gap: 12 },
    modalNo: {
        flex: 1, paddingVertical: 16, borderRadius: 20,
        borderWidth: 2, borderColor: COLORS.borderColor, alignItems: 'center',
    },
    modalNoText: { color: COLORS.white, fontSize: 14, fontWeight: '900', letterSpacing: 1.5 },
    modalYes: {
        flex: 1, paddingVertical: 16, borderRadius: 20,
        backgroundColor: COLORS.red, alignItems: 'center',
    },
    modalYesText: { color: COLORS.white, fontSize: 14, fontWeight: '900', letterSpacing: 1.5 },

    cardByRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    cardByAvatar: {
        width: 18,
        height: 18,
        borderRadius: 9,
    },
    cardByAvatarPlaceholder: {
        backgroundColor: COLORS.borderColor,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cardByAvatarPlaceholderLight: {
        backgroundColor: 'rgba(0,0,0,0.25)',
    },

    subTabRow: {
        flexDirection: 'row',
        paddingHorizontal: 16,
        gap: 8,
        marginBottom: 14,
        alignItems: 'center',
    },
    subTab: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        backgroundColor: '#1C1C1C',
        flexShrink: 0,
    },
    subTabActive: {
        borderColor: COLORS.purple,
        backgroundColor: 'rgba(139,44,255,0.15)',
    },
    subTabText: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.5,
        color: COLORS.lightText,
    },
    subTabTextActive: {
        color: COLORS.purple,
    },

    eventCycleBtn: {
        marginLeft: 'auto',
        flexShrink: 1,
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        backgroundColor: '#1C1C1C',
    },
    eventCycleText: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.5,
        color: COLORS.lightText,
        textAlign: 'center',
    },

});
