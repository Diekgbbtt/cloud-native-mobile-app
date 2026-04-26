import { useState, useCallback } from 'react';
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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { getApiBaseUrl } from '@/constants/apiUrl';
import PostLockOverlay from '@/components/PostLockOverlay';
import FeedView from '@/components/FeedView';
import { addDeletedEvent } from '@/utils/deletedEventsStore';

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
    offWhite: '#F4F4F4',
    black: '#000000',
};

const API_BASE_URL = getApiBaseUrl();

// ==========================================
// TYPES
// ==========================================

interface DeliveredPost {
    post_id: string;
    sender_id: string;
    post: string;
    media_url?: string;
    media_type?: string;
    created_at: string;
    delivered_at: string;
}

interface FriendEvent {
    event_id: string;
    title: string;
    description?: string;
    location: string;
    start_time: string;
    event_type: string;
    created_by: string;
    created_by_username?: string;
    created_at: string;
    participant_limit?: number;
    radius?: number;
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
    const [refreshing, setRefreshing] = useState(false);
    const [hasPostedToday, setHasPostedToday] = useState(false);
    const [pingRemaining, setPingRemaining] = useState<number | null>(null);
    const [activeView, setActiveView] = useState<'inner-circle' | 'feed'>('inner-circle');

    const userId = user?.user_id;

    const [posts, setPosts] = useState<DeliveredPost[]>([]);
    const [innerCircleFriendIds, setInnerCircleFriendIds] = useState<Set<string>>(new Set());
    const [postsLoading, setPostsLoading] = useState(false);
    const [friendEvents, setFriendEvents] = useState<FriendEvent[]>([]);
    const [eventsLoading, setEventsLoading] = useState(false);
    const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
    const [selectedEvent, setSelectedEvent] = useState<FriendEvent | null>(null);

    async function loadAll() {
        if (!userId) {
            setPostsLoading(false);
            setEventsLoading(false);
            return;
        }
        try {
            const [innerCircleRes, feedRes, ownRes, pingRes, eventsRes, myEventsRes] = await Promise.all([
                fetch(`${API_BASE_URL}/dailypost/inner-circle?user_id=${userId}`, {
                    headers: { Authorization: `Bearer ${user?.token}` },
                }),
                fetch(`${API_BASE_URL}/dailypost/feed?user_id=${userId}`, {
                    headers: { Authorization: `Bearer ${user?.token}` },
                }),
                fetch(`${API_BASE_URL}/dailypost/posts?user_id=${userId}`, {
                    headers: { Authorization: `Bearer ${user?.token}` },
                }),
                fetch(`${API_BASE_URL}/event/daily-count?user_id=${userId}`, {
                    headers: { Authorization: `Bearer ${user?.token}` },
                }),
                fetch(`${API_BASE_URL}/event/friends-events?user_id=${userId}`, {
                    headers: { Authorization: `Bearer ${user?.token}` },
                }),
                fetch(`${API_BASE_URL}/event/my-events?user_id=${userId}`, {
                    headers: { Authorization: `Bearer ${user?.token}` },
                }),
            ]);

            const innerCircleData = innerCircleRes.ok ? await innerCircleRes.json() : { items: [] };
            const feedData = feedRes.ok ? await feedRes.json() : { items: [] };
            const ownData = ownRes.ok ? await ownRes.json() : { items: [] };

            if (pingRes.ok) {
                const pingData = await pingRes.json();
                setPingRemaining(pingData.remaining ?? null);
            }

            const friendItems: FriendEvent[] = eventsRes.ok ? ((await eventsRes.json()).items ?? []) : [];
            const myItems: FriendEvent[] = myEventsRes.ok ? ((await myEventsRes.json()).items ?? []) : [];
            const merged = [...myItems, ...friendItems].sort((a, b) =>
                b.created_at.localeCompare(a.created_at)
            );
            setFriendEvents(merged);

            // 8:30 AM UTC window logic
            const now = new Date();
            const windowStart = new Date(now);
            windowStart.setUTCHours(8, 30, 0, 0);
            if (now < windowStart) windowStart.setUTCDate(windowStart.getUTCDate() - 1);

            const posted = (ownData.items ?? []).some(
                (p: any) => new Date(p.created_at) >= windowStart
            );
            setHasPostedToday(posted);

            const ownToday: DeliveredPost[] = (ownData.items ?? [])
                .filter((p: any) => new Date(p.created_at) >= windowStart)
                .map((p: any) => ({ ...p, sender_id: 'you', delivered_at: p.created_at }));

            // Use full feed for display (inner-circle data is separated by endpoint)
            const allPosts = [...ownToday, ...(feedData.items ?? [])];
            setPosts(allPosts);

            // Track inner circle friend IDs for UI purposes (from backend response)
            const innerCircleIds = (innerCircleData.items ?? [])
                .map((p: DeliveredPost) => p.sender_id)
                .filter((id: string) => id !== 'you');
            setInnerCircleFriendIds(new Set(innerCircleIds));
        } catch {
            // keep state as-is
        } finally {
            setPostsLoading(false);
            setEventsLoading(false);
        }
    }

