import React, { useEffect, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Image,
    ScrollView,
    RefreshControl,
    ActivityIndicator,
    Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { authenticatedFetch } from '@/utils/apiClient';
import { BubbleColors } from '@/constants/theme';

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
    const { showToast } = useToast();

    const [posts, setPosts] = useState<DailyPost[]>([]);
    const [loading, setLoading] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [deletingAccount, setDeletingAccount] = useState(false);
    const [profileData, setProfileData] = useState<any>(null);
    const [profileLoading, setProfileLoading] = useState(false);

    const userId = user?.user_id || '999';
    const avatarUri = profileData?.profile_picture_url || user?.profile_picture_url || 'https://i.pravatar.cc/150?img=11';
    const displayName = profileData?.first_name && profileData?.last_name 
        ? `${profileData.first_name} ${profileData.last_name}` 
        : user?.first_name && user?.last_name 
        ? `${user.first_name} ${user.last_name}`
        : 'BUBBLE USER';
    const displayEmail = profileData?.email || user?.email || 'USER@BUBBLE.COM';

    async function fetchProfile() {
        if (!user?.user_id || !user?.token) {
            console.log('[FRONTEND: Profile] User data not available, skipping profile fetch');
            return;
        }
        
        setProfileLoading(true);
        try {
            console.log('[FRONTEND: Profile] Fetching profile for user:', user.user_id);
            const data = await authenticatedFetch(
                `/user/profile?user_id=${user.user_id}`,
                user.token
            );
            console.log('[FRONTEND: Profile] ✓ Profile fetched:', data);
            setProfileData(data);
        } catch (e: any) {
            console.error('[FRONTEND: Profile] Failed to fetch profile:', e.message);
        } finally {
            setProfileLoading(false);
        }
    }

    async function fetchPosts() {
        setError(null);
        try {
            if (!user?.token) {
                setError('User authentication data not available');
                return;
            }
            
            const data = await authenticatedFetch(
                `/dailypost/posts?user_id=${userId}`,
                user.token
            );
            
            const sorted = (data.items as DailyPost[]).sort(
                (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );
            setPosts(sorted);
        } catch (e: any) {
            console.error('[FRONTEND: Profile] Failed to load posts:', e.message);
            setError('Could not load posts. Is the dailypost service running?');
        }
    }

    useEffect(() => {
        setLoading(true);
        Promise.all([
            fetchProfile(),
            fetchPosts()
        ]).finally(() => setLoading(false));
    }, [user?.user_id]);

    async function onRefresh() {
        setRefreshing(true);
        await Promise.all([
            fetchProfile(),
            fetchPosts()
        ]);
        setRefreshing(false);
    }

    const handleEditProfile = () => {
        router.push('/edit-profile');
    };

    const handleLogout = async () => {
        try {
            await signOut();
            router.replace('/login');
        } catch (err) {
            console.error('Error signing out:', err);
        }
    };

    const handleDeleteAccount = () => {
        Alert.alert(
            'DELETE ACCOUNT',
            'Are you absolutely sure? This action cannot be undone and all your data will be permanently deleted.',
            [
                { text: 'CANCEL', onPress: () => {}, style: 'cancel' },
                {
                    text: 'DELETE FOREVER',
                    onPress: confirmDeleteAccount,
                    style: 'destructive',
                },
            ],
            { cancelable: false }
        );
    };

    const confirmDeleteAccount = async () => {
        if (!user?.user_id || !user?.token) {
            showToast('User authentication data not available', 'error');
            return;
        }

        setDeletingAccount(true);
        try {
            console.log('[FRONTEND: Profile] Deleting account for user:', user.user_id);
            
            await authenticatedFetch(
                `/user/profile?user_id=${user.user_id}`,
                user.token,
                {
                    method: 'DELETE',
                }
            );

            console.log('[FRONTEND: Profile] ✓ Account deleted successfully');
            showToast('Account deleted. Goodbye!', 'success');

            // Sign out and redirect to login
            await signOut();
            setTimeout(() => {
                router.replace('/welcome');
            }, 1000);
        } catch (error: any) {
            console.error('[FRONTEND: Profile] Account deletion error:', error.message);
            showToast(error.message || 'Failed to delete account', 'error');
        } finally {
            setDeletingAccount(false);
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
                <View style={styles.avatarContainer}>
                    <Image source={{ uri: avatarUri }} style={styles.avatar} />
                    <TouchableOpacity style={styles.editButton} onPress={handleEditProfile}>
                        <Ionicons name="pencil" size={16} color={COLORS.white} />
                    </TouchableOpacity>
                </View>
                <Text style={styles.name}>{displayName}</Text>
                <Text style={styles.email}>{displayEmail}</Text>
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
                    <Text style={styles.dataValue}>
                        {profileData?.account_type?.replace('_', ' ') || 'NORMAL USER'}
                    </Text>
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

            {/* ---- DELETE ACCOUNT ---- */}
            <TouchableOpacity 
                style={[styles.deleteButton, deletingAccount && { opacity: 0.5 }]} 
                onPress={handleDeleteAccount}
                disabled={deletingAccount}
            >
                {deletingAccount ? (
                    <ActivityIndicator color={COLORS.red} size="small" />
                ) : (
                    <>
                        <Ionicons name="trash-bin" size={16} color={COLORS.red} style={{ marginRight: 8 }} />
                        <Text style={styles.deleteButtonText}>DELETE ACCOUNT</Text>
                    </>
                )}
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
    avatarContainer: {
        position: 'relative',
        marginBottom: 20,
    },
    avatar: {
        width: 100,
        height: 100,
        borderRadius: 28,
        borderWidth: 2,
        borderColor: COLORS.purple,
        backgroundColor: COLORS.cardDark,
    },
    editButton: {
        position: 'absolute',
        bottom: 0,
        right: 0,
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: COLORS.purple,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: COLORS.cardDark,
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
    deleteButton: {
        borderRadius: 30,
        paddingVertical: 16,
        paddingHorizontal: 20,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: COLORS.red,
        backgroundColor: 'rgba(229, 57, 53, 0.15)',
        marginTop: 12,
        flexDirection: 'row',
    },
    deleteButtonText: {
        color: COLORS.red,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 2,
    },
});
