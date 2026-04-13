import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    TouchableOpacity,
    ActivityIndicator,
    Image,
    Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { authenticatedFetch } from '@/utils/apiClient';
import { Ionicons } from '@expo/vector-icons';

const COLORS = {
    background: '#000000',
    surface: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    error: '#EF4444',
};

interface Friend {
    user_id: string;
    username: string;
    first_name: string;
    last_name: string;
    profile_picture_url?: string;
}

export default function FriendsScreen() {
    const { user } = useAuth();
    const { showToast } = useToast();

    const [activeTab, setActiveTab] = useState<'friends' | 'requests'>('friends');
    const [friends, setFriends] = useState<Friend[]>([]);
    const [pendingRequests, setPendingRequests] = useState<Friend[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [removingId, setRemovingId] = useState<string | null>(null);
    const [actingOnId, setActingOnId] = useState<string | null>(null);

    useEffect(() => {
        if (!user || !user.user_id) return;
        if (activeTab === 'friends') {
            loadFriends();
        } else {
            loadPendingRequests();
        }
    }, [user, activeTab]);

    const loadFriends = async () => {
        setIsLoading(true);
        try {
            console.log('[FRONTEND: Friends] Loading friends for user:', user?.user_id);

            if (!user?.user_id || !user?.token) {
                throw new Error('User authentication data not available');
            }

            console.log('[FRONTEND: Friends] Calling centralized API client');
            const data = await authenticatedFetch(
                `/social/enriched-friends?user_id=${user.user_id}`,
                user.token
            );

            console.log('[FRONTEND: Friends] Fetched friends:', data.friends);
            setFriends(data.friends || []);
        } catch (error: any) {
            console.error('[FRONTEND: Friends] Load error:', error.message);
            showToast('Failed to load friends', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const loadPendingRequests = async () => {
        setIsLoading(true);
        try {
            console.log('[FRONTEND: Friends] Loading pending requests for user:', user?.user_id);

            if (!user?.user_id || !user?.token) {
                throw new Error('User authentication data not available');
            }

            const data = await authenticatedFetch(
                `/social/pending-requests?user_id=${user.user_id}`,
                user.token
            );

            console.log('[FRONTEND: Friends] Fetched pending requests:', data.pending_requests);
            setPendingRequests(data.pending_requests || []);
        } catch (error: any) {
            console.error('[FRONTEND: Friends] Load pending error:', error.message);
            showToast('Failed to load pending requests', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleAcceptRequest = async (requester: Friend) => {
        if (!user?.user_id || !user?.token) return;

        setActingOnId(requester.user_id);
        try {
            console.log('[FRONTEND: Friends] Accepting request from:', requester.user_id);

            await authenticatedFetch(
                `/social/accept`,
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        user_id: user.user_id,
                        friend_id: requester.user_id,
                    }),
                }
            );

            // Remove from pending requests
            setPendingRequests((prev) => prev.filter((r) => r.user_id !== requester.user_id));
            showToast(`${requester.first_name || requester.username} is now a friend!`, 'success');
            console.log('[FRONTEND: Friends] ✓ Request accepted successfully');
        } catch (error: any) {
            console.error('[FRONTEND: Friends] Accept error:', error.message);
            showToast('Failed to accept request', 'error');
        } finally {
            setActingOnId(null);
        }
    };

    const handleRejectRequest = (requester: Friend) => {
        Alert.alert(
            'Reject Request',
            `Reject friend request from ${requester.first_name || requester.username}?`,
            [
                { text: 'Cancel', onPress: () => {}, style: 'cancel' },
                {
                    text: 'Reject',
                    onPress: async () => {
                        await confirmRejectRequest(requester);
                    },
                    style: 'destructive',
                },
            ],
            { cancelable: true }
        );
    };

    const confirmRejectRequest = async (requester: Friend) => {
        if (!user?.user_id || !user?.token) return;

        setActingOnId(requester.user_id);
        try {
            console.log('[FRONTEND: Friends] Rejecting request from:', requester.user_id);

            await authenticatedFetch(
                `/social/reject`,
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        user_id: user.user_id,
                        friend_id: requester.user_id,
                    }),
                }
            );

            // Remove from pending requests
            setPendingRequests((prev) => prev.filter((r) => r.user_id !== requester.user_id));
            showToast(`Request from ${requester.first_name || requester.username} rejected`, 'success');
            console.log('[FRONTEND: Friends] ✓ Request rejected successfully');
        } catch (error: any) {
            console.error('[FRONTEND: Friends] Reject error:', error.message);
            showToast('Failed to reject request', 'error');
        } finally {
            setActingOnId(null);
        }
    }

    const renderPendingRequestCard = ({ item: requester }: { item: Friend }) => {
        const isActing = actingOnId === requester.user_id;
        const displayName = requester.first_name || requester.username || 'User';

        return (
            <View style={styles.requestCard}>
                <View style={styles.friendInfo}>
                    {requester.profile_picture_url ? (
                        <Image
                            source={{ uri: requester.profile_picture_url }}
                            style={styles.avatar}
                        />
                    ) : (
                        <View style={[styles.avatar, styles.avatarPlaceholder]}>
                            <Ionicons name="person" size={24} color={COLORS.white} />
                        </View>
                    )}
                    <View style={styles.textContainer}>
                        <Text style={styles.nameText}>{displayName}</Text>
                        <Text style={styles.usernameText}>@{requester.username}</Text>
                    </View>
                </View>

                <View style={styles.requestActions}>
                    <TouchableOpacity
                        style={[styles.acceptButton, isActing && styles.actionDisabled]}
                        onPress={() => handleAcceptRequest(requester)}
                        disabled={isActing}
                    >
                        {isActing ? (
                            <ActivityIndicator color={COLORS.white} size="small" />
                        ) : (
                            <Ionicons name="checkmark" size={18} color={COLORS.white} />
                        )}
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.rejectButton, isActing && styles.actionDisabled]}
                        onPress={() => handleRejectRequest(requester)}
                        disabled={isActing}
                    >
                        {isActing ? (
                            <ActivityIndicator color={COLORS.error} size="small" />
                        ) : (
                            <Ionicons name="close" size={18} color={COLORS.error} />
                        )}
                    </TouchableOpacity>
                </View>
            </View>
        );
    };

    const handleRemoveFriend = async (friend: Friend) => {
        Alert.alert(
            'Remove Friend',
            `Remove ${friend.first_name || friend.username} from your friends?`,
            [
                { text: 'Cancel', onPress: () => {}, style: 'cancel' },
                {
                    text: 'Remove',
                    onPress: async () => {
                        await confirmRemoveFriend(friend);
                    },
                    style: 'destructive',
                },
            ],
            { cancelable: true }
        );
    };

    const confirmRemoveFriend = async (friend: Friend) => {
        if (!user?.user_id || !user?.token) return;

        setRemovingId(friend.user_id);
        try {
            console.log('[FRONTEND: Friends] Removing friend:', friend.user_id);

            await authenticatedFetch(
                `/social/friendship`,
                user.token,
                {
                    method: 'DELETE',
                    body: JSON.stringify({
                        user_id: user.user_id,
                        friend_id: friend.user_id,
                    }),
                }
            );

            // Remove from local state
            setFriends((prev) => prev.filter((f) => f.user_id !== friend.user_id));
            showToast(`${friend.first_name || friend.username} removed from friends`, 'success');
            console.log('[FRONTEND: Friends] ✓ Friend removed successfully');
        } catch (error: any) {
            console.error('[FRONTEND: Friends] Delete error:', error.message);
            showToast('Failed to remove friend', 'error');
        } finally {
            setRemovingId(null);
        }
    };

    const renderFriendCard = ({ item: friend }: { item: Friend }) => {
        const isRemoving = removingId === friend.user_id;
        const displayName = friend.first_name || friend.username || 'User';

        return (
            <View style={styles.friendCard}>
                <View style={styles.friendInfo}>
                    {friend.profile_picture_url ? (
                        <Image
                            source={{ uri: friend.profile_picture_url }}
                            style={styles.avatar}
                        />
                    ) : (
                        <View style={[styles.avatar, styles.avatarPlaceholder]}>
                            <Ionicons name="person" size={24} color={COLORS.white} />
                        </View>
                    )}
                    <View style={styles.textContainer}>
                        <Text style={styles.nameText}>{displayName}</Text>
                        <Text style={styles.usernameText}>@{friend.username}</Text>
                    </View>
                </View>

                <TouchableOpacity
                    style={[styles.removeButton, isRemoving && styles.removeButtonLoading]}
                    onPress={() => handleRemoveFriend(friend)}
                    disabled={isRemoving}
                >
                    {isRemoving ? (
                        <ActivityIndicator size="small" color={COLORS.error} />
                    ) : (
                        <Ionicons name="trash-outline" size={18} color={COLORS.error} />
                    )}
                </TouchableOpacity>
            </View>
        );
    };

    const renderEmptyState = () => (
        <View style={styles.emptyContainer}>
            <Ionicons name="people-outline" size={64} color={COLORS.greyText} />
            <Text style={styles.emptyTitle}>No Friends Yet</Text>
            <Text style={styles.emptySubtitle}>
                Start adding friends to build your circle
            </Text>
        </View>
    );

    return (
        <SafeAreaView style={styles.container}>
            {/* TAB TOGGLE */}
            <View style={styles.tabContainer}>
                <TouchableOpacity
                    style={[
                        styles.tab,
                        activeTab === 'friends' && styles.tabActive,
                    ]}
                    onPress={() => setActiveTab('friends')}
                >
                    <Text style={[
                        styles.tabText,
                        activeTab === 'friends' && styles.tabTextActive,
                    ]}>
                        FRIENDS
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[
                        styles.tab,
                        activeTab === 'requests' && styles.tabActive,
                    ]}
                    onPress={() => setActiveTab('requests')}
                >
                    <Text style={[
                        styles.tabText,
                        activeTab === 'requests' && styles.tabTextActive,
                    ]}>
                        REQUESTS
                    </Text>
                </TouchableOpacity>
            </View>

            {isLoading ? (
                <View style={styles.centerContainer}>
                    <ActivityIndicator size="large" color={COLORS.purple} />
                </View>
            ) : activeTab === 'friends' ? (
                <>
                    {friends.length === 0 ? (
                        <View style={styles.emptyContainer}>
                            <Ionicons name="people-outline" size={48} color={COLORS.lightText} />
                            <Text style={styles.emptyTitle}>No Friends Yet</Text>
                            <Text style={styles.emptyText}>Find and add friends to get started</Text>
                        </View>
                    ) : (
                        <FlatList
                            data={friends}
                            keyExtractor={(item) => item.user_id}
                            renderItem={renderFriendCard}
                            contentContainerStyle={styles.listContent}
                        />
                    )}
                </>
            ) : (
                <>
                    {pendingRequests.length === 0 ? (
                        <View style={styles.emptyContainer}>
                            <Ionicons name="mail-outline" size={48} color={COLORS.lightText} />
                            <Text style={styles.emptyTitle}>No Pending Requests</Text>
                            <Text style={styles.emptyText}>You're all caught up!</Text>
                        </View>
                    ) : (
                        <FlatList
                            data={pendingRequests}
                            keyExtractor={(item) => item.user_id}
                            renderItem={renderPendingRequestCard}
                            contentContainerStyle={styles.listContent}
                        />
                    )}
                </>
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 24,
    },
    emptyTitle: {
        fontSize: 20,
        fontWeight: '900',
        color: COLORS.white,
        marginTop: 16,
        marginBottom: 8,
    },
    emptyText: {
        fontSize: 14,
        color: COLORS.lightText,
        textAlign: 'center',
    },

    /* TAB TOGGLE */
    tabContainer: {
        flexDirection: 'row',
        borderBottomWidth: 2,
        borderBottomColor: COLORS.borderColor,
        paddingHorizontal: 16,
    },
    tab: {
        flex: 1,
        paddingVertical: 16,
        alignItems: 'center',
        borderBottomWidth: 3,
        borderBottomColor: 'transparent',
    },
    tabActive: {
        borderBottomColor: COLORS.purple,
    },
    tabText: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 1,
    },
    tabTextActive: {
        color: COLORS.purple,
    },

    headerContainer: {
        paddingHorizontal: 16,
        paddingVertical: 20,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
    },
    headerTitle: {
        fontSize: 32,
        fontWeight: '900',
        color: COLORS.white,
        marginBottom: 4,
    },
    headerSubtitle: {
        fontSize: 14,
        color: COLORS.lightText,
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        marginTop: 12,
        color: COLORS.lightText,
        fontSize: 14,
    },
    listContent: {
        paddingHorizontal: 16,
        paddingVertical: 12,
        flexGrow: 1,
    },
    friendCard: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: COLORS.surface,
        borderRadius: 12,
        padding: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
    },
    friendInfo: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
    },
    avatar: {
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: COLORS.purple,
        marginRight: 12,
    },
    avatarPlaceholder: {
        justifyContent: 'center',
        alignItems: 'center',
    },
    textContainer: {
        flex: 1,
    },
    nameText: {
        fontSize: 16,
        fontWeight: '600',
        color: COLORS.white,
        marginBottom: 2,
    },
    usernameText: {
        fontSize: 12,
        color: COLORS.lightText,
    },
    requestCard: {
        borderRadius: 16,
        backgroundColor: COLORS.surface,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        marginBottom: 12,
        paddingHorizontal: 16,
        paddingVertical: 12,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    requestActions: {
        flexDirection: 'row',
        gap: 8,
    },
    acceptButton: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: COLORS.purple,
        justifyContent: 'center',
        alignItems: 'center',
    },
    rejectButton: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: 'rgba(239, 68, 68, 0.2)',
        borderWidth: 2,
        borderColor: COLORS.error,
        justifyContent: 'center',
        alignItems: 'center',
    },
    actionDisabled: {
        opacity: 0.5,
    },
    removeButton: {
        padding: 8,
        borderRadius: 8,
        backgroundColor: 'rgba(239, 68, 68, 0.1)',
        marginLeft: 12,
    },
    removeButtonLoading: {
        opacity: 0.6,
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 32,
    },
    emptyTitle: {
        fontSize: 18,
        fontWeight: '600',
        color: COLORS.white,
        marginTop: 16,
        textAlign: 'center',
    },
    emptySubtitle: {
        fontSize: 14,
        color: COLORS.lightText,
        marginTop: 8,
        textAlign: 'center',
    },
});