    useFocusEffect(
        useCallback(() => {
            setPostsLoading(true);
            setEventsLoading(true);
            loadAll();
        }, [userId])
    );

    const onRefresh = async () => {
        setRefreshing(true);
        await loadAll();
        setRefreshing(false);
    };

    // Filter posts based on active view
    const displayedPosts = activeView === 'inner-circle'
        ? posts.filter(p => p.sender_id === 'you' || innerCircleFriendIds.has(p.sender_id))
        : posts;

    async function handleRsvp(eventId: string, response: 'ATTEND' | 'MAYBE' | 'DECLINE') {
        if (!userId || !user?.token) return;
        setFriendEvents(prev => prev.filter(e => e.event_id !== eventId));
        try {
            await fetch(`${API_BASE_URL}/event/rsvp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
                body: JSON.stringify({ user_id: userId, event_id: eventId, response }),
            });
        } catch {}
    }

    async function confirmDelete() {
        if (!deleteConfirmId || !userId || !user?.token) return;
        const eventId = deleteConfirmId;
        const deletedEvent = friendEvents.find((e) => e.event_id === eventId);
        setDeleteConfirmId(null);
        const previousEvents = friendEvents;
        setFriendEvents(prev => prev.filter(e => e.event_id !== eventId));
        try {
            const res = await fetch(`${API_BASE_URL}/event/delete`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
                body: JSON.stringify({ user_id: userId, event_id: eventId }),
            });
            if (!res.ok) {
                throw new Error(`Delete failed: HTTP ${res.status}`);
            }
            if (deletedEvent && deletedEvent.created_by === userId) {
                addDeletedEvent(userId, { ...deletedEvent });
            }
            await loadAll();
        } catch {
            // Restore local state if backend delete fails
            setFriendEvents(previousEvents);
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
                {/* Developer Trick: Long press the header to test locking/unlocking the newsletter! */}
                <FeedHeader toggleTest={() => setHasPostedToday(!hasPostedToday)} />

                {/* LOUD TYPOGRAPHIC HEADER - Inner Circle / Feed */}
                <View style={styles.loudHeader}>
                    <TouchableOpacity onPress={() => setActiveView('inner-circle')}>
                        <Text style={[styles.massiveTab, activeView === 'inner-circle' && styles.massiveTabActive]}>
                            INNER
                        </Text>
                    </TouchableOpacity>

                    <Text style={styles.slash}>/</Text>

                    <TouchableOpacity onPress={() => setActiveView('feed')}>
                        <Text style={[styles.massiveTab, activeView === 'feed' && styles.massiveTabActive]}>
                            FEED
                        </Text>
                    </TouchableOpacity>
                </View>

                {/* LIVE EVENTS / PINGS - INNER CIRCLE ONLY */}
                {activeView === 'inner-circle' && (eventsLoading ? (
                    <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 20 }} />
                ) : friendEvents.length > 0 ? (
                    friendEvents.map((ev) => (
                        <TouchableOpacity 
                            key={ev.event_id} 
                            style={styles.blockWrapper}
                            onPress={() => setSelectedEvent(ev)}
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
                                    {ev.created_by !== userId && ev.created_by_username ? (
                                        <Text style={[
                                            styles.urgentHeaderText,
                                            { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText, opacity: 0.7 }
                                        ]}>
                                            {'BY // @' + ev.created_by_username.toUpperCase()}
                                        </Text>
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
                                            {ev.location.toUpperCase()}
                                        </Text>
                                        <Text style={[
                                            styles.eventMetaText,
                                            { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText, marginLeft: 12 }
                                        ]}>
                                            {new Date(ev.start_time).toLocaleTimeString('en-US', {
                                                hour: '2-digit', minute: '2-digit', timeZone: 'UTC'
                                            })} UTC
                                            {ev.event_type === 'LONG_PLAN' && ` · ${new Date(ev.start_time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase()}`}
                                        </Text>
                                    </View>
                                    {ev.created_by === userId ? (
                                        <TouchableOpacity
                                            style={[styles.rsvpButtonOutline, {
                                                borderColor: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.red,
                                                flex: undefined, paddingHorizontal: 20,
                                            }]}
                                            onPress={() => setDeleteConfirmId(ev.event_id)}
                                        >
                                            <Text style={[styles.rsvpButtonTextOutline, {
                                                color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.red,
                                            }]}>
                                                DELETE EVENT
                                            </Text>
                                        </TouchableOpacity>
                                    ) : (
                                        <View style={styles.actionRow}>
                                            <TouchableOpacity
                                                style={[styles.rsvpButton, { backgroundColor: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.purple }]}
                                                onPress={() => handleRsvp(ev.event_id, 'ATTEND')}
                                            >
                                                <Text style={[styles.rsvpButtonText, { color: ev.event_type === 'SPONTANEOUS' ? COLORS.purple : COLORS.background }]}>
                                                    ATTEND
                                                </Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                style={[styles.rsvpButtonOutline, { borderColor: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.borderColor }]}
                                                onPress={() => handleRsvp(ev.event_id, 'MAYBE')}
                                            >
                                                <Text style={[styles.rsvpButtonTextOutline, { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText }]}>
                                                    MAYBE
                                                </Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                style={[styles.rsvpButtonOutline, { borderColor: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.borderColor }]}
                                                onPress={() => handleRsvp(ev.event_id, 'DECLINE')}
                                            >
                                                <Text style={[styles.rsvpButtonTextOutline, { color: ev.event_type === 'SPONTANEOUS' ? COLORS.background : COLORS.lightText }]}>
                                                    DECLINE
                                                </Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}
                                </View>
                            </View>
                        </TouchableOpacity>
                    ))
                ) : null)}

                {/* DAILY POSTS */}
                {!hasPostedToday ? (
                    <View style={styles.blockWrapper}>
                        <View
                            style={[styles.darkCard, { backgroundColor: COLORS.offWhite, opacity: 0.15 }]}
                            pointerEvents="none"
                        >
                            <View style={styles.postContent}>
                                <Text style={styles.newsletterCategory}>RECAP // MORNING DISPATCH</Text>
                                <Text style={[styles.headlineText, { color: COLORS.black, fontSize: 28 }]}>
                                    YOUR CIRCLE'S DAILY POSTS ARRIVE AT 8:30 AM.
                                </Text>
                                <Text style={styles.articleBody}>
                                    Post your daily update to unlock this morning's dispatches from your inner circle.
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
                                    <Text style={styles.articleBody}>Your inner circle hasn't posted yet.</Text>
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
                                                DISPATCH // FROM {item.sender_id === 'you' ? 'YOU' : item.sender_id.toUpperCase()}
                                            </Text>
                                            <Text style={[styles.headlineText, { color: COLORS.black, fontSize: 20 }]}>
                                                {item.post.toUpperCase()}
                                            </Text>
                                            <View style={[styles.editorialActions, { borderTopColor: '#DDDDDD' }]}>
                                                <Text style={[styles.authorName, { color: COLORS.black }]}>
                                                    DELIVERED //{' '}
                                                    {new Date(item.delivered_at).toLocaleDateString('en-US', {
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
                )}

                
            </ScrollView>

            {/* EVENT DETAILS MODAL */}
            <Modal
                visible={selectedEvent !== null}
                transparent
                animationType="fade"
                onRequestClose={() => setSelectedEvent(null)}
            >
                <View style={styles.eventDetailsOverlay}>
                    <View style={styles.eventDetailsContainer}>
                        <TouchableOpacity 
                            style={styles.eventDetailsCloseButton}
                            onPress={() => setSelectedEvent(null)}
                        >
                            <Ionicons name="close" size={32} color={COLORS.white} />
                        </TouchableOpacity>

                        {selectedEvent && (
                            <ScrollView showsVerticalScrollIndicator={false} style={styles.eventDetailsScrollContent}>
                                <View style={styles.eventDetailsHeader}>
                                    <Text style={styles.eventDetailsType}>
                                        {selectedEvent.event_type === 'SPONTANEOUS' ? 'LIVE PING' : 'LONG PLAN'}
                                    </Text>
                                    <Text style={styles.eventDetailsTitle}>
                                        {selectedEvent.title.toUpperCase()}
                                    </Text>
                                </View>

                                <View style={styles.eventDetailsCard}>
                                    {selectedEvent.description && (
                                        <View style={styles.eventDetailsField}>
                                            <Text style={styles.eventDetailsFieldLabel}>DESCRIPTION</Text>
                                            <Text style={styles.eventDetailsFieldValue}>{selectedEvent.description}</Text>
                                        </View>
                                    )}

                                    <View style={styles.eventDetailsField}>
                                        <Text style={styles.eventDetailsFieldLabel}>LOCATION</Text>
                                        <View style={styles.eventDetailsMetaRow}>
                                            <Ionicons name="location" size={16} color={COLORS.purple} />
                                            <Text style={styles.eventDetailsFieldValue}>{selectedEvent.location}</Text>
                                        </View>
                                    </View>

                                    <View style={styles.eventDetailsField}>
                                        <Text style={styles.eventDetailsFieldLabel}>TIME</Text>
                                        <Text style={styles.eventDetailsFieldValue}>
                                            {new Date(selectedEvent.start_time).toLocaleTimeString('en-US', {
                                                hour: '2-digit', minute: '2-digit', timeZone: 'UTC'
                                            })} UTC
                                            {selectedEvent.event_type === 'LONG_PLAN' && ` · ${new Date(selectedEvent.start_time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase()}`}
                                        </Text>
                                    </View>

                                    {selectedEvent.created_by_username && selectedEvent.created_by !== userId && (
                                        <View style={styles.eventDetailsField}>
                                            <Text style={styles.eventDetailsFieldLabel}>BY</Text>
                                            <Text style={styles.eventDetailsFieldValue}>@{selectedEvent.created_by_username.toUpperCase()}</Text>
                                        </View>
                                    )}

                                    <View style={styles.eventDetailsField}>
                                        <Text style={styles.eventDetailsFieldLabel}>
                                            {selectedEvent.event_type === 'LONG_PLAN' ? 'EVENT DATE' : 'CREATED'}
                                        </Text>
                                        <Text style={styles.eventDetailsFieldValue}>
                                            {new Date(
                                                selectedEvent.event_type === 'LONG_PLAN'
                                                    ? selectedEvent.start_time
                                                    : selectedEvent.created_at
                                            ).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase()}
                                        </Text>
                                    </View>

                                    {selectedEvent.participant_limit !== undefined && selectedEvent.participant_limit > 0 && (
                                        <View style={styles.eventDetailsField}>
                                            <Text style={styles.eventDetailsFieldLabel}>PARTICIPANT LIMIT</Text>
                                            <Text style={styles.eventDetailsFieldValue}>{selectedEvent.participant_limit}</Text>
                                        </View>
                                    )}

                                    {selectedEvent.radius !== undefined && selectedEvent.radius > 0 && (
                                        <View style={styles.eventDetailsField}>
                                            <Text style={styles.eventDetailsFieldLabel}>RADIUS</Text>
                                            <Text style={styles.eventDetailsFieldValue}>{selectedEvent.radius} KM</Text>
                                        </View>
                                    )}
                                </View>

                                {selectedEvent.created_by === userId ? (
                                    <TouchableOpacity
                                        style={styles.eventDetailsDeleteButton}
                                        onPress={() => {
                                            setSelectedEvent(null);
                                            setDeleteConfirmId(selectedEvent.event_id);
                                        }}
                                    >
                                        <Text style={styles.eventDetailsDeleteButtonText}>DELETE EVENT</Text>
                                    </TouchableOpacity>
                                ) : (
                                    <View style={styles.eventDetailsButtonGroup}>
                                        <TouchableOpacity
                                            style={styles.eventDetailsAttendButton}
                                            onPress={() => {
                                                handleRsvp(selectedEvent.event_id, 'ATTEND');
                                                setSelectedEvent(null);
                                            }}
                                        >
                                            <Text style={styles.eventDetailsAttendButtonText}>ATTEND</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            style={styles.eventDetailsMaybeButton}
                                            onPress={() => {
                                                handleRsvp(selectedEvent.event_id, 'MAYBE');
                                                setSelectedEvent(null);
                                            }}
                                        >
                                            <Text style={styles.eventDetailsMaybeButtonText}>MAYBE</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            style={styles.eventDetailsDeclineButton}
                                            onPress={() => {
                                                handleRsvp(selectedEvent.event_id, 'DECLINE');
                                                setSelectedEvent(null);
                                            }}
                                        >
                                            <Text style={styles.eventDetailsDeclineButtonText}>DECLINE</Text>
                                        </TouchableOpacity>
                                    </View>
                                )}
                            </ScrollView>
                        )}
                    </View>
                </View>
            </Modal>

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
                        {pingRemaining === null || pingRemaining === 5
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
    scrollContent: { paddingTop: 10, paddingBottom: 140 },

    headerContainer: { paddingHorizontal: 20, marginBottom: 30, alignItems: 'flex-start' },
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
        paddingTop: 8,
        marginBottom: 16,
    },
    massiveTab: {
        fontSize: 40,
        fontWeight: '900',
        color: COLORS.greyText,
        letterSpacing: -1,
    },
    massiveTabActive: {
        color: COLORS.white,
    },
    slash: {
        fontSize: 40,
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
    actionRow: { flexDirection: 'row', gap: 8 },
    rsvpButton: {
        flex: 1, paddingVertical: 14, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    },
    rsvpButtonText: { fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
    rsvpButtonOutline: {
        flex: 1, paddingVertical: 14, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
        borderWidth: 2,
    },
    rsvpButtonTextOutline: { fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },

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

    // Event Details Modal
    eventDetailsOverlay: {
        flex: 1, backgroundColor: 'rgba(0,0,0,0.95)',
        justifyContent: 'flex-end',
    },
    eventDetailsContainer: {
        backgroundColor: COLORS.background,
        maxHeight: '90%',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        borderTopWidth: 2,
        borderLeftWidth: 2,
        borderRightWidth: 2,
        borderColor: COLORS.borderColor,
        paddingTop: 20,
        paddingHorizontal: 20,
    },
    eventDetailsCloseButton: {
        alignSelf: 'flex-start',
        padding: 4,
        marginBottom: 16,
    },
    eventDetailsScrollContent: {
        paddingBottom: 40,
    },
    eventDetailsHeader: {
        marginBottom: 28,
    },
    eventDetailsType: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 2,
        marginBottom: 8,
    },
    eventDetailsTitle: {
        fontSize: 36,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -1,
    },
    eventDetailsCard: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 20,
        padding: 24,
        marginBottom: 24,
    },
    eventDetailsField: {
        marginBottom: 20,
    },
    eventDetailsFieldLabel: {
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 2,
        marginBottom: 10,
    },
    eventDetailsFieldValue: {
        fontSize: 14,
        fontWeight: '700',
        color: COLORS.white,
        lineHeight: 20,
    },
    eventDetailsMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    eventDetailsButtonGroup: {
        flexDirection: 'column',
        gap: 12,
        marginBottom: 20,
    },
    eventDetailsAttendButton: {
        backgroundColor: COLORS.purple,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
    },
    eventDetailsAttendButtonText: {
        color: COLORS.background,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    eventDetailsMaybeButton: {
        backgroundColor: 'transparent',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
    },
    eventDetailsMaybeButtonText: {
        color: COLORS.lightText,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    eventDetailsDeclineButton: {
        backgroundColor: 'transparent',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
    },
    eventDetailsDeclineButtonText: {
        color: COLORS.lightText,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    eventDetailsDeleteButton: {
        backgroundColor: 'transparent',
        borderWidth: 2,
        borderColor: COLORS.red,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
        marginBottom: 20,
    },
    eventDetailsDeleteButtonText: {
        color: COLORS.red,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
});
