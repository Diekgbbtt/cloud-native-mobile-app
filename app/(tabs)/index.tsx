import { useEffect, useState, useCallback } from 'react';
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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { getApiBaseUrl } from '@/constants/apiUrl';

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

interface DailyPostEvent {
    event_id: string;
    title: string;
    description?: string;
    start_time: string;
}

interface DeliveredPost {
    post_id: string;
    sender_id: string;
    post: string;
    media_url?: string;
    media_type?: string;
    events: DailyPostEvent[];
    created_at: string;
    delivered_at: string;
}

// ==========================================
// FEED COMPONENTS
// ==========================================

const FeedHeader = ({ toggleTest }: { toggleTest: () => void }) => {
    const today = new Date()
        .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
        .toUpperCase();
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

// 1. Spontaneous Event (ALWAYS VISIBLE)
const SpontaneousEvent = () => (
    <View style={styles.blockWrapper}>
        <View style={[styles.darkCard, { backgroundColor: COLORS.purple, borderColor: COLORS.purple }]}>
            <View style={styles.urgentHeader}>
                <View style={styles.blinkingDot} />
                <Text style={styles.urgentHeaderText}>LIVE PING // SPONTANEOUS EVENT</Text>
            </View>
            <View style={styles.spontaneousContent}>
                <Text style={[styles.headlineText, { color: COLORS.background, fontSize: 26 }]}>
                    COFFEE AT BLUE BOTTLE IN 15 MINS.
                </Text>
                <View style={styles.attendeeRow}>
                    <Image
                        source={{ uri: 'https://i.pravatar.cc/150?img=11' }}
                        style={[styles.avatarMini, { borderColor: COLORS.background }]}
                    />
                    <Image
                        source={{ uri: 'https://i.pravatar.cc/150?img=5' }}
                        style={[styles.avatarMini, { borderColor: COLORS.background, marginLeft: -10 }]}
                    />
                    <Text style={[styles.authorName, { color: COLORS.background, marginLeft: 8 }]}>
                        MARCUS & CHLOE ARE GOING
                    </Text>
                </View>
                <View style={styles.actionRow}>
                    <TouchableOpacity style={styles.joinButton}>
                        <Text style={styles.joinButtonText}>I'M IN</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.declineButton}>
                        <Text style={styles.declineButtonText}>IGNORE</Text>
                    </TouchableOpacity>
                </View>
            </View>
        </View>
    </View>
);

// 2. Delivered Daily Posts — replaces the static newsletter recap
function DailyPostsFeed({
    hasPostedToday,
    router,
    userId,
    token,
}: {
    hasPostedToday: boolean;
    router: any;
    userId: string;
    token: string | undefined;
}) {
    const [posts, setPosts] = useState<DeliveredPost[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function load() {
        setError(null);
        setLoading(true);
        try {
            const [feedRes, ownRes] = await Promise.all([
                fetch(`${API_BASE_URL}/dailypost/feed?user_id=${userId}`, { headers: { Authorization: token } }),
                fetch(`${API_BASE_URL}/dailypost/posts?user_id=${userId}`, { headers: { Authorization: token } }),
            ]);
            const feedData = feedRes.ok ? await feedRes.json() : { items: [] };
            const ownData = ownRes.ok ? await ownRes.json() : { items: [] };

            const today = new Date().toDateString();
            const ownToday: DeliveredPost[] = (ownData.items ?? [])
                .filter((p: any) => new Date(p.created_at).toDateString() === today)
                .map((p: any) => ({ ...p, sender_id: 'you', delivered: true, delivered_at: p.created_at }));

            const combined = [...ownToday, ...(feedData.items ?? [])];
            setPosts(combined);
        } catch {
            setError('Service unavailable');
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        if (hasPostedToday) load();
    }, [hasPostedToday, userId]);

    if (!hasPostedToday) {
        return (
            <View style={styles.blockWrapper}>
                <View
                    style={[
                        styles.darkCard,
                        { backgroundColor: COLORS.offWhite, borderColor: COLORS.offWhite, opacity: 0.15 },
                    ]}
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
        );
    }

    if (loading) {
        return (
            <View style={styles.blockWrapper}>
                <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 40 }} />
            </View>
        );
    }

    if (error) {
        return (
            <View style={styles.blockWrapper}>
                <View style={[styles.darkCard, { padding: 24 }]}>
                    <Text style={[styles.newsletterCategory, { color: COLORS.red }]}>
                        DISPATCH // ERROR
                    </Text>
                    <Text style={[styles.headlineText, { fontSize: 18 }]}>
                        COULD NOT LOAD MORNING POSTS.
                    </Text>
                </View>
            </View>
        );
    }

    if (posts.length === 0) {
        return (
            <View style={styles.blockWrapper}>
                <View style={[styles.darkCard, { padding: 24 }]}>
                    <Text style={styles.newsletterCategory}>DISPATCH // MORNING</Text>
                    <Text style={[styles.headlineText, { fontSize: 20 }]}>
                        NO DISPATCHES YET TODAY.
                    </Text>
                    <Text style={styles.articleBody}>
                        Ask your friends to share their daily post with you.
                    </Text>
                </View>
            </View>
        );
    }

    return (
        <>
            {posts.map((item) => (
                <View key={item.post_id} style={styles.blockWrapper}>
                    <View style={[styles.darkCard, { backgroundColor: COLORS.offWhite }]}>
                        {item.media_url && (
                            <Image source={{ uri: item.media_url }} style={styles.postImage} />
                        )}
                        <View style={styles.postContent}>
                            <Text style={styles.newsletterCategory}>
                                DISPATCH // FROM {item.sender_id === 'you' ? 'YOU' : item.sender_id}
                            </Text>
                            <Text style={[styles.headlineText, { color: COLORS.black, fontSize: 20 }]}>
                                {item.post.toUpperCase()}
                            </Text>
                            {item.events && item.events.length > 0 && (
                                <View style={styles.eventsBlock}>
                                    <Text style={styles.eventsLabel}>EVENTS TODAY</Text>
                                    {item.events.map((ev, idx) => (
                                        <View key={idx} style={styles.eventRow}>
                                            <Ionicons name="flash-outline" size={12} color={COLORS.purple} />
                                            <Text style={styles.eventTitle}>{ev.title.toUpperCase()}</Text>
                                            <Text style={styles.eventTime}>
                                                {new Date(ev.start_time).toLocaleTimeString('en-US', {
                                                    hour: '2-digit',
                                                    minute: '2-digit',
                                                })}
                                            </Text>
                                        </View>
                                    ))}
                                </View>
                            )}
                            <View style={[styles.editorialActions, { borderTopColor: '#DDDDDD' }]}>
                                <Text style={[styles.authorName, { color: COLORS.black }]}>
                                    DELIVERED //
                                    {' '}
                                    {new Date(item.delivered_at).toLocaleDateString('en-US', {
                                        month: 'short',
                                        day: 'numeric',
                                    }).toUpperCase()}
                                </Text>
                            </View>
                        </View>
                    </View>
                </View>
            ))}
        </>
    );
}

