import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ActivityIndicator,
    Image,
    Alert,
    SafeAreaView,
    ScrollView,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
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

interface PublicProfile {
    user_id: string;
    username: string;
    first_name: string;
    last_name: string;
    profile_picture_url?: string;
    created_at?: string;
}

type FriendshipStatus = 'NONE' | 'FRIENDS' | 'PENDING_SENT' | 'PENDING_RECEIVED';

export default function PublicProfileScreen() {
    const { id } = useLocalSearchParams();
    const { user } = useAuth();
    const { showToast } = useToast();
    const router = useRouter();

    const [profile, setProfile] = useState<PublicProfile | null>(null);
    const [friendStatus, setFriendStatus] = useState<FriendshipStatus>('NONE');
    const [isLoading, setIsLoading] = useState(true);
    const [isActionLoading, setIsActionLoading] = useState(false);

    const targetUserId = Array.isArray(id) ? id[0] : id;
    const isOwnProfile = user?.user_id === targetUserId && !!user?.user_id;

    useEffect(() => {
        loadProfileData();
    }, [targetUserId]);

    const loadProfileData = async () => {
        setIsLoading(true);
        try {
            console.log('[FRONTEND: Profile] Loading profile for user:', targetUserId);

            if (!user?.user_id || !user?.token) {
                throw new Error('User authentication data not available');
            }

            // Fetch public profile
            console.log('[FRONTEND: Profile] Fetching profile from API');
            const profileData = await authenticatedFetch(
                `/user/profile?user_id=${targetUserId}`,
                user.token
            );

            console.log('[FRONTEND: Profile] Profile data:', JSON.stringify(profileData, null, 2));
            setProfile(profileData);

            // Fetch friendship status (only if viewing someone else's profile)
            if (!isOwnProfile && user?.user_id && targetUserId) {
                try {
                    console.log('[FRONTEND: Profile] Fetching friendship status');
                    const statusData = await authenticatedFetch(
                        `/social/status?user_id=${user.user_id}&other_user_id=${targetUserId}`,
                        user.token
                    );

                    console.log('[FRONTEND: Profile] Friendship status:', statusData);
                    const status = (statusData.status || 'NONE') as FriendshipStatus;
                    setFriendStatus(status);
                    console.log('[FRONTEND: Profile] ✓ Status set to:', status);
                } catch (statusError: any) {
                    console.warn('[FRONTEND: Profile] Failed to load status, defaulting to NONE:', statusError.message);
                    // Default to NONE if status fetch fails
                    setFriendStatus('NONE');
                }
            } else if (isOwnProfile) {
                console.log('[FRONTEND: Profile] Viewing own profile, skipping status fetch');
            }
        } catch (error: any) {
            console.error('[FRONTEND: Profile] Load error:', error.message);
            showToast(error.message || 'Failed to load profile', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleAddFriend = async () => {
        if (!user?.user_id || !targetUserId || !user?.token) return;

        setIsActionLoading(true);
        try {
            console.log('[FRONTEND: Profile] Sending friend request to:', targetUserId);

            await authenticatedFetch(
                `/social/request`,
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        from_user_id: user.user_id,
                        to_user_id: targetUserId,
                    }),
                }
            );

            console.log('[FRONTEND: Profile] ✓ Friend request sent');
            setFriendStatus('PENDING_SENT');
            showToast('Friend request sent!', 'success');
        } catch (error: any) {
            // Handle 409 Conflict: Friendship or request already exists
            if (error.message && error.message.includes('409')) {
                console.warn('[FRONTEND: Profile] Friend request already exists (409), updating UI state');
                setFriendStatus('PENDING_SENT');
                showToast('Request already sent!', 'info', 2000);
            } else {
                console.error('[FRONTEND: Profile] Add friend error:', error.message);
                showToast(error.message || 'Failed to send friend request', 'error');
            }
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleCancelRequest = async () => {
        if (!user?.user_id || !targetUserId || !user?.token) return;

        setIsActionLoading(true);
        try {
            console.log('[FRONTEND: Profile] Cancelling friend request to:', targetUserId);

            await authenticatedFetch(
                `/social/friendship`,
                user.token,
                {
                    method: 'DELETE',
                    body: JSON.stringify({
                        user_id: user.user_id,
                        friend_id: targetUserId,
                    }),
                }
            );

            console.log('[FRONTEND: Profile] ✓ Friend request cancelled');
            setFriendStatus('NONE');
            showToast('Request cancelled', 'success');
        } catch (error: any) {
            console.error('[FRONTEND: Profile] Cancel request error:', error.message);
            showToast(error.message || 'Failed to cancel request', 'error');
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleAcceptRequest = async () => {
        if (!user?.user_id || !targetUserId || !user?.token) return;

        setIsActionLoading(true);
        try {
            console.log('[FRONTEND: Profile] Accepting friend request from:', targetUserId);

            await authenticatedFetch(
                `/social/accept`,
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        user_id: user.user_id,
                        friend_id: targetUserId,
                    }),
                }
            );

            console.log('[FRONTEND: Profile] ✓ Friend request accepted');
            setFriendStatus('FRIENDS');
            showToast('Friend request accepted!', 'success');
        } catch (error: any) {
            console.error('[FRONTEND: Profile] Accept request error:', error.message);
            showToast(error.message || 'Failed to accept request', 'error');
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleRemoveFriend = async () => {
        if (!user?.user_id || !targetUserId || !user?.token) return;

        Alert.alert(
            'Remove Friend',
            'Are you sure you want to remove this friend?',
            [
                { text: 'Cancel', onPress: () => {} },
                {
                    text: 'Remove',
                    onPress: async () => {
                        setIsActionLoading(true);
                        try {
                            await authenticatedFetch(
                                `/social/friendship`,
                                user.token,
                                {
                                    method: 'DELETE',
                                    body: JSON.stringify({
                                        user_id: user.user_id,
                                        friend_id: targetUserId,
                                    }),
                                }
                            );

                            console.log('[FRONTEND: Profile] ✓ Friend removed');
                            setFriendStatus('NONE');
                            showToast('Friend removed', 'success');
                        } catch (error: any) {
                            console.error('[FRONTEND: Profile] Remove friend error:', error);
                            showToast(error.message || 'Failed to remove friend', 'error');
                        } finally {
                            setIsActionLoading(false);
                        }
                    },
                },
            ]
        );
    };

    if (isLoading) {
        return (
            <View style={styles.centerContainer}>
                <ActivityIndicator size="large" color={COLORS.purple} />
                <Text style={styles.loadingText}>Loading profile...</Text>
            </View>
        );
    }

    if (!profile) {
        return (
            <View style={styles.centerContainer}>
                <Ionicons name="alert-circle" size={64} color={COLORS.borderColor} />
                <Text style={styles.errorTitle}>Profile Not Found</Text>
                <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => router.back()}
                >
                    <Text style={styles.backButtonText}>Go Back</Text>
                </TouchableOpacity>
            </View>
        );
    }

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView showsVerticalScrollIndicator={false}>
                {/* Header with Back Button */}
                <View style={styles.header}>
                    <TouchableOpacity onPress={() => router.back()}>
                        <Ionicons name="chevron-back" size={24} color={COLORS.white} />
                    </TouchableOpacity>
                    <Text style={styles.headerTitle}>Profile</Text>
                    <View style={{ width: 24 }} />
                </View>

                {/* Profile Picture Section */}
                <View style={styles.profileSection}>
                    {profile.profile_picture_url ? (
                        <Image
                            source={{ uri: profile.profile_picture_url }}
                            style={styles.profilePicture}
                        />
                    ) : (
                        <View style={[styles.profilePicture, styles.profilePicturePlaceholder]}>
                            <Ionicons name="person" size={80} color={COLORS.purple} />
                        </View>
                    )}

                    <Text style={styles.displayName}>
                        {profile.first_name} {profile.last_name}
                    </Text>
                    <Text style={styles.username}>@{profile.username}</Text>
                </View>

                {/* Friend Action Button - only show if viewing someone else's profile */}
                {!isOwnProfile && (
                    <View style={styles.actionSection}>
                        {friendStatus === 'NONE' ? (
                            <TouchableOpacity
                                style={[styles.actionButton, styles.addButton]}
                                onPress={handleAddFriend}
                                disabled={isActionLoading}
                            >
                                {isActionLoading ? (
                                    <ActivityIndicator color={COLORS.white} />
                                ) : (
                                    <>
                                        <Ionicons name="person-add" size={20} color={COLORS.white} />
                                        <Text style={styles.actionButtonText}>Add Friend</Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        ) : friendStatus === 'PENDING_SENT' ? (
                            <TouchableOpacity
                                style={[styles.actionButton, styles.cancelButton]}
                                onPress={handleCancelRequest}
                                disabled={isActionLoading}
                            >
                                {isActionLoading ? (
                                    <ActivityIndicator color={COLORS.lightText} />
                                ) : (
                                    <>
                                        <Ionicons name="close" size={20} color={COLORS.lightText} />
                                        <Text style={styles.cancelButtonText}>Cancel Request</Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        ) : friendStatus === 'PENDING_RECEIVED' ? (
                            <View style={styles.requestActions}>
                                <TouchableOpacity
                                    style={[styles.actionButton, styles.acceptButton]}
                                    onPress={handleAcceptRequest}
                                    disabled={isActionLoading}
                                >
                                    {isActionLoading ? (
                                        <ActivityIndicator color={COLORS.white} />
                                    ) : (
                                        <>
                                            <Ionicons name="checkmark" size={20} color={COLORS.white} />
                                            <Text style={styles.actionButtonText}>Accept</Text>
                                        </>
                                    )}
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.actionButton, styles.rejectButton]}
                                    onPress={handleCancelRequest}
                                    disabled={isActionLoading}
                                >
                                    {isActionLoading ? (
                                        <ActivityIndicator color={COLORS.error} />
                                    ) : (
                                        <>
                                            <Ionicons name="close" size={20} color={COLORS.error} />
                                            <Text style={styles.rejectButtonText}>Reject</Text>
                                        </>
                                    )}
                                </TouchableOpacity>
                            </View>
                        ) : friendStatus === 'FRIENDS' ? (
                            <TouchableOpacity
                                style={[styles.actionButton, styles.friendsButton]}
                                onPress={handleRemoveFriend}
                                disabled={isActionLoading}
                            >
                                {isActionLoading ? (
                                    <ActivityIndicator color={COLORS.purple} />
                                ) : (
                                    <>
                                        <Ionicons name="checkmark-circle" size={20} color={COLORS.purple} />
                                        <Text style={styles.friendsButtonText}>Friends</Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        ) : null}
                    </View>
                )}

                {/* Profile Details */}
                <View style={styles.detailsSection}>
                    <View style={styles.detailRow}>
                        <Text style={styles.detailLabel}>Username</Text>
                        <Text style={styles.detailValue}>@{profile.username}</Text>
                    </View>

                    <View style={styles.divider} />

                    <View style={styles.detailRow}>
                        <Text style={styles.detailLabel}>Name</Text>
                        <Text style={styles.detailValue}>
                            {profile.first_name} {profile.last_name}
                        </Text>
                    </View>

                    {profile.created_at && (
                        <>
                            <View style={styles.divider} />
                            <View style={styles.detailRow}>
                                <Text style={styles.detailLabel}>Joined</Text>
                                <Text style={styles.detailValue}>
                                    {new Date(profile.created_at).toLocaleDateString()}
                                </Text>
                            </View>
                        </>
                    )}
                </View>
            </ScrollView>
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
        backgroundColor: COLORS.background,
    },
    loadingText: {
        fontSize: 14,
        color: COLORS.lightText,
        marginTop: 12,
    },
    errorTitle: {
        fontSize: 20,
        fontWeight: '800',
        color: COLORS.white,
        marginTop: 16,
        marginBottom: 24,
    },
    backButton: {
        backgroundColor: COLORS.purple,
        borderRadius: 20,
        paddingHorizontal: 24,
        paddingVertical: 12,
    },
    backButtonText: {
        fontSize: 14,
        fontWeight: '800',
        color: COLORS.white,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
    },
    headerTitle: {
        fontSize: 18,
        fontWeight: '800',
        color: COLORS.white,
    },
    profileSection: {
        alignItems: 'center',
        paddingVertical: 32,
    },
    profilePicture: {
        width: 120,
        height: 120,
        borderRadius: 60,
        marginBottom: 20,
        borderWidth: 3,
        borderColor: COLORS.purple,
    },
    profilePicturePlaceholder: {
        backgroundColor: COLORS.surface,
        justifyContent: 'center',
        alignItems: 'center',
    },
    displayName: {
        fontSize: 24,
        fontWeight: '900',
        color: COLORS.white,
        marginBottom: 4,
    },
    username: {
        fontSize: 14,
        color: COLORS.lightText,
    },
    actionSection: {
        paddingHorizontal: 16,
        marginBottom: 24,
    },
    actionButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 20,
        paddingVertical: 14,
        paddingHorizontal: 20,
        gap: 8,
    },
    addButton: {
        backgroundColor: COLORS.purple,
    },
    actionButtonText: {
        fontSize: 16,
        fontWeight: '800',
        color: COLORS.white,
    },
    cancelButton: {
        backgroundColor: COLORS.surface,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    cancelButtonText: {
        fontSize: 16,
        fontWeight: '800',
        color: COLORS.lightText,
    },
    pendingButton: {
        backgroundColor: COLORS.surface,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    pendingButtonText: {
        fontSize: 16,
        fontWeight: '800',
        color: COLORS.lightText,
    },
    friendsButton: {
        backgroundColor: COLORS.white,
        borderWidth: 2,
        borderColor: COLORS.purple,
    },
    friendsButtonText: {
        fontSize: 16,
        fontWeight: '800',
        color: COLORS.purple,
    },
    rejectButton: {
        flex: 1,
        backgroundColor: COLORS.surface,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    rejectButtonText: {
        fontSize: 14,
        fontWeight: '800',
        color: COLORS.lightText,
    },
    acceptButton: {
        flex: 1,
        backgroundColor: COLORS.purple,
    },
    requestActions: {
        flexDirection: 'row',
        gap: 12,
    },
    detailsSection: {
        backgroundColor: COLORS.surface,
        borderRadius: 28,
        margin: 16,
        padding: 20,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    detailRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 12,
    },
    detailLabel: {
        fontSize: 14,
        fontWeight: '700',
        color: COLORS.lightText,
    },
    detailValue: {
        fontSize: 14,
        fontWeight: '800',
        color: COLORS.white,
    },
    divider: {
        height: 1,
        backgroundColor: COLORS.borderColor,
    },
});
