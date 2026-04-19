import { useState, useCallback } from 'react';
import { View, Text, ScrollView, Image, StyleSheet, TouchableOpacity, Platform, RefreshControl, ActivityIndicator, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { getApiBaseUrl } from '@/constants/apiUrl';

const API_BASE_URL = getApiBaseUrl();

interface DeliveredPost {
    post_id: string;
    sender_id: string;
    sender_name?: string;
    sender_picture_url?: string;
    post: string;
    media_url?: string;
    media_type?: string;
    events: { title: string; start_time: string }[];
    created_at: string;
    delivered_at?: string;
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
}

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

// ==========================================
// FEED COMPONENTS
// ==========================================

const FeedHeader = ({ toggleTest }: { toggleTest: () => void }) => {
    const today = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase();
    return (
        <TouchableOpacity activeOpacity={1} onLongPress={toggleTest} style={styles.headerContainer}>
            <View style={styles.issueRow}>
                <Text style={styles.issueText}>SYS_DATE // {today}</Text>
            </View>
            <Text style={styles.mainTitle}>INNER /</Text>
            <Text style={styles.titleHighlight}>CIRCLE</Text>
            <View style={styles.headerDivider} />
        </TouchableOpacity>
    );
};

// ==========================================
// MAIN FEED SCREEN
// ==========================================
export default function Feed() {
    const router = useRouter();
    const { user } = useAuth();
    const [refreshing, setRefreshing] = useState(false);
    const [hasPostedToday, setHasPostedToday] = useState(false);
    const [pingRemaining, setPingRemaining] = useState<number | null>(null);

    const userId = user?.user_id;

    const [feedPosts, setFeedPosts] = useState<DeliveredPost[]>([]);
    const [feedLoading, setFeedLoading] = useState(false);
    const [friendEvents, setFriendEvents] = useState<FriendEvent[]>([]);
    const [eventsLoading, setEventsLoading] = useState(false);
    const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

    async function loadAll() {
        if (!userId) {
            setFeedLoading(false);
            setEventsLoading(false);
            return;
        }
        try {
            const [feedRes, ownRes, pingRes, eventsRes, myEventsRes] = await Promise.all([
                fetch(`${API_BASE_URL}/dailypost/feed?user_id=${userId}`, { headers: { Authorization: `Bearer ${user?.token}` } }),
                fetch(`${API_BASE_URL}/dailypost/posts?user_id=${userId}`, { headers: { Authorization: `Bearer ${user?.token}` } }),
                fetch(`${API_BASE_URL}/event/daily-count?user_id=${userId}`, { headers: { Authorization: `Bearer ${user?.token}` } }),
                fetch(`${API_BASE_URL}/event/friends-events?user_id=${userId}`, { headers: { Authorization: `Bearer ${user?.token}` } }),
                fetch(`${API_BASE_URL}/event/my-events?user_id=${userId}`, { headers: { Authorization: `Bearer ${user?.token}` } }),
            ]);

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

            // Match backend window logic: window opens at 8:30 AM UTC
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
                .map((p: any) => ({ ...p, sender_id: 'you', delivered: true, delivered_at: p.created_at }));

            setFeedPosts([...ownToday, ...(feedData.items ?? [])]);
        } catch {
            // keep state as-is if service unavailable
        } finally {
            setFeedLoading(false);
            setEventsLoading(false);
        }
    }

    useFocusEffect(
        useCallback(() => {
            setFeedLoading(true);
            setEventsLoading(true);
            loadAll();
        }, [userId])
    );

    const onRefresh = async () => {
        setRefreshing(true);
        await loadAll();
        setRefreshing(false);
    };

    async function handleRsvp(eventId: string, response: 'ATTEND' | 'MAYBE' | 'DECLINE') {
        if (!userId || !user?.token) return;
        // Remove from local state immediately
        setFriendEvents(prev => prev.filter(e => e.event_id !== eventId));
        try {
            await fetch(`${API_BASE_URL}/event/rsvp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
                body: JSON.stringify({ user_id: userId, event_id: eventId, response }),
            });
        } catch {
            // silently fail — event is already hidden for this session
        }
    }

    async function confirmDelete() {
        if (!deleteConfirmId || !userId || !user?.token) return;
        const eventId = deleteConfirmId;
        setDeleteConfirmId(null);
        setFriendEvents(prev => prev.filter(e => e.event_id !== eventId));
        try {
            await fetch(`${API_BASE_URL}/event/delete`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
                body: JSON.stringify({ user_id: userId, event_id: eventId }),
            });
        } catch {}
    }

    return (
        <View style={styles.container}>
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.purple} />}
                scrollEnabled={hasPostedToday}
            >
                {/* Developer Trick: Long press the header to test locking/unlocking the feed! */}
                <FeedHeader toggleTest={() => setHasPostedToday(!hasPostedToday)} />

                {/* THE CONTENT */}
                <View
                    style={!hasPostedToday ? { opacity: 0.15 } : { opacity: 1 }}
                    pointerEvents={!hasPostedToday ? "none" : "auto"}
                >
                    {/* LIVE PINGS / EVENTS */}
                    {eventsLoading ? (
                        <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 20 }} />
                    ) : friendEvents.length > 0 ? (
                        friendEvents.map((ev) => (
                            <View key={ev.event_id} style={styles.blockWrapper}>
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
                            </View>
                        ))
                    ) : null}

                    {feedLoading ? (
                        <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 40 }} />
                    ) : feedPosts.length === 0 ? (
                        <View style={styles.blockWrapper}>
                            <View style={[styles.darkCard, { padding: 24 }]}>
                                <Text style={styles.newsletterCategory}>DISPATCH // MORNING</Text>
                                <Text style={styles.headlineText}>NO DISPATCHES YET TODAY.</Text>
                                <Text style={styles.articleBody}>Ask your friends to share their daily post with you.</Text>
                            </View>
                        </View>
                    ) : (
                        feedPosts.map((item) => (
                            <View key={item.post_id} style={styles.blockWrapper}>
                                <View style={[styles.darkCard, { backgroundColor: COLORS.offWhite }]}>
                                    {item.media_url ? (
                                        <Image source={{ uri: item.media_url }} style={styles.postImage} />
                                    ) : null}
                                    <View style={styles.postContent}>
                                        <View style={styles.bylineRow}>
                                            {item.sender_picture_url ? (
                                                <Image source={{ uri: item.sender_picture_url }} style={styles.avatarMini} />
                                            ) : (
                                                <View style={[styles.avatarMini, styles.avatarPlaceholder]}>
                                                    <Ionicons name="person" size={14} color={COLORS.lightText} />
                                                </View>
                                            )}
                                            <Text style={[styles.authorName, { color: COLORS.black }]}>
                                                {item.sender_id === 'you'
                                                    ? 'YOU'
                                                    : (item.sender_name ?? item.sender_id).toUpperCase()}
                                            </Text>
                                            <Text style={styles.postTime}>
                                                {' '}// {new Date(item.created_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC
                                            </Text>
                                        </View>
                                        <Text style={[styles.headlineText, { color: COLORS.black, fontSize: 20 }]}>
                                            {item.post.toUpperCase()}
                                        </Text>
                                        <View style={[styles.editorialActions, { borderTopColor: '#DDDDDD' }]}>
                                            <Text style={[styles.authorName, { color: COLORS.black }]}>
                                                POSTED // {new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase()}
                                            </Text>
                                        </View>
                                    </View>
                                </View>
                            </View>
                        ))
                    )}

                    <View style={styles.endOfFeed}>
                        <Text style={styles.endOfFeedText}>END OF DISPATCH.</Text>
                    </View>
                </View>

            </ScrollView>

            {/* THE BRUTALIST LOCK SCREEN OVERLAY */}
            {!hasPostedToday && (
                <View style={styles.lockOverlay}>
                    <View style={styles.lockBox}>
                        <Ionicons name="eye-off" size={48} color={COLORS.purple} style={{ marginBottom: 20 }} />
                        <Text style={styles.lockTitle}>VISION /</Text>
                        <Text style={styles.lockTitleHighlight}>OBSCURED</Text>
                        <Text style={styles.lockSubtitle}>
                            NO LURKING ALLOWED. YOU MUST CONTRIBUTE TO THE NETWORK TO VIEW TODAY'S DISPATCH.
                        </Text>
                        <TouchableOpacity
                            style={styles.unlockButton}
                            onPress={() => router.push('/create-post')}
                        >
                            <Text style={styles.unlockButtonText}>UPLOAD UPDATE</Text>
                            <Ionicons name="lock-open" size={18} color={COLORS.background} style={{ marginLeft: 8 }} />
                        </TouchableOpacity>
                    </View>
                </View>
            )}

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
            {hasPostedToday && (
                <View style={styles.floatingDeck}>
                    <TouchableOpacity style={styles.deckButtonOutline} onPress={() => router.push('/create-post')} disabled>
                        <Ionicons name="checkmark-circle" size={18} color={COLORS.lightText} />
                        <Text style={[styles.deckButtonText, { color: COLORS.lightText }]}>POSTED TODAY</Text>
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
            )}
        </View>
    );
}

// ==========================================
// STYLES
// ==========================================
const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.background },
    scrollContent: { paddingTop: 10, paddingBottom: 140 },

    lockOverlay: {
        position: 'absolute',
        top: 250,
        left: 20,
        right: 20,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10,
    },
    lockBox: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 30,
        padding: 30,
        width: '100%',
        alignItems: 'center',
    },
    lockTitle: { fontSize: 42, fontWeight: '900', color: COLORS.white, letterSpacing: -1.5 },
    lockTitleHighlight: { fontSize: 42, fontWeight: '900', color: COLORS.greyText, letterSpacing: -1.5, marginTop: -10 },
    lockSubtitle: {
        color: COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 1.5,
        textAlign: 'center', lineHeight: 20, marginTop: 20, marginBottom: 30,
    },
    unlockButton: {
        backgroundColor: COLORS.purple, flexDirection: 'row', paddingVertical: 18,
        paddingHorizontal: 24, borderRadius: 30, alignItems: 'center', justifyContent: 'center', width: '100%',
    },
    unlockButtonText: { color: COLORS.background, fontSize: 14, fontWeight: '900', letterSpacing: 1.5 },

    headerContainer: { paddingHorizontal: 20, marginBottom: 30, alignItems: 'flex-start' },
    issueRow: { borderWidth: 2, borderColor: COLORS.purple, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, marginBottom: 15 },
    issueText: { color: COLORS.purple, fontSize: 10, fontWeight: '900', letterSpacing: 2 },
    mainTitle: { fontSize: 56, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: { fontSize: 56, fontWeight: '900', color: COLORS.lightText, letterSpacing: -2, marginTop: -15 },
    headerDivider: { height: 4, backgroundColor: COLORS.white, marginTop: 20, width: '100%', borderRadius: 2 },

    blockWrapper: { paddingHorizontal: 16, marginBottom: 30 },
    darkCard: { borderRadius: 24, backgroundColor: COLORS.cardDark, overflow: 'hidden', borderWidth: 2, borderColor: COLORS.borderColor },
    postContent: { padding: 24 },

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

    postImage: { width: '100%', height: 350, resizeMode: 'cover', borderBottomWidth: 2, borderColor: COLORS.borderColor },
    bylineRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
    avatarMini: { width: 28, height: 28, borderRadius: 8, marginRight: 10, borderWidth: 2, borderColor: COLORS.lightText },
    avatarPlaceholder: { backgroundColor: COLORS.cardDark, justifyContent: 'center' as const, alignItems: 'center' as const },
    authorName: { color: COLORS.white, fontSize: 12, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' },
    postTime: { color: COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 1 },
    headlineText: { color: COLORS.white, fontSize: 24, fontWeight: '900', lineHeight: 32, letterSpacing: -0.5, marginBottom: 20, textTransform: 'uppercase' },
    newsletterCategory: { color: COLORS.greyText, fontSize: 11, fontWeight: '900', letterSpacing: 2, marginBottom: 12 },
    articleBody: { color: '#333333', fontSize: 15, fontWeight: '600', lineHeight: 24, marginBottom: 20 },
    editorialActions: { flexDirection: 'row', borderTopWidth: 2, borderTopColor: COLORS.borderColor, paddingTop: 16, gap: 16 },
    actionPill: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    endOfFeed: { alignItems: 'center', paddingVertical: 40, opacity: 0.5 },
    endOfFeedText: { color: COLORS.white, fontSize: 12, fontWeight: '900', letterSpacing: 4 },

    floatingDeck: { position: 'absolute', bottom: Platform.OS === 'ios' ? 30 : 20, left: 20, right: 20, backgroundColor: 'rgba(17, 17, 17, 0.95)', borderRadius: 30, flexDirection: 'row', padding: 6, borderWidth: 2, borderColor: COLORS.borderColor },
    deckButtonOutline: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 16, borderRadius: 24, gap: 8 },
    deckButtonText: { color: COLORS.white, fontSize: 13, fontWeight: '900', letterSpacing: 1.5 },
    deckButtonSolid: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 16, backgroundColor: COLORS.purple, borderRadius: 24, gap: 8 },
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
});