// 3. Standard Friend Post (ALWAYS VISIBLE)
const FriendPost = () => {
    const [liked, setLiked] = useState(false);
    return (
        <View style={styles.blockWrapper}>
            <View style={styles.darkCard}>
                <Image
                    source={{ uri: 'https://images.unsplash.com/photo-1550684848-fac1c5b4e853?q=80&w=800' }}
                    style={styles.postImage}
                />
                <View style={styles.postContent}>
                    <View style={styles.bylineRow}>
                        <Image source={{ uri: 'https://i.pravatar.cc/150?img=9' }} style={styles.avatarMini} />
                        <Text style={styles.authorName}>BY SARAH</Text>
                        <Text style={styles.postTime}> // 2 HOURS AGO</Text>
                    </View>
                    <Text style={styles.headlineText}>MORNING READS BEFORE THE STUDIO.</Text>
                    <View style={styles.editorialActions}>
                        <TouchableOpacity onPress={() => setLiked(!liked)} style={styles.actionPill}>
                            <Ionicons
                                name={liked ? 'heart' : 'heart-outline'}
                                size={22}
                                color={liked ? COLORS.red : COLORS.lightText}
                            />
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.actionPill}>
                            <Ionicons name="chatbubble-outline" size={20} color={COLORS.lightText} />
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </View>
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

    const userId = (user as any)?.userId || (user as any)?.sub || '999';

    useFocusEffect(
        useCallback(() => {
            async function checkPostedToday() {
                try {
                    const res = await fetch(`${API_BASE_URL}/dailypost/posts?user_id=${userId}`, { headers: { Authorization: user?.token } });
                    const data = await res.json();
                    const today = new Date().toDateString();
                    const posted = (data.items ?? []).some(
                        (p: any) => new Date(p.created_at).toDateString() === today
                    );
                    setHasPostedToday(posted);
                } catch {
                    // keep as false if service is unavailable
                }
            }
            checkPostedToday();
        }, [userId])
    );

    const onRefresh = () => {
        setRefreshing(true);
        setTimeout(() => setRefreshing(false), 1500);
    };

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

                {/* Pings are urgent, ALWAYS visible */}
                <SpontaneousEvent />

                {/* Morning dispatch: locked until user has posted, then shows delivered daily posts */}
                <DailyPostsFeed
                    hasPostedToday={hasPostedToday}
                    router={router}
                    userId={userId}
                    token={(user as any)?.token}
                />

                {/* Friend posts remain visible */}
                <FriendPost />

                <View style={styles.endOfFeed}>
                    <Text style={styles.endOfFeedText}>END OF DISPATCH.</Text>
                </View>
            </ScrollView>

            {/* FLOATING CONTROL DECK (Always visible so they can actually post) */}
            <View style={styles.floatingDeck}>
                <TouchableOpacity
                    style={styles.deckButtonOutline}
                    onPress={() => router.push('/create-post')}
                    disabled={hasPostedToday}
                >
                    <Ionicons name={hasPostedToday ? 'checkmark-circle' : 'document-text'} size={18} color={hasPostedToday ? COLORS.lightText : COLORS.white} />
                    <Text style={[styles.deckButtonText, hasPostedToday && { color: COLORS.lightText }]}>
                        {hasPostedToday ? 'POSTED TODAY' : 'POST'}
                    </Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={styles.deckButtonSolid}
                    onPress={() => router.push('/create-event')}
                >
                    <Ionicons name="flash" size={18} color={COLORS.background} />
                    <Text style={styles.deckButtonTextSolid}>PING (EVENT)</Text>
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
        borderWidth: 2,
        borderColor: COLORS.purple,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 12,
        marginBottom: 15,
    },
    issueText: { color: COLORS.purple, fontSize: 10, fontWeight: '900', letterSpacing: 2 },
    mainTitle: { fontSize: 56, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: {
        fontSize: 56,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: -2,
        marginTop: -15,
    },
    headerDivider: {
        height: 4,
        backgroundColor: COLORS.white,
        marginTop: 20,
        width: '100%',
        borderRadius: 2,
    },

    blockWrapper: { paddingHorizontal: 16, marginBottom: 30, position: 'relative' },
    darkCard: {
        borderRadius: 24,
        backgroundColor: COLORS.cardDark,
        overflow: 'hidden',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },

    // --- INLINE ANTI-LURKER LOCK ---
    inlineLockOverlay: {
        ...StyleSheet.absoluteFillObject,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 30,
        zIndex: 10,
    },
    inlineLockBox: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 20,
        padding: 24,
        width: '100%',
        alignItems: 'center',
    },
    inlineLockTitle: {
        fontSize: 24,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -0.5,
    },
    inlineLockSubtitle: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1,
        textAlign: 'center',
        lineHeight: 18,
        marginTop: 10,
        marginBottom: 20,
    },
    inlineUnlockButton: {
        backgroundColor: COLORS.purple,
        paddingVertical: 14,
        paddingHorizontal: 20,
        borderRadius: 20,
        width: '100%',
        alignItems: 'center',
    },
    inlineUnlockText: {
        color: COLORS.background,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
    },

    // --- EVENTS BLOCK ---
    eventsBlock: {
        marginTop: 12,
        marginBottom: 12,
        gap: 6,
    },
    eventsLabel: {
        color: COLORS.greyText,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 2,
        marginBottom: 4,
    },
    eventRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    eventTitle: {
        flex: 1,
        color: COLORS.black,
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    eventTime: { color: COLORS.greyText, fontSize: 11, fontWeight: '700', letterSpacing: 1 },

    // --- SHARED COMPONENT STYLES ---
    urgentHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 2,
        borderBottomColor: COLORS.background,
        padding: 16,
    },
    blinkingDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: COLORS.background,
        marginRight: 10,
    },
    urgentHeaderText: { color: COLORS.background, fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
    spontaneousContent: { padding: 24 },
    attendeeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 24 },
    actionRow: { flexDirection: 'row', gap: 12 },
    joinButton: {
        flex: 1,
        backgroundColor: COLORS.background,
        paddingVertical: 16,
        borderRadius: 16,
        alignItems: 'center',
    },
    joinButtonText: { color: COLORS.purple, fontSize: 14, fontWeight: '900', letterSpacing: 1.5 },
    declineButton: {
        flex: 1,
        borderWidth: 2,
        borderColor: COLORS.background,
        paddingVertical: 16,
        borderRadius: 16,
        alignItems: 'center',
    },
    declineButtonText: { color: COLORS.background, fontSize: 14, fontWeight: '900', letterSpacing: 1.5 },

    postImage: {
        width: '100%',
        height: 350,
        resizeMode: 'cover',
        borderBottomWidth: 2,
        borderColor: COLORS.borderColor,
    },
    postContent: { padding: 24 },
    bylineRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
    avatarMini: {
        width: 28,
        height: 28,
        borderRadius: 8,
        marginRight: 10,
        borderWidth: 2,
        borderColor: COLORS.lightText,
    },
    authorName: {
        color: COLORS.white,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1,
        textTransform: 'uppercase',
    },
    postTime: { color: COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 1 },
    headlineText: {
        color: COLORS.white,
        fontSize: 24,
        fontWeight: '900',
        lineHeight: 32,
        letterSpacing: -0.5,
        marginBottom: 20,
        textTransform: 'uppercase',
    },
    newsletterCategory: {
        color: COLORS.greyText,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 2,
        marginBottom: 12,
    },
    articleBody: {
        color: '#333333',
        fontSize: 15,
        fontWeight: '600',
        lineHeight: 24,
        marginBottom: 20,
    },
    editorialActions: {
        flexDirection: 'row',
        borderTopWidth: 2,
        borderTopColor: COLORS.borderColor,
        paddingTop: 16,
        gap: 16,
    },
    actionPill: { flexDirection: 'row', alignItems: 'center', gap: 6 },

    endOfFeed: { alignItems: 'center', paddingVertical: 40, opacity: 0.5 },
    endOfFeedText: { color: COLORS.white, fontSize: 12, fontWeight: '900', letterSpacing: 4 },

    floatingDeck: {
        position: 'absolute',
        bottom: Platform.OS === 'ios' ? 30 : 20,
        left: 20,
        right: 20,
        backgroundColor: 'rgba(17, 17, 17, 0.95)',
        borderRadius: 30,
        flexDirection: 'row',
        padding: 6,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    deckButtonOutline: {
        flex: 1,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 16,
        borderRadius: 24,
        gap: 8,
    },
    deckButtonText: { color: COLORS.white, fontSize: 13, fontWeight: '900', letterSpacing: 1.5 },
    deckButtonSolid: {
        flex: 1,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 16,
        backgroundColor: COLORS.purple,
        borderRadius: 24,
        gap: 8,
    },
    deckButtonTextSolid: { color: COLORS.background, fontSize: 13, fontWeight: '900', letterSpacing: 1.5 },
});
