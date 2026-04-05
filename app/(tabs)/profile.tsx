import { useEffect, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Image,
    ScrollView,
    RefreshControl,
    ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/app/context/AuthContext';
import { BubbleColors } from '@/constants/theme';
import { getApiBaseUrl } from '@/constants/apiUrl';

const COLORS = {
    background: BubbleColors.background || '#000000',
    cardDark: BubbleColors.surface || '#111111',
    purple: BubbleColors.primary || '#8B2CFF',
    white: BubbleColors.text || '#FFFFFF',
    greyText: BubbleColors.textSecondary || '#444444',
    lightText: '#A0A0A0',
    borderColor: BubbleColors.border || '#333333',
    red: BubbleColors.danger || '#E53935',
};

const API_BASE_URL = getApiBaseUrl();

interface DailyPostEvent {
    event_id: string;
    title: string;
    description?: string;
    start_time: string;
    scope?: string;
}

interface DailyPost {
    post_id: string;
    user_id: string;
    post: string;
    media_url?: string;
    media_type?: string;
    events: DailyPostEvent[];
    created_at: string;
}

function formatRelativeTime(isoDate: string): string {
    const diff = Date.now() - new Date(isoDate).getTime();
    const hours = Math.floor(diff / 3_600_000);
    if (hours < 1) return 'JUST NOW';
    if (hours < 24) return `${hours}H AGO`;
    const days = Math.floor(hours / 24);
    return `${days}D AGO`;
}

function PostCard({ item }: { item: DailyPost }) {
    return (
        <View style={styles.postCard}>
            {item.media_url && (
                <Image source={{ uri: item.media_url }} style={styles.postImage} />
            )}
            <View style={styles.postBody}>
                <Text style={styles.postTimestamp}>{formatRelativeTime(item.created_at)}</Text>
                <Text style={styles.postCaption}>{item.post}</Text>
                {item.events.length > 0 && (
                    <View style={styles.eventsSection}>
                        <Text style={styles.eventsLabel}>EVENTS TODAY</Text>
                        {item.events.map((ev, idx) => (
                            <View key={idx} style={styles.eventRow}>
                                <Ionicons name="flash-outline" size={12} color={COLORS.purple} />
                                <Text style={styles.eventTitle}>{ev.title}</Text>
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
            </View>
        </View>
    );
}

export default function ProfileScreen() {
    const router = useRouter();
    const { user, signOut } = useAuth();

    const [posts, setPosts] = useState<DailyPost[]>([]);
    const [loading, setLoading] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const userId = (user as any)?.userId || (user as any)?.sub || '999';
    const avatarUri = (user as any)?.avatar || 'https://i.pravatar.cc/150?img=11';

    async function fetchPosts() {
        setError(null);
        try {
            const res = await fetch(`${API_BASE_URL}/dailypost/posts?user_id=${userId}`, { headers: { Authorization: (user as any)?.token } });
            if (!res.ok) throw new Error(`Status ${res.status}`);
            const data = await res.json();
            const sorted = (data.items as DailyPost[]).sort(
                (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );
            setPosts(sorted);
        } catch (e: any) {
            setError('Could not load posts. Is the dailypost service running?');
        }
    }

    useEffect(() => {
        setLoading(true);
        fetchPosts().finally(() => setLoading(false));
    }, [userId]);

    async function onRefresh() {
        setRefreshing(true);
        await fetchPosts();
        setRefreshing(false);
    }

    const handleLogout = async () => {
        try {
            await signOut();
            router.replace('/login');
        } catch (err) {
            console.error('Error signing out:', err);
        }
    };

    return (
        <ScrollView
            style={styles.container}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.purple} />
            }
        >
            {/* ---- PROFILE HEADER ---- */}
            <View style={styles.profileHeader}>
                <Image source={{ uri: avatarUri }} style={styles.avatar} />
                <Text style={styles.name}>{(user as any)?.name || 'BUBBLE USER'}</Text>
                <Text style={styles.email}>{(user as any)?.email || 'USER@BUBBLE.COM'}</Text>
                <View style={styles.statusPill}>
                    <Text style={styles.statusText}>STATUS // ACTIVE</Text>
                </View>
            </View>

            {/* ---- SYSTEM DATA ---- */}
            <View style={styles.dataSection}>
                <View style={styles.dataRow}>
                    <Text style={styles.dataLabel}>SYSTEM ID</Text>
                    <Text style={styles.dataValue}>#{userId}</Text>
                </View>
                <View style={styles.dataRow}>
                    <Text style={styles.dataLabel}>NETWORK ROLE</Text>
                    <Text style={styles.dataValue}>STANDARD USER</Text>
                </View>
            </View>

            {/* ---- DAILY POSTS ---- */}
            <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>DAILY POSTS</Text>
                <Text style={styles.sectionCount}>{posts.length} DISPATCHES</Text>
            </View>

            {loading && (
                <ActivityIndicator color={COLORS.purple} style={{ marginVertical: 20 }} />
            )}

            {error && (
                <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{error}</Text>
                </View>
            )}

            {!loading && !error && posts.length === 0 && (
                <View style={styles.emptyBox}>
                    <Ionicons name="document-text-outline" size={32} color={COLORS.lightText} />
                    <Text style={styles.emptyText}>NO POSTS YET.</Text>
                    <Text style={styles.emptySubtext}>YOUR DAILY DISPATCHES WILL APPEAR HERE.</Text>
                </View>
            )}

            {posts.map((item: DailyPost) => (
                <PostCard key={item.post_id} item={item} />
            ))}

            {/* ---- LOGOUT ---- */}
            <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
                <Text style={styles.logoutText}>TERMINATE SESSION</Text>
            </TouchableOpacity>

            <View style={{ height: 40 }} />
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.background },
    scrollContent: { paddingHorizontal: 20, paddingTop: 40, paddingBottom: 40 },

    profileHeader: {
        flexDirection: 'column',
        alignItems: 'flex-start',
        marginBottom: 32,
    },
    avatar: {
        width: 100,
        height: 100,
        borderRadius: 28,
        borderWidth: 2,
        borderColor: COLORS.purple,
        marginBottom: 20,
        backgroundColor: COLORS.cardDark,
    },
    name: {
        fontSize: 40,
        fontWeight: '900',
        color: COLORS.white,
        marginBottom: 5,
        letterSpacing: -1.5,
        textTransform: 'uppercase',
    },
    email: {
        fontSize: 14,
        color: COLORS.lightText,
        fontWeight: '800',
        letterSpacing: 1.5,
        textTransform: 'uppercase',
        marginBottom: 16,
    },
    statusPill: {
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 16,
    },
    statusText: {
        color: COLORS.purple,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1.5,
    },

    dataSection: {
        borderTopWidth: 2,
        borderBottomWidth: 2,
        borderColor: COLORS.borderColor,
        paddingVertical: 20,
        marginBottom: 32,
    },
    dataRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 10,
    },
    dataLabel: { color: COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
    dataValue: { color: COLORS.white, fontSize: 14, fontWeight: '800', letterSpacing: 0.5 },

    sectionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 16,
    },
    sectionTitle: {
        color: COLORS.white,
        fontSize: 20,
        fontWeight: '900',
        letterSpacing: -0.5,
    },
    sectionCount: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1.5,
    },

    errorBox: {
        borderWidth: 2,
        borderColor: COLORS.red,
        borderRadius: 12,
        padding: 16,
        marginBottom: 16,
    },
    errorText: { color: COLORS.red, fontSize: 12, fontWeight: '800', letterSpacing: 0.5 },

    emptyBox: {
        alignItems: 'center',
        paddingVertical: 40,
        gap: 12,
    },
    emptyText: { color: COLORS.white, fontSize: 16, fontWeight: '900', letterSpacing: 1 },
    emptySubtext: { color: COLORS.lightText, fontSize: 11, fontWeight: '800', letterSpacing: 1, textAlign: 'center' },

    postCard: {
        borderRadius: 20,
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        marginBottom: 16,
        overflow: 'hidden',
    },
    postImage: {
        width: '100%',
        height: 220,
        resizeMode: 'cover',
        borderBottomWidth: 2,
        borderColor: COLORS.borderColor,
    },
    postBody: { padding: 20 },
    postTimestamp: {
        color: COLORS.purple,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 2,
        marginBottom: 8,
    },
    postCaption: {
        color: COLORS.white,
        fontSize: 16,
        fontWeight: '700',
        lineHeight: 24,
        marginBottom: 16,
    },

    eventsSection: {
        borderTopWidth: 1,
        borderTopColor: COLORS.borderColor,
        paddingTop: 12,
        gap: 8,
    },
    eventsLabel: {
        color: COLORS.lightText,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 2,
        marginBottom: 4,
    },
    eventRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    eventTitle: {
        flex: 1,
        color: COLORS.white,
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 0.5,
        textTransform: 'uppercase',
    },
    eventTime: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 1,
    },

    logoutButton: {
        borderRadius: 30,
        paddingVertical: 20,
        alignItems: 'center',
        borderWidth: 2,
        borderColor: COLORS.red,
        backgroundColor: 'rgba(229, 57, 53, 0.1)',
        marginTop: 8,
    },
    logoutText: {
        color: COLORS.red,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 2,
    },
});
