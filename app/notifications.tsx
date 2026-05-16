import { useCallback, useEffect, useRef, useState } from 'react';
import {
    View,
    Text,
    FlatList,
    Image,
    TouchableOpacity,
    ActivityIndicator,
    RefreshControl,
    StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { useNotifications, Notification } from '@/app/context/NotificationContext';
import { authenticatedFetch } from '@/utils/apiClient';
import { formatPlace } from '@/app/utils/formatPlace';
import { addParticipatingEvent, getParticipatingEvents } from '@/utils/participatingEventsStore';

// ─── Colors ───────────────────────────────────────────────────────────────────

const C = {
    bg: '#000000',
    surface: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    grey: '#A0A0A0',
    border: '#333333',
    success: '#10B981',
    error: '#EF4444',
};

// ─── Types ────────────────────────────────────────────────────────────────────

// PendingRequest comes from /social/pending-requests — this is the authoritative
// source for FRIEND_REQUEST state: it only ever returns currently-PENDING items,
// so it can't go stale the way a DynamoDB notification record can.
interface PendingRequest {
    user_id: string;
    username?: string;
    first_name?: string;
    last_name?: string;
    profile_picture_url?: string;
}

// ─── Friend Request Card ──────────────────────────────────────────────────────

interface FriendRequestCardProps {
    item: PendingRequest;
    token: string;
    currentUserId: string;
    onResolved: (userId: string) => void;
}

function FriendRequestCard({ item, token, currentUserId, onResolved }: FriendRequestCardProps) {
    const { showToast } = useToast();
    const router = useRouter();
    const [loading, setLoading] = useState<'accept' | 'reject' | null>(null);

    const displayName =
        [item.first_name, item.last_name].filter(Boolean).join(' ') ||
        item.username ||
        item.user_id;

    const handleAccept = async () => {
        setLoading('accept');
        try {
            await authenticatedFetch('/social/accept', token, {
                method: 'POST',
                body: JSON.stringify({ user_id: currentUserId, friend_id: item.user_id }),
            });
            showToast(`You and ${displayName} are now friends!`, 'success');
            onResolved(item.user_id);
        } catch (err: any) {
            showToast(err.message || 'Failed to accept request', 'error');
        } finally {
            setLoading(null);
        }
    };

    const handleReject = async () => {
        setLoading('reject');
        try {
            await authenticatedFetch('/social/reject', token, {
                method: 'POST',
                body: JSON.stringify({ user_id: currentUserId, friend_id: item.user_id }),
            });
            showToast('Request declined', 'info');
            onResolved(item.user_id);
        } catch (err: any) {
            showToast(err.message || 'Failed to decline request', 'error');
        } finally {
            setLoading(null);
        }
    };

    return (
        <View style={styles.card}>
            <TouchableOpacity
                style={styles.cardTop}
                onPress={() => router.push(`/user/${item.user_id}` as any)}
                activeOpacity={0.7}
            >
                {item.profile_picture_url ? (
                    <Image source={{ uri: item.profile_picture_url }} style={styles.avatar} />
                ) : (
                    <View style={[styles.avatar, styles.avatarFallback]}>
                        <Ionicons name="person" size={20} color={C.grey} />
                    </View>
                )}
                <View style={styles.textBlock}>
                    <Text style={styles.displayName} numberOfLines={1}>{displayName}</Text>
                    {item.username && (
                        <Text style={styles.username} numberOfLines={1}>@{item.username}</Text>
                    )}
                    <Text style={styles.subText}>sent you a friend request</Text>
                </View>
            </TouchableOpacity>

            <View style={styles.actions}>
                <TouchableOpacity
                    style={[styles.btn, styles.primaryBtn]}
                    onPress={handleAccept}
                    disabled={loading !== null}
                >
                    {loading === 'accept'
                        ? <ActivityIndicator size="small" color={C.white} />
                        : <Text style={styles.primaryBtnText}>Accept</Text>}
                </TouchableOpacity>
                <TouchableOpacity
                    style={[styles.btn, styles.ghostBtn]}
                    onPress={handleReject}
                    disabled={loading !== null}
                >
                    {loading === 'reject'
                        ? <ActivityIndicator size="small" color={C.grey} />
                        : <Text style={styles.ghostBtnText}>Decline</Text>}
                </TouchableOpacity>
            </View>
        </View>
    );
}

// ─── Event Ping Card ──────────────────────────────────────────────────────────

interface EventInfo {
    title: string;
    description?: string;
    place?: { name: string; city?: string | null; country?: string | null };
    start_time?: string;
    event_type?: string;
    hostName: string;
    hostUsername?: string;
    hostProfilePicture?: string;
}

interface EventPingCardProps {
    notification: Notification;
    token: string;
    currentUserId: string;
    onDismiss: (sk: string) => void;
}

function EventPingCard({ notification, token, currentUserId, onDismiss }: EventPingCardProps) {
    const { showToast } = useToast();
    const [eventInfo, setEventInfo] = useState<EventInfo | null>(null);
    const [rawEvent, setRawEvent] = useState<any>(null);
    const [loadingInfo, setLoadingInfo] = useState(true);

    const eventId = (notification.reference_id ?? '') as string;
    const sk = (notification.SK ?? '') as string;

    useEffect(() => {
        if (!eventId || !token) { setLoadingInfo(false); return; }
        (async () => {
            try {
                const ev = await authenticatedFetch(
                    `/event/details?event_id=${encodeURIComponent(eventId)}`,
                    token,
                );
                setRawEvent(ev);
                const title: string = ev?.title ?? 'Event invite';
                let hostName = 'A friend';
                let hostUsername: string | undefined;
                let hostProfilePicture: string | undefined;
                if (ev?.creator_user_id) {
                    try {
                        const p = await authenticatedFetch(
                            `/user/profile?user_id=${encodeURIComponent(ev.creator_user_id)}`,
                            token,
                        );
                        hostName =
                            [p.first_name, p.last_name].filter(Boolean).join(' ') ||
                            p.username ||
                            'A friend';
                        hostUsername = p.username;
                        hostProfilePicture = p.profile_picture_url;
                    } catch { /* keep default */ }
                }
                setEventInfo({
                    title,
                    description: ev?.description,
                    place: ev?.place,
                    start_time: ev?.start_time,
                    event_type: ev?.event_type ?? 'SPONTANEOUS',
                    hostName,
                    hostUsername,
                    hostProfilePicture,
                });
            } catch {
                setEventInfo({ title: 'Event invite', hostName: 'A friend', event_type: 'SPONTANEOUS' });
            } finally {
                setLoadingInfo(false);
            }
        })();
    }, [eventId, token]);

    const handleJoin = async () => {
        // Optimistically remove from UI immediately
        onDismiss(sk);
        // Write to the local participating store so the feed shows the event
        // with an ATTENDING badge as soon as the user navigates back.
        if (rawEvent) {
            addParticipatingEvent(currentUserId, {
                event_id: eventId,
                title: rawEvent.title ?? 'Event',
                description: rawEvent.description,
                location: rawEvent.place ? formatPlace(rawEvent.place) : '',
                start_time: rawEvent.start_time ?? new Date().toISOString(),
                event_type: rawEvent.event_type ?? 'SPONTANEOUS',
                created_by: rawEvent.creator_user_id ?? rawEvent.created_by ?? '',
                created_by_username: rawEvent.created_by_username ?? eventInfo?.hostUsername,
                created_at: rawEvent.created_at ?? new Date().toISOString(),
                viewer_rsvp: 'ATTEND',
            });
        }
        try {
            await authenticatedFetch('/event/rsvp', token, {
                method: 'POST',
                body: JSON.stringify({ user_id: currentUserId, event_id: eventId, response: 'ATTEND' }),
            });
            showToast("You're in!", 'success');
            await authenticatedFetch('/notification/delete', token, {
                method: 'POST',
                body: JSON.stringify({ sk }),
            });
        } catch (err: any) {
            showToast(err.message || 'Could not join event', 'error');
        }
    };

    const handleIgnore = async () => {
        // Optimistically remove from UI immediately
        onDismiss(sk);
        try {
            await authenticatedFetch('/notification/delete', token, {
                method: 'POST',
                body: JSON.stringify({ sk }),
            });
        } catch { /* silently fail — UI already updated */ }
    };

    const isSpontaneous = (eventInfo?.event_type ?? 'SPONTANEOUS') === 'SPONTANEOUS';
    const bgColor = isSpontaneous ? C.purple : C.surface;
    const borderColor = isSpontaneous ? C.purple : C.border;
    const textColor = isSpontaneous ? C.bg : C.white;
    const metaColor = isSpontaneous ? C.bg : C.grey;

    return (
        <View style={[pingStyles.card, { backgroundColor: bgColor, borderColor }]}>
            {/* Header row */}
            <View style={[pingStyles.header, { borderBottomColor: isSpontaneous ? C.bg : C.border }]}>
                <View style={[pingStyles.dot, { backgroundColor: isSpontaneous ? C.bg : C.purple }]} />
                <Text style={[pingStyles.headerText, { color: metaColor, flex: 1 }]}>
                    {isSpontaneous ? 'LIVE PING // SPONTANEOUS' : 'PING // LONG PLAN'}
                </Text>
                {eventInfo?.hostUsername ? (
                    <View style={pingStyles.byRow}>
                        {eventInfo.hostProfilePicture ? (
                            <Image source={{ uri: eventInfo.hostProfilePicture }} style={pingStyles.byAvatar} />
                        ) : (
                            <View style={[pingStyles.byAvatar, pingStyles.byAvatarPlaceholder,
                                isSpontaneous && pingStyles.byAvatarPlaceholderLight]}>
                                <Ionicons name="person" size={10} color={isSpontaneous ? C.bg : C.purple} />
                            </View>
                        )}
                        <Text style={[pingStyles.headerText, { color: metaColor, opacity: 0.7 }]}>
                            {'BY // @' + eventInfo.hostUsername.toUpperCase()}
                        </Text>
                    </View>
                ) : null}
            </View>

            {/* Body */}
            <View style={pingStyles.body}>
                {loadingInfo ? (
                    <ActivityIndicator color={metaColor} style={{ marginVertical: 12 }} />
                ) : (
                    <>
                        <Text style={[pingStyles.title, { color: textColor }]}>
                            {(eventInfo?.title ?? 'EVENT INVITE').toUpperCase()}
                        </Text>
                        {eventInfo?.description ? (
                            <Text style={[pingStyles.desc, { color: metaColor }]}>
                                {eventInfo.description}
                            </Text>
                        ) : null}
                        <View style={pingStyles.meta}>
                            {eventInfo?.place ? (
                                <>
                                    <Ionicons name="location-outline" size={13} color={metaColor} />
                                    <Text style={[pingStyles.metaText, { color: metaColor }]}>
                                        {formatPlace(eventInfo.place).toUpperCase()}
                                    </Text>
                                </>
                            ) : null}
                            {eventInfo?.start_time ? (
                                <Text style={[pingStyles.metaText, { color: metaColor, marginLeft: eventInfo?.place ? 12 : 0 }]}>
                                    {new Date(eventInfo.start_time).toLocaleTimeString('en-US', {
                                        hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
                                    })} UTC
                                </Text>
                            ) : null}
                        </View>
                        <View style={pingStyles.actionRow}>
                            <TouchableOpacity
                                style={[pingStyles.attendBtn, isSpontaneous && pingStyles.attendBtnOnPurple]}
                                onPress={handleJoin}
                            >
                                <Text style={pingStyles.attendBtnText}>ATTEND</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[pingStyles.ignoreBtn, isSpontaneous && pingStyles.ignoreBtnOnPurple]}
                                onPress={handleIgnore}
                            >
                                <Text style={[pingStyles.ignoreBtnText, isSpontaneous && { color: C.white }]}>
                                    IGNORE
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </>
                )}
            </View>
        </View>
    );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

type ListItem =
    | { kind: 'friend'; data: PendingRequest }
    | { kind: 'event'; data: Notification };

export default function NotificationsScreen() {
    const router = useRouter();
    const { user } = useAuth();
    const { notifications, resetUnreadCount } = useNotifications();

    const currentUserId: string = (user as any)?.user_id ?? '';
    const token: string = (user as any)?.token ?? (user as any)?.accessToken ?? '';

    // FRIEND_REQUEST — fetched fresh from the social graph on every focus so we
    // never show a stale / already-accepted request.
    const [friendRequests, setFriendRequests] = useState<PendingRequest[]>([]);
    const [loadingFriends, setLoadingFriends] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    // EVENT_PING — derived from context, minus any the user has already dismissed.
    const [eventPings, setEventPings] = useState<Notification[]>([]);
    const [dismissedSks, setDismissedSks] = useState<Set<string>>(new Set());

    const hasMarkedRead = useRef(false);

    const fetchFriendRequests = useCallback(async () => {
        if (!currentUserId || !token) return;
        try {
            const data = await authenticatedFetch(
                `/social/pending-requests?user_id=${currentUserId}`,
                token,
            );
            setFriendRequests(data.pending_requests ?? []);
        } catch (err: any) {
            console.warn('[Notifications] failed to fetch friend requests:', err.message);
        }
    }, [currentUserId, token]);

    // Reload friend requests every time the screen comes into focus.
    // Also silently purge backend notifications for events the user already attended
    // so they never return on the next BFF reload.
    useFocusEffect(
        useCallback(() => {
            setLoadingFriends(true);
            fetchFriendRequests().finally(() => setLoadingFriends(false));

            if (token && currentUserId) {
                const attending = new Set(
                    getParticipatingEvents(currentUserId).map(e => e.event_id),
                );
                notifications
                    .filter(n =>
                        n.type === 'EVENT_PING' &&
                        attending.has((n.reference_id as string) ?? ''),
                    )
                    .forEach(n => {
                        const sk = (n.SK as string) ?? '';
                        if (sk) {
                            authenticatedFetch('/notification/delete', token, {
                                method: 'POST',
                                body: JSON.stringify({ sk }),
                            }).catch(() => {});
                        }
                    });
            }
        // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [fetchFriendRequests, token, currentUserId]),
    );

    // Sync event pings from context. Filter out:
    // 1. Anything dismissed this session (dismissedSks).
    // 2. Events the user already attended — participatingEventsStore is module-level
    //    so it survives screen unmount, making this guard persistent across navigations.
    useEffect(() => {
        const attending = new Set(
            getParticipatingEvents(currentUserId).map(e => e.event_id),
        );
        setEventPings(
            notifications
                .filter(n => n.type === 'EVENT_PING')
                .filter(n => !dismissedSks.has((n.SK as string) ?? ''))
                .filter(n => !attending.has((n.reference_id as string) ?? '')),
        );
    }, [notifications, dismissedSks, currentUserId]);

    // Mark all as read exactly once on mount
    useEffect(() => {
        if (!token || hasMarkedRead.current) return;
        hasMarkedRead.current = true;
        authenticatedFetch('/notification/mark-read', token, { method: 'POST' }).catch(() => {});
        resetUnreadCount();
    }, [token, resetUnreadCount]);

    const handleRefresh = async () => {
        setRefreshing(true);
        await fetchFriendRequests();
        setRefreshing(false);
    };

    const handleFriendResolved = (userId: string) => {
        setFriendRequests(prev => prev.filter(r => r.user_id !== userId));
    };

    const handleEventDismiss = (sk: string) => {
        setDismissedSks(prev => new Set([...prev, sk]));
    };

    // Merge into a single ordered list: friend requests first, then event pings
    const listItems: ListItem[] = [
        ...friendRequests.map(r => ({ kind: 'friend' as const, data: r })),
        ...eventPings.map(n => ({ kind: 'event' as const, data: n })),
    ];

    const loading = loadingFriends;

    const renderItem = ({ item }: { item: ListItem }) => {
        if (item.kind === 'friend') {
            return (
                <FriendRequestCard
                    item={item.data}
                    token={token}
                    currentUserId={currentUserId}
                    onResolved={handleFriendResolved}
                />
            );
        }
        return (
            <EventPingCard
                notification={item.data}
                token={token}
                currentUserId={currentUserId}
                onDismiss={handleEventDismiss}
            />
        );
    };

    return (
        <SafeAreaView style={styles.root}>
            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
                    <Ionicons name="chevron-back" size={22} color={C.white} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Notifications</Text>
                <View style={{ width: 38 }} />
            </View>

            {loading ? (
                <View style={styles.center}>
                    <ActivityIndicator size="large" color={C.purple} />
                </View>
            ) : listItems.length === 0 ? (
                <View style={styles.center}>
                    <Ionicons name="notifications-off-outline" size={48} color={C.border} />
                    <Text style={styles.emptyTitle}>All caught up</Text>
                    <Text style={styles.emptySubtext}>No new notifications</Text>
                </View>
            ) : (
                <FlatList
                    data={listItems}
                    keyExtractor={item =>
                        item.kind === 'friend'
                            ? `fr-${item.data.user_id}`
                            : `ep-${(item.data.SK as string) ?? item.data.reference_id}`
                    }
                    contentContainerStyle={styles.list}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={handleRefresh}
                            tintColor={C.purple}
                        />
                    }
                    renderItem={renderItem}
                />
            )}
        </SafeAreaView>
    );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: C.border,
    },
    backBtn: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: C.surface,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: { color: C.white, fontSize: 17, fontWeight: '700' },
    list: { padding: 16, gap: 12 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
    emptyTitle: { color: C.white, fontSize: 18, fontWeight: '700', marginTop: 12 },
    emptySubtext: { color: C.grey, fontSize: 14 },

    card: {
        backgroundColor: C.surface,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: C.border,
        padding: 14,
        gap: 12,
        marginBottom: 12,
    },
    eventCard: { borderColor: C.purple + '44' },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    avatar: { width: 48, height: 48, borderRadius: 24 },
    avatarFallback: {
        backgroundColor: C.border,
        alignItems: 'center',
        justifyContent: 'center',
    },
    avatarEvent: {
        backgroundColor: C.purple + '22',
        alignItems: 'center',
        justifyContent: 'center',
    },
    textBlock: { flex: 1 },
    displayName: { color: C.white, fontSize: 15, fontWeight: '700' },
    username: { color: C.grey, fontSize: 13, marginTop: 1 },
    subText: { color: C.grey, fontSize: 12, marginTop: 3 },
    actions: { flexDirection: 'row', gap: 10 },
    btn: {
        flex: 1,
        height: 38,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    primaryBtn: { backgroundColor: C.purple },
    primaryBtnText: { color: C.white, fontWeight: '700', fontSize: 14 },
    ghostBtn: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.border },
    ghostBtnText: { color: C.grey, fontWeight: '600', fontSize: 14 },
});

// ─── Ping Card Styles (mirrors Feed's purple card) ────────────────────────────

const pingStyles = StyleSheet.create({
    card: {
        borderRadius: 24,
        overflow: 'hidden',
        borderWidth: 2,
        marginBottom: 12,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 2,
        padding: 16,
    },
    dot: {
        width: 10,
        height: 10,
        borderRadius: 5,
        marginRight: 10,
    },
    headerText: {
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    byRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    byAvatar: {
        width: 18,
        height: 18,
        borderRadius: 9,
    },
    byAvatarPlaceholder: {
        backgroundColor: C.border,
        alignItems: 'center',
        justifyContent: 'center',
    },
    byAvatarPlaceholderLight: {
        backgroundColor: 'rgba(0,0,0,0.25)',
    },
    body: {
        padding: 24,
    },
    title: {
        fontSize: 22,
        fontWeight: '900',
        lineHeight: 30,
        letterSpacing: -0.5,
        marginBottom: 8,
        textTransform: 'uppercase',
    },
    desc: {
        fontSize: 13,
        fontWeight: '600',
        lineHeight: 20,
        marginBottom: 12,
        marginTop: -4,
    },
    meta: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginBottom: 20,
    },
    metaText: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.5,
    },
    actionRow: {
        flexDirection: 'row',
        gap: 8,
    },
    attendBtn: {
        flex: 1,
        paddingVertical: 14,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: C.purple,
    },
    attendBtnOnPurple: {
        backgroundColor: 'rgba(255,255,255,0.25)',
        borderWidth: 2,
        borderColor: 'rgba(255,255,255,0.5)',
    },
    attendBtnText: {
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
        color: C.white,
    },
    ignoreBtn: {
        flex: 1,
        paddingVertical: 14,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        backgroundColor: C.surface,
        borderColor: C.border,
    },
    ignoreBtnOnPurple: {
        backgroundColor: 'rgba(0,0,0,0.2)',
        borderColor: 'rgba(255,255,255,0.3)',
    },
    ignoreBtnText: {
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
        color: C.grey,
    },
});
