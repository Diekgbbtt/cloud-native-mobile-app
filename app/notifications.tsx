import { useState, useCallback } from 'react';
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
import { authenticatedFetch } from '@/utils/apiClient';

// ─── Types ────────────────────────────────────────────────────────────────────

interface PendingRequest {
    user_id: string;
    username?: string;
    first_name?: string;
    last_name?: string;
    profile_picture_url?: string;
}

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

// ─── Request Card ─────────────────────────────────────────────────────────────

interface RequestCardProps {
    item: PendingRequest;
    currentUserId: string;
    token: string;
    onResolved: (userId: string) => void;
}

function RequestCard({ item, currentUserId, token, onResolved }: RequestCardProps) {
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
                style={styles.cardLeft}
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
                <View style={styles.nameBlock}>
                    <Text style={styles.displayName} numberOfLines={1}>{displayName}</Text>
                    {item.username && (
                        <Text style={styles.username} numberOfLines={1}>@{item.username}</Text>
                    )}
                    <Text style={styles.subText}>sent you a friend request</Text>
                </View>
            </TouchableOpacity>

            <View style={styles.actions}>
                <TouchableOpacity
                    style={[styles.btn, styles.acceptBtn]}
                    onPress={handleAccept}
                    disabled={loading !== null}
                >
                    {loading === 'accept' ? (
                        <ActivityIndicator size="small" color={C.white} />
                    ) : (
                        <Text style={styles.acceptBtnText}>Accept</Text>
                    )}
                </TouchableOpacity>
                <TouchableOpacity
                    style={[styles.btn, styles.rejectBtn]}
                    onPress={handleReject}
                    disabled={loading !== null}
                >
                    {loading === 'reject' ? (
                        <ActivityIndicator size="small" color={C.grey} />
                    ) : (
                        <Text style={styles.rejectBtnText}>Decline</Text>
                    )}
                </TouchableOpacity>
            </View>
        </View>
    );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function NotificationsScreen() {
    const router = useRouter();
    const { user } = useAuth();
    const currentUserId: string = (user as any)?.user_id ?? '';
    const token: string = (user as any)?.token ?? (user as any)?.accessToken ?? '';

    const [requests, setRequests] = useState<PendingRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const fetchRequests = useCallback(async () => {
        if (!currentUserId || !token) return;
        try {
            const data = await authenticatedFetch(
                `/social/pending-requests?user_id=${currentUserId}`,
                token,
            );
            setRequests(data.pending_requests ?? []);
        } catch (err: any) {
            console.warn('[Notifications] fetch failed:', err.message);
        }
    }, [currentUserId, token]);

    // Reload every time the screen is focused
    useFocusEffect(
        useCallback(() => {
            setLoading(true);
            fetchRequests().finally(() => setLoading(false));
        }, [fetchRequests])
    );

    const handleRefresh = async () => {
        setRefreshing(true);
        await fetchRequests();
        setRefreshing(false);
    };

    const handleResolved = (userId: string) => {
        setRequests(prev => prev.filter(r => r.user_id !== userId));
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
            ) : requests.length === 0 ? (
                <View style={styles.center}>
                    <Ionicons name="notifications-off-outline" size={48} color={C.border} />
                    <Text style={styles.emptyTitle}>All caught up</Text>
                    <Text style={styles.emptySubtext}>No pending friend requests</Text>
                </View>
            ) : (
                <FlatList
                    data={requests}
                    keyExtractor={item => item.user_id}
                    contentContainerStyle={styles.list}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={handleRefresh}
                            tintColor={C.purple}
                        />
                    }
                    ListHeaderComponent={
                        <Text style={styles.sectionLabel}>
                            Friend Requests · {requests.length}
                        </Text>
                    }
                    renderItem={({ item }) => (
                        <RequestCard
                            item={item}
                            currentUserId={currentUserId}
                            token={token}
                            onResolved={handleResolved}
                        />
                    )}
                />
            )}
        </SafeAreaView>
    );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: C.bg,
    },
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
    headerTitle: {
        color: C.white,
        fontSize: 17,
        fontWeight: '700',
    },
    list: {
        padding: 16,
        gap: 12,
    },
    center: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sectionLabel: {
        color: C.grey,
        fontSize: 12,
        fontWeight: '600',
        letterSpacing: 0.5,
        textTransform: 'uppercase',
        marginBottom: 12,
    },
    card: {
        backgroundColor: C.surface,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: C.border,
        padding: 14,
        gap: 12,
        marginBottom: 12,
    },
    cardLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    avatar: {
        width: 48,
        height: 48,
        borderRadius: 24,
    },
    avatarFallback: {
        backgroundColor: C.border,
        alignItems: 'center',
        justifyContent: 'center',
    },
    nameBlock: {
        flex: 1,
    },
    displayName: {
        color: C.white,
        fontSize: 15,
        fontWeight: '700',
    },
    username: {
        color: C.grey,
        fontSize: 13,
        marginTop: 1,
    },
    subText: {
        color: C.grey,
        fontSize: 12,
        marginTop: 3,
    },
    actions: {
        flexDirection: 'row',
        gap: 10,
    },
    btn: {
        flex: 1,
        height: 38,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    acceptBtn: {
        backgroundColor: C.purple,
    },
    acceptBtnText: {
        color: C.white,
        fontWeight: '700',
        fontSize: 14,
    },
    rejectBtn: {
        backgroundColor: C.surface,
        borderWidth: 1,
        borderColor: C.border,
    },
    rejectBtnText: {
        color: C.grey,
        fontWeight: '600',
        fontSize: 14,
    },
    emptyTitle: {
        color: C.white,
        fontSize: 18,
        fontWeight: '700',
    },
    emptySubtext: {
        color: C.grey,
        fontSize: 14,
    },
});
