import { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ActivityIndicator,
    Image,
    Alert,
    ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { authenticatedFetch } from '@/utils/apiClient';
import { Ionicons } from '@expo/vector-icons';
import { addParticipatingEvent, removeParticipatingEvent } from '@/utils/participatingEventsStore';
import EventDetailModal, { EventData } from '@/components/EventDetailModal';
import { formatPlace } from '@/app/utils/formatPlace';

const COLORS = {
    background: '#000000',
    surface: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    green: '#22C55E',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    error: '#EF4444',
    offWhite: '#F4F4F4',
    black: '#000000',
};

interface PublicProfile {
    user_id: string;
    username: string;
    first_name: string;
    last_name: string;
    profile_picture_url?: string;
    created_at?: string;
}

interface DailyPostEvent {
    title: string;
    start_time: string;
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

type FriendshipStatus = 'NONE' | 'FRIENDS' | 'PENDING_SENT' | 'PENDING_RECEIVED';

interface ProfileEvent {
    event_id: string;
    title: string;
    description?: string;
    place?: { name: string; formatted_address: string; city: string | null; country: string | null; source: string };
    location_lat?: number;
    location_lon?: number;
    start_time: string;
    event_type: string;
    created_by: string;
    created_at: string;
    viewer_rsvp?: string | null;
}

function FriendPostCard({ post }: { post: DailyPost }) {
    return (
        <View style={styles.postCard}>
            <View style={styles.postCardHeader}>
                <Ionicons name="flash" size={14} color={COLORS.purple} />
                <Text style={styles.postCardLabel}>{"TODAY'S DISPATCH"}</Text>
                <Text style={styles.postCardTime}>
                    {new Date(post.created_at).toLocaleTimeString('en-US', {
                        hour: '2-digit',
                        minute: '2-digit',
                    })}
                </Text>
            </View>
            {post.media_url ? (
                <Image source={{ uri: post.media_url }} style={styles.postImage} />
            ) : null}
            <View style={styles.postBody}>
                <Text style={styles.postCaption}>{post.post}</Text>
                {post.events && post.events.length > 0 && (
                    <View style={styles.eventsSection}>
                        <Text style={styles.eventsLabel}>EVENTS TODAY</Text>
                        {post.events.map((ev, idx) => (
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
            </View>
        </View>
    );
}

export default function PublicProfileScreen() {
    const { id } = useLocalSearchParams();
    const { user } = useAuth();
    const { showToast } = useToast();
    const router = useRouter();

    const [profile, setProfile] = useState<PublicProfile | null>(null);
    const [friendStatus, setFriendStatus] = useState<FriendshipStatus>('NONE');
    const [isLoading, setIsLoading] = useState(true);
    const [isActionLoading, setIsActionLoading] = useState(false);
    const [friendPost, setFriendPost] = useState<DailyPost | null>(null);
    const [postLoading, setPostLoading] = useState(false);
    const [isPrivate, setIsPrivate] = useState(false);
    const [profileEvents, setProfileEvents] = useState<ProfileEvent[]>([]);
    const [eventsLoading, setEventsLoading] = useState(false);
    const [hasCurrentUserPostedToday, setHasCurrentUserPostedToday] = useState(false);
    const [selectedEvent, setSelectedEvent] = useState<EventData | null>(null);

    const targetUserId = Array.isArray(id) ? id[0] : id;
    const isOwnProfile = user?.user_id === targetUserId && !!user?.user_id;
    const hasPostedToday = hasCurrentUserPostedToday || Boolean((user as any)?.has_posted_today);

    useEffect(() => {
        loadProfileData();
    }, [targetUserId]);

    useEffect(() => {
        console.log('[FRONTEND] hasPostedToday:', hasPostedToday);
    }, [hasPostedToday]);

    const fetchProfileEvents = async (_status?: FriendshipStatus) => {
        if (!user?.user_id || !user?.token || !targetUserId) return;
        setEventsLoading(true);
        try {
            // Own profile: my-events (no filter, full list).
            // Other profiles: user-events filters PRIVATE events to invited users only
            // and annotates viewer_rsvp server-side.
            let rawItems: ProfileEvent[];
            if (isOwnProfile) {
                const res = await authenticatedFetch(
                    `/event/my-events?user_id=${targetUserId}`,
                    user.token
                );
                rawItems = res.items ?? [];
                setProfileEvents(rawItems);
            } else {
                const res = await authenticatedFetch(
                    `/event/user-events?creator_id=${targetUserId}&viewer_id=${user.user_id}`,
                    user.token
                );
                rawItems = res.items ?? [];
                setProfileEvents(rawItems);
            }
        } catch {
            setProfileEvents([]);
        } finally {
            setEventsLoading(false);
        }
    };

    const checkCurrentUserPostedToday = async () => {
        if (!user?.user_id || !user?.token) return;
        try {
            const data = await authenticatedFetch(
                `/dailypost/posts?user_id=${user.user_id}`,
                user.token
            );
            // Check if user has posted (any active posts)
            const hasPosted = (data.items ?? []).length > 0;
            setHasCurrentUserPostedToday(hasPosted);
        } catch {
            setHasCurrentUserPostedToday(false);
        }
    };

    const fetchFriendPost = async () => {
        if (!user?.user_id || !user?.token || !targetUserId) return;

        setPostLoading(true);
        setIsPrivate(false);
        try {
            const data = await authenticatedFetch(
                `/dailypost/profile-post?viewer_id=${user.user_id}&target_user_id=${targetUserId}`,
                user.token
            );
            setFriendPost(data.post ?? null);
        } catch (error: any) {
            const msg = String(error?.message || '');
            const lowerMsg = msg.toLowerCase();

            if (msg.includes('Missing Authentication Token')) {
                console.error('[CRITICAL] Route missing in API Gateway for profile-post');
                setIsPrivate(false);
                setFriendPost(null);
            } else if (msg.includes('403') && lowerMsg.includes('private')) {
                setIsPrivate(true);
                setFriendPost(null);
            } else {
                setIsPrivate(false);
                setFriendPost(null);
            }
        } finally {
            setPostLoading(false);
        }
    };

    const loadProfileData = async () => {
        setIsLoading(true);
        try {
            if (!user?.user_id || !user?.token) {
                throw new Error('User authentication data not available');
            }

            const profileData = await authenticatedFetch(
                `/user/profile?user_id=${targetUserId}`,
                user.token
            );
            setProfile(profileData);

            let resolvedStatus: FriendshipStatus = 'NONE';
            if (!isOwnProfile && user?.user_id && targetUserId) {
                try {
                    const statusData = await authenticatedFetch(
                        `/social/status?user_id=${user.user_id}&other_user_id=${targetUserId}`,
                        user.token
                    );
                    resolvedStatus = (statusData.status || 'NONE') as FriendshipStatus;
                    setFriendStatus(resolvedStatus);
                } catch {
                    setFriendStatus('NONE');
                }
            }

            // Fetch friend's daily post and events
            // Note: fetchFriendPost() now works for all friend statuses (tries to fetch, handles 403 if private)
            await Promise.all([
                fetchFriendPost(),
                fetchProfileEvents(resolvedStatus),
                checkCurrentUserPostedToday(),
            ]);
        } catch (error: any) {
            showToast(error.message || 'Failed to load profile', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleAddFriend = async () => {
        if (!user?.user_id || !targetUserId || !user?.token) return;

        setIsActionLoading(true);
        try {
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

            setFriendStatus('PENDING_SENT');
            showToast('Friend request sent!', 'success');
        } catch (error: any) {
            if (error.message && error.message.includes('409')) {
                setFriendStatus('PENDING_SENT');
                showToast('Request already sent!', 'info', 2000);
            } else {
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

            setFriendStatus('NONE');
            setFriendPost(null);
            showToast('Request cancelled', 'success');
        } catch (error: any) {
            showToast(error.message || 'Failed to cancel request', 'error');
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleAcceptRequest = async () => {
        if (!user?.user_id || !targetUserId || !user?.token) return;

        setIsActionLoading(true);
        try {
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

            setFriendStatus('FRIENDS');
            setIsPrivate(false);
            showToast('Friend request accepted!', 'success');
            // Now that they're friends, try to fetch the post
            await fetchFriendPost();
        } catch (error: any) {
            showToast(error.message || 'Failed to accept request', 'error');
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleEventRsvp = async (eventId: string, response: 'ATTEND' | 'DECLINE') => {
        if (!user?.user_id || !user?.token) return;
        setSelectedEvent(null);
        setProfileEvents(prev => prev.map(e =>
            e.event_id === eventId ? { ...e, viewer_rsvp: response } : e
        ));
        const targetEvent = profileEvents.find((event) => event.event_id === eventId);
        if (targetEvent) {
            if (response === 'ATTEND') {
                addParticipatingEvent(user.user_id, { ...targetEvent, viewer_rsvp: 'ATTEND' });
            } else {
                removeParticipatingEvent(user.user_id, eventId);
            }
        }
        try {
            await authenticatedFetch(`/event/rsvp`, user.token, {
                method: 'POST',
                body: JSON.stringify({ user_id: user.user_id, event_id: eventId, response }),
            });
        } catch {}
    };

    const handleDeleteEvent = async (eventId: string) => {
        if (!user?.user_id || !user?.token) return;
        setSelectedEvent(null);
        setProfileEvents(prev => prev.filter(e => e.event_id !== eventId));
        try {
            await authenticatedFetch(`/event/delete`, user.token, {
                method: 'DELETE',
                body: JSON.stringify({ user_id: user.user_id, event_id: eventId }),
            });
        } catch {
            // restore on failure
            loadProfileData();
        }
    };

    const handleLeaveEvent = async (eventId: string) => {
        if (!user?.user_id || !user?.token) return;
        setSelectedEvent(null);
        setProfileEvents(prev => prev.map(e =>
            e.event_id === eventId ? { ...e, viewer_rsvp: 'DECLINE' } : e
        ));
        removeParticipatingEvent(user.user_id, eventId);
        try {
            await authenticatedFetch(`/event/rsvp`, user.token, {
                method: 'POST',
                body: JSON.stringify({ user_id: user.user_id, event_id: eventId, response: 'DECLINE' }),
            });
        } catch {}
    };

    const openEventModal = (ev: ProfileEvent) => {
        setSelectedEvent({
            event_id: ev.event_id,
            title: ev.title,
            description: ev.description,
            place: ev.place,
            location_lat: ev.location_lat,
            location_lon: ev.location_lon,
            start_time: ev.start_time,
            event_type: ev.event_type,
            created_by: ev.created_by,
            created_by_username: profile?.username,
            created_at: ev.created_at,
        });
    };

    const handleStartChat = async () => {
        if (!user?.user_id || !targetUserId || !user?.token) return;

        setIsActionLoading(true);
        try {
            const result = await authenticatedFetch(
                `/chat/direct?user_id=${user.user_id}`,
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        target_user_id: targetUserId,
                    }),
                }
            );

            const chatId = result.chat_id;
            if (chatId) {
                // replace dismisses the modal and navigates to the chat screen in one step
                router.replace(`/chat/${chatId}`);
            } else {
                showToast('Failed to create chat', 'error');
            }
        } catch (error: any) {
            showToast(error.message || 'Failed to start chat', 'error');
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

                            setFriendStatus('NONE');
                            setFriendPost(null);
                            showToast('Friend removed', 'success');
                        } catch (error: any) {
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
                            <View style={styles.friendsActionRow}>
                                <TouchableOpacity
                                    style={[styles.actionButton, styles.messageButton]}
                                    onPress={handleStartChat}
                                    disabled={isActionLoading}
                                >
                                    {isActionLoading ? (
                                        <ActivityIndicator color={COLORS.white} />
                                    ) : (
                                        <>
                                            <Ionicons name="chatbubble" size={20} color={COLORS.white} />
                                            <Text style={styles.actionButtonText}>Message</Text>
                                        </>
                                    )}
                                </TouchableOpacity>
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
                            </View>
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

                {/* Friend's Daily Post — show for any public profile or when friends */}
                {!isOwnProfile && (
                    <View style={styles.postSection}>
                        <View style={styles.postSectionHeader}>
                            <Ionicons name="newspaper-outline" size={16} color={COLORS.lightText} />
                            <Text style={styles.postSectionTitle}>DAILY DISPATCH</Text>
                        </View>

                        {postLoading ? (
                            <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 20 }} />
                        ) : isPrivate ? (
                            // STATE 1: Private Account - show lock card
                            <View style={styles.privateAccountCard}>
                                <Ionicons name="lock-closed" size={40} color={COLORS.lightText} />
                                <Text style={styles.privateAccountTitle}>This Account is Private</Text>
                                <Text style={styles.privateAccountMessage}>
                                    Add them as a friend to see their daily posts.
                                </Text>
                            </View>
                        ) : (
                            // STATE 2 & 3: Public Account or Friend - no post message, or post with post-to-unlock message
                            friendPost ? (
                                hasPostedToday ? (
                                    <FriendPostCard post={friendPost} />
                                ) : (
                                    <View style={styles.postLockBox}>
                                        <Ionicons name="eye-off" size={32} color={COLORS.purple} style={{ marginBottom: 8 }} />
                                        <Text style={styles.postLockTitle}>LOCKED</Text>
                                        <Text style={styles.noPostSubtext}>
                                            Post your daily update to unlock this dispatch.
                                        </Text>
                                        <TouchableOpacity style={styles.postUnlockButton} onPress={() => router.push('/create-post')}>
                                            <Text style={styles.postUnlockText}>POST YOUR DAY</Text>
                                        </TouchableOpacity>
                                    </View>
                                )
                            ) : (
                                <View style={styles.noPostBox}>
                                    <Ionicons name="time-outline" size={28} color={COLORS.greyText} />
                                    <Text style={styles.noPostText}>NO DISPATCH YET TODAY</Text>
                                    <Text style={styles.noPostSubtext}>
                                        Check back later for their daily dispatch.
                                    </Text>
                                </View>
                            )
                        )}
                    </View>
                )}

                {/* Events created by this user — only visible to friends */}
                <View style={styles.postSection}>
                        <View style={styles.postSectionHeader}>
                            <Ionicons name="flash-outline" size={16} color={COLORS.lightText} />
                            <Text style={styles.postSectionTitle}>LIVE PINGS</Text>
                        </View>
                        {!isOwnProfile && friendStatus !== 'FRIENDS' ? (
                            <View style={styles.privateAccountCard}>
                                <Ionicons name="people-outline" size={40} color={COLORS.lightText} />
                                <Text style={styles.privateAccountTitle}>Friends Only</Text>
                                <Text style={styles.privateAccountMessage}>
                                    Become friends to see their live pings.
                                </Text>
                            </View>
                        ) : eventsLoading ? (
                            <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 20 }} />
                        ) : profileEvents.length === 0 ? (
                            <View style={styles.noPostBox}>
                                <Ionicons name="flash-outline" size={28} color={COLORS.greyText} />
                                <Text style={styles.noPostText}>NO ACTIVE PINGS</Text>
                            </View>
                        ) : (
                            profileEvents.map(ev => {
                                const isAttending = ev.viewer_rsvp === 'ATTEND';
                                return (
                                    <TouchableOpacity
                                        key={ev.event_id}
                                        style={styles.eventCard}
                                        onPress={() => openEventModal(ev)}
                                        activeOpacity={0.75}
                                    >
                                        <View style={[styles.eventCardHeader, { borderBottomColor: COLORS.borderColor }]}>
                                            <View style={[styles.eventDot, { backgroundColor: ev.event_type === 'SPONTANEOUS' ? COLORS.purple : COLORS.lightText }]} />
                                            <Text style={styles.eventCardType}>
                                                {ev.event_type === 'SPONTANEOUS' ? 'LIVE PING // SPONTANEOUS' : 'PING // LONG PLAN'}
                                            </Text>
                                        </View>
                                        <View style={styles.eventCardBody}>
                                            <Text style={styles.eventCardTitle}>{ev.title.toUpperCase()}</Text>
                                            {ev.description ? (
                                                <Text style={styles.eventCardDesc}>{ev.description}</Text>
                                            ) : null}
                                            <View style={styles.eventCardMeta}>
                                                <Ionicons name="location-outline" size={12} color={COLORS.lightText} />
                                                <Text style={styles.eventCardMetaText}>{(ev.place ? formatPlace(ev.place) : '').toUpperCase()}</Text>
                                                <Text style={[styles.eventCardMetaText, { marginLeft: 10 }]}>
                                                    {new Date(ev.start_time).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC
                                                    {ev.event_type === 'LONG_PLAN' && ` · ${new Date(ev.start_time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase()}`}
                                                </Text>
                                            </View>
                                            {!isOwnProfile && isAttending && (
                                                <View style={styles.attendingBadge}>
                                                    <Ionicons name="checkmark-circle" size={14} color={COLORS.purple} />
                                                    <Text style={styles.attendingText}>YOU ARE ATTENDING THIS</Text>
                                                </View>
                                            )}
                                        </View>
                                    </TouchableOpacity>
                                );
                            })
                        )}
                    </View>

                <View style={{ height: 40 }} />
            </ScrollView>

            <EventDetailModal
                event={selectedEvent}
                currentUserId={user?.user_id}
                currentUsername={user?.username}
                token={user?.token}
                isParticipating={selectedEvent ? profileEvents.find(e => e.event_id === selectedEvent.event_id)?.viewer_rsvp === 'ATTEND' : false}
                onClose={() => setSelectedEvent(null)}
                onDelete={handleDeleteEvent}
                onAttend={(eventId) => handleEventRsvp(eventId, 'ATTEND')}
                onDecline={(eventId) => handleEventRsvp(eventId, 'DECLINE')}
                onLeave={handleLeaveEvent}
                onChatPress={async () => {
                    if (!selectedEvent?.event_id || !user?.token) return;
                    try {
                        const data = await authenticatedFetch(`/chat/group/${selectedEvent.event_id}`, user.token);
                        if (data?.chat_id) {
                            setSelectedEvent(null);
                            router.push(`/chat/${data.chat_id}` as any);
                        }
                    } catch {}
                }}
                onParticipantPress={(uid) => {
                    setSelectedEvent(null);
                    router.push(`/user/${uid}`);
                }}
                onEventUpdated={(updated) => setSelectedEvent(updated)}
            />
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
    friendsActionRow: {
        flexDirection: 'row',
        gap: 12,
    },
    messageButton: {
        flex: 1,
        backgroundColor: COLORS.purple,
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

    // Daily Post section
    postSection: {
        marginHorizontal: 16,
        marginTop: 8,
    },
    postSectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 12,
    },
    postSectionTitle: {
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 2,
    },
    postCard: {
        backgroundColor: COLORS.offWhite,
        borderRadius: 20,
        overflow: 'hidden',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    postCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#DDDDDD',
    },
    postCardLabel: {
        flex: 1,
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.greyText,
        letterSpacing: 1.5,
    },
    postCardTime: {
        fontSize: 11,
        fontWeight: '700',
        color: COLORS.lightText,
    },
    postImage: {
        width: '100%',
        height: 300,
        resizeMode: 'cover',
    },
    postBody: {
        padding: 16,
    },
    postCaption: {
        fontSize: 16,
        fontWeight: '700',
        color: COLORS.black,
        lineHeight: 24,
        marginBottom: 12,
    },
    eventsSection: {
        borderTopWidth: 1,
        borderTopColor: '#DDDDDD',
        paddingTop: 12,
        gap: 8,
    },
    eventsLabel: {
        fontSize: 10,
        fontWeight: '900',
        color: COLORS.greyText,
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
        fontSize: 12,
        fontWeight: '800',
        color: COLORS.black,
        letterSpacing: 0.5,
    },
    eventTime: {
        fontSize: 11,
        fontWeight: '700',
        color: COLORS.greyText,
        letterSpacing: 1,
    },
    noPostBox: {
        alignItems: 'center',
        paddingVertical: 32,
        gap: 10,
        backgroundColor: COLORS.surface,
        borderRadius: 20,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    postLockBox: {
        alignItems: 'center',
        paddingVertical: 32,
        paddingHorizontal: 24,
        gap: 8,
        backgroundColor: COLORS.surface,
        borderRadius: 20,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    postLockTitle: {
        fontSize: 14,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 2,
        marginTop: 4,
    },
    postUnlockButton: {
        marginTop: 8,
        backgroundColor: COLORS.purple,
        borderRadius: 16,
        paddingHorizontal: 20,
        paddingVertical: 10,
    },
    postUnlockText: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 1,
    },
    noPostText: {
        fontSize: 13,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 1.5,
    },
    noPostSubtext: {
        fontSize: 12,
        fontWeight: '600',
        color: COLORS.greyText,
        textAlign: 'center',
        paddingHorizontal: 20,
    },

    eventCard: {
        backgroundColor: COLORS.surface, borderRadius: 20, overflow: 'hidden',
        borderWidth: 2, borderColor: COLORS.borderColor, marginBottom: 12,
    },
    eventCardHeader: {
        flexDirection: 'row', alignItems: 'center', gap: 8,
        paddingHorizontal: 16, paddingVertical: 12,
        borderBottomWidth: 1, borderBottomColor: COLORS.borderColor,
    },
    eventDot: { width: 8, height: 8, borderRadius: 4 },
    eventCardType: { fontSize: 11, fontWeight: '900', color: COLORS.lightText, letterSpacing: 1.5 },
    eventCardBody: { padding: 16 },
    eventCardTitle: { fontSize: 18, fontWeight: '900', color: COLORS.white, letterSpacing: -0.5, marginBottom: 6 },
    eventCardDesc: { fontSize: 13, fontWeight: '600', color: COLORS.lightText, lineHeight: 18, marginBottom: 10 },
    eventCardMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 16 },
    eventCardMetaText: { fontSize: 11, fontWeight: '700', color: COLORS.lightText, letterSpacing: 0.5 },
    attendingBadge: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        backgroundColor: 'rgba(139,44,255,0.12)', borderRadius: 12,
        paddingVertical: 10, paddingHorizontal: 14,
    },
    attendingText: { fontSize: 12, fontWeight: '900', color: COLORS.purple, letterSpacing: 1 },
    eventRsvpRow: { flexDirection: 'row', gap: 10 },
    eventAttendBtn: {
        flex: 1, paddingVertical: 12, borderRadius: 14,
        backgroundColor: COLORS.green, alignItems: 'center',
    },
    eventAttendText: { fontSize: 12, fontWeight: '900', color: COLORS.white, letterSpacing: 1.5 },
    eventDeclineBtn: {
        flex: 1, paddingVertical: 12, borderRadius: 14,
        borderWidth: 2, borderColor: COLORS.error, alignItems: 'center',
    },
    eventDeclineText: { fontSize: 12, fontWeight: '900', color: COLORS.error, letterSpacing: 1.5 },

    privateAccountCard: {
        backgroundColor: COLORS.surface,
        borderRadius: 20,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderStyle: 'dashed',
        padding: 32,
        alignItems: 'center',
        justifyContent: 'center',
        marginHorizontal: 12,
        marginBottom: 24,
        gap: 12,
    },
    privateAccountTitle: {
        fontSize: 18,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 0.5,
    },
    privateAccountMessage: {
        fontSize: 13,
        fontWeight: '600',
        color: COLORS.greyText,
        textAlign: 'center',
        lineHeight: 18,
    },
});
