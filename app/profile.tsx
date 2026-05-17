import { useEffect, useState, useCallback, useRef } from 'react';
import {
    View,
    Text,
    ScrollView,
    TouchableOpacity,
    Image,
    ActivityIndicator,
    Alert,
    RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { formatPlace } from '@/app/utils/formatPlace';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { authenticatedFetch } from '@/utils/apiClient';
import { getDeletedEvents } from '@/utils/deletedEventsStore';
import { getParticipatingEvents, removeParticipatingEvent } from '@/utils/participatingEventsStore';
import { BubbleColors } from '@/constants/theme';
import EventDetailModal, { EventData } from '@/components/EventDetailModal';

const COLORS = {
    background: BubbleColors.background || '#000000',
    cardDark: BubbleColors.surface || '#111111',
    purple: BubbleColors.primary || '#8B2CFF',
    white: BubbleColors.text || '#FFFFFF',
    lightText: '#A0A0A0',
    borderColor: BubbleColors.border || '#333333',
    red: BubbleColors.danger || '#E53935',
};

interface DailyPostEvent {
    event_id: string;
    title: string;
    description?: string;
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

interface Friend {
    user_id: string;
    first_name: string;
    last_name: string;
    profile_picture_url?: string;
    username?: string;
    close?: boolean;
}

interface FriendRequest {
    user_id: string;
    first_name: string;
    last_name: string;
    profile_picture_url?: string;
    username?: string;
}

interface MyEventItem {
    event_id: string;
    title: string;
    description?: string;
    place?: { name: string; formatted_address: string; city: string | null; country: string | null; source: string };
    location_lat?: number;
    location_lon?: number;
    start_time: string;
    event_type: 'SPONTANEOUS' | 'LONG_PLAN' | string;
    visibility?: 'CLOSE_CIRCLE' | 'FRIEND_CIRCLE' | 'GLOBAL_BUBBLE' | string;
    created_at: string;
    participant_limit?: number;
    deleted_by_creator?: boolean;
    created_by?: string;
    created_by_username?: string;
    is_global?: boolean;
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
        <View style={{ marginBottom: 16 }}>
            {item.media_url && (
                <Image source={{ uri: item.media_url }} style={{ width: '100%', height: 180, borderRadius: 12, marginBottom: 12, resizeMode: 'cover' }} />
            )}
            <View>
                <Text style={{ color: COLORS.purple, fontSize: 10, fontWeight: '900', letterSpacing: 2, marginBottom: 8 }}>
                    {formatRelativeTime(item.created_at)}
                </Text>
                <Text style={{ color: COLORS.white, fontSize: 14, fontWeight: '700', lineHeight: 20, marginBottom: 12 }}>
                    {item.post}
                </Text>
                {item.events.length > 0 && (
                    <View style={{ borderTopWidth: 1, borderTopColor: COLORS.borderColor, paddingTop: 8 }}>
                        <Text style={{ color: COLORS.lightText, fontSize: 9, fontWeight: '900', letterSpacing: 1.5, marginBottom: 4 }}>
                            EVENTS
                        </Text>
                        {item.events.map((ev, idx) => (
                            <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                <Ionicons name="flash-outline" size={10} color={COLORS.purple} />
                                <Text style={{ flex: 1, color: COLORS.white, fontSize: 11, fontWeight: '700' }}>
                                    {ev.title}
                                </Text>
                                <Text style={{ color: COLORS.lightText, fontSize: 10 }}>
                                    {new Date(ev.start_time).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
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

    const [activeView, setActiveView] = useState<'profile' | 'friends' | 'events'>('profile');
    const [profileData, setProfileData] = useState<any>(null);
    const [todayPost, setTodayPost] = useState<DailyPost | null>(null);
    const [posts, setPosts] = useState<DailyPost[]>([]);
    const [friends, setFriends] = useState<Friend[]>([]);
    const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
    const [myEvents, setMyEvents] = useState<MyEventItem[]>([]);
    const [participatingEvents, setParticipatingEvents] = useState<MyEventItem[]>([]);
    const [myEventsMode, setMyEventsMode] = useState<'created' | 'participating'>('created');
    const [myEventsVisibility, setMyEventsVisibility] = useState<'CLOSE_CIRCLE' | 'FRIEND_CIRCLE' | 'GLOBAL_BUBBLE'>('FRIEND_CIRCLE');
    const [participatingEventsView, setParticipatingEventsView] = useState<'SPONTANEOUS' | 'LONG_PLAN'>('SPONTANEOUS');
    const [friendsView, setFriendsView] = useState<'friends' | 'inner' | 'requests'>('friends');
    const [selectedEventForDetail, setSelectedEventForDetail] = useState<EventData | null>(null);

    const [loading, setLoading] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [deletingAccount, setDeletingAccount] = useState(false);

    // Tracks last time all profile data was fetched so useFocusEffect can
    // skip accidental double-fetches if the screen briefly loses and
    // immediately regains focus (e.g. permission dialogs).
    const lastFetchedRef   = useRef<number>(0);
    const PROFILE_STALE_MS = 15_000;

    const avatarUri = profileData?.profile_picture_url || user?.profile_picture_url;
    const accountType = (profileData?.account_type || user?.account_type || 'NORMAL') as 'NORMAL' | 'INFLUENCER' | 'BUSINESS';
    const accountTypeLabel = accountType === 'INFLUENCER' ? 'INFLUENCER' : accountType === 'BUSINESS' ? 'BUSINESS' : 'NORMAL';
    const displayName = profileData?.first_name && profileData?.last_name 
        ? `${profileData.first_name} ${profileData.last_name}` 
        : user?.first_name && user?.last_name 
        ? `${user.first_name} ${user.last_name}`
        : 'USER';
    
    const username = (profileData?.username || user?.username || 'user').toLowerCase();
    const bio = profileData?.bio || user?.bio || '';
    const radius = (profileData?.event_discovery_radius_km || user?.event_discovery_radius_km || 20);
    const isPublic = profileData?.is_public !== undefined ? profileData.is_public : (user?.is_public || false);
    const deletedEventRecords = user?.user_id ? getDeletedEvents(user.user_id) : [];
    const deletedMap = new Map(
        deletedEventRecords.map((ev) => [
            ev.event_id,
            {
                ...ev,
                deleted_by_creator: true,
            } as MyEventItem,
        ])
    );
    const mergedCreatedEvents: MyEventItem[] = [
        ...Array.from(deletedMap.values()),
        ...myEvents.filter((ev) => !deletedMap.has(ev.event_id)),
    ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const getMyEventVisibility = (ev: MyEventItem) => ev.visibility ?? (ev.is_global ? 'GLOBAL_BUBBLE' : 'FRIEND_CIRCLE');
    const filteredMyEvents = mergedCreatedEvents.filter((ev) => getMyEventVisibility(ev) === myEventsVisibility);
    const filteredParticipatingEvents = participatingEvents.filter((ev) => ev.event_type === participatingEventsView);
    const displayedMyEvents = myEventsMode === 'created' ? filteredMyEvents : filteredParticipatingEvents;
    const regularFriends = friends.filter((friend) => !friend.close);
    const innerFriends = friends.filter((friend) => !!friend.close);
    const displayedFriends = friendsView === 'inner' ? innerFriends : regularFriends;

    async function fetchProfile() {
        if (!user?.user_id || !user?.token) return;
        
        try {
            const data = await authenticatedFetch(
                `/user/profile?user_id=${user.user_id}`,
                user.token
            );
            setProfileData(data);
        } catch (e: any) {
            console.error('[PROFILE] Failed to fetch profile:', e.message);
        }
    }

    async function fetchTodayPost() {
        if (!user?.user_id || !user?.token) return;
        
        try {
            const data = await authenticatedFetch(
                `/dailypost/profile-post?viewer_id=${user.user_id}&target_user_id=${user.user_id}`,
                user.token
            );
            setTodayPost(data.post || null);
        } catch (e: any) {
            setTodayPost(null);
        }
    }

    async function fetchPosts() {
        if (!user?.user_id || !user?.token) return;
        
        try {
            const data = await authenticatedFetch(
                `/dailypost/posts?user_id=${user.user_id}`,
                user.token
            );
            const sorted = (data.items as DailyPost[]).sort(
                (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );
            setPosts(sorted);
        } catch (e: any) {
            console.error('[PROFILE] Failed to load posts:', e.message);
        }
    }

    async function fetchFriends() {
        if (!user?.user_id || !user?.token) return;
        
        try {
            const data = await authenticatedFetch(
                `/social/enriched-friends?user_id=${user.user_id}`,
                user.token
            );
            setFriends(data.friends || []);
        } catch (e: any) {
            console.error('[PROFILE] Failed to load friends:', e.message);
            setFriends([]);
        }
    }

    async function fetchFriendRequests() {
        if (!user?.user_id || !user?.token) return;
        
        try {
            const data = await authenticatedFetch(
                `/social/pending-requests?user_id=${user.user_id}`,
                user.token
            );
            setFriendRequests(data.pending_requests || []);
        } catch (e: any) {
            console.error('[PROFILE] Failed to load friend requests:', e.message);
            setFriendRequests([]);
        }
    }

    async function toggleInnerCircle(friendId: string, currentlyClose: boolean) {
        if (!user?.user_id || !user?.token) return;
        setFriends(prev => prev.map(f =>
            f.user_id === friendId ? { ...f, close: !currentlyClose } : f
        ));
        try {
            await authenticatedFetch(
                '/social/close-friendship',
                user.token,
                {
                    method: 'PATCH',
                    body: JSON.stringify({ user_id: user.user_id, friend_id: friendId, close: !currentlyClose }),
                }
            );
        } catch (e: any) {
            setFriends(prev => prev.map(f =>
                f.user_id === friendId ? { ...f, close: currentlyClose } : f
            ));
            Alert.alert('Error', e.message?.includes('422') ? 'Inner circle is full (max 25)' : 'Failed to update');
        }
    }

    async function handleRemoveFriend(friendId: string) {
        if (!user?.user_id || !user?.token) return;

        Alert.alert(
            'Remove friend?',
            'This will remove them from your friends list.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Remove',
                    style: 'destructive',
                    onPress: async () => {
                        const previousFriends = friends;
                        setFriends(prev => prev.filter((f) => f.user_id !== friendId));

                        try {
                            await authenticatedFetch(
                                '/social/friendship',
                                user.token,
                                {
                                    method: 'DELETE',
                                    body: JSON.stringify({
                                        user_id: user.user_id,
                                        friend_id: friendId,
                                    }),
                                }
                            );
                            showToast('Friend removed', 'success');
                        } catch {
                            setFriends(previousFriends);
                            showToast('Failed to remove friend', 'error');
                        }
                    },
                },
            ]
        );
    }

    async function fetchMyEvents() {
        if (!user?.user_id || !user?.token) return;

        try {
            const data = await authenticatedFetch(
                `/event/my-events?user_id=${user.user_id}`,
                user.token
            );
            const sorted = (data.items as MyEventItem[] || []).sort(
                (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );
            setMyEvents(sorted);
        } catch (e: any) {
            console.error('[PROFILE] Failed to load my events:', e.message);
            setMyEvents([]);
        }
    }

    function loadParticipatingEventsFromStore() {
        if (!user?.user_id) return;

        const sorted = getParticipatingEvents(user.user_id)
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        setParticipatingEvents(sorted as MyEventItem[]);
    }

    async function handleAcceptRequest(fromUserId: string) {
        if (!user?.user_id || !user?.token) return;
        
        try {
            await authenticatedFetch(
                '/social/accept',
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        user_id: user.user_id,
                        friend_id: fromUserId,
                    }),
                }
            );
            showToast('Request accepted!', 'success');
            setFriendRequests(prev => prev.filter(req => req.user_id !== fromUserId));
            await fetchFriends();
        } catch (e: any) {
            showToast('Failed to accept request', 'error');
        }
    }

    async function handleDeclineRequest(fromUserId: string) {
        if (!user?.user_id || !user?.token) return;
        
        try {
            await authenticatedFetch(
                '/social/reject',
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        user_id: user.user_id,
                        friend_id: fromUserId,
                    }),
                }
            );
            showToast('Request declined', 'success');
            setFriendRequests(prev => prev.filter(req => req.user_id !== fromUserId));
        } catch (e: any) {
            showToast('Failed to decline request', 'error');
        }
    }

    async function openEventDetailModal(ev: MyEventItem) {
        if (ev.deleted_by_creator) return;
        const baseEventData: EventData = {
            event_id: ev.event_id,
            title: ev.title,
            description: ev.description,
            place: ev.place,
            location_lat: ev.location_lat,
            location_lon: ev.location_lon,
            start_time: ev.start_time,
            event_type: ev.event_type,
            created_by: ev.created_by || (myEventsMode === 'created' ? (user?.user_id ?? '') : ''),
            created_by_username: ev.created_by_username,
            created_at: ev.created_at,
            participant_limit: ev.participant_limit,
            deleted_by_creator: ev.deleted_by_creator,
        };
        if (!user?.token) {
            setSelectedEventForDetail(baseEventData);
            return;
        }
        try {
            const hydratedEvent = await authenticatedFetch(
                `/event/details?event_id=${encodeURIComponent(ev.event_id)}`,
                user.token,
            );
            setSelectedEventForDetail({
                ...baseEventData,
                ...hydratedEvent,
                // Preserve original names that may not be in the backend response
                created_by_username: hydratedEvent?.created_by_username || ev.created_by_username,
            });
        } catch {
            setSelectedEventForDetail(baseEventData);
        }
    }

    async function handleDeleteFromModal(eventId: string) {
        if (!user?.user_id || !user?.token) return;
        setSelectedEventForDetail(null);
        const deletedEvent = myEvents.find(e => e.event_id === eventId);
        setMyEvents(prev => prev.filter(e => e.event_id !== eventId));
        try {
            await authenticatedFetch(
                `/event/delete`,
                user.token,
                { method: 'DELETE', body: JSON.stringify({ user_id: user.user_id, event_id: eventId }) }
            );
            if (deletedEvent) {
                const { addDeletedEvent } = await import('@/utils/deletedEventsStore');
                addDeletedEvent(user.user_id, {
                    ...deletedEvent,
                    created_by: deletedEvent.created_by ?? user.user_id,
                });
            }
        } catch {
            if (deletedEvent) setMyEvents(prev => [deletedEvent, ...prev]);
        }
    }

    async function handleLeaveFromModal(eventId: string) {
        if (!user?.user_id || !user?.token) return;
        setSelectedEventForDetail(null);
        removeParticipatingEvent(user.user_id, eventId);
        setParticipatingEvents(prev => prev.filter(e => e.event_id !== eventId));
        try {
            await authenticatedFetch(
                `/event/rsvp`,
                user.token,
                { method: 'POST', body: JSON.stringify({ user_id: user.user_id, event_id: eventId, response: 'DECLINE' }) }
            );
        } catch {}
    }

    // Reset staleness guard when the authenticated user changes (logout/login).
    useEffect(() => {
        lastFetchedRef.current = 0;
    }, [user?.user_id]);

    // Reload all profile data on focus if stale. The 15 s guard suppresses
    // accidental double-fetches (e.g. permission dialogs stealing focus briefly)
    // while ensuring navigating to edit-profile and back always triggers a refresh.
    useFocusEffect(
        useCallback(() => {
            if (!user?.user_id || !user?.token) return;
            if (Date.now() - lastFetchedRef.current < PROFILE_STALE_MS) return;

            Promise.all([
                fetchProfile(),
                fetchTodayPost(),
                fetchPosts(),
                fetchFriends(),
                fetchFriendRequests(),
                fetchMyEvents(),
            ]).finally(() => {
                lastFetchedRef.current = Date.now();
            });
            loadParticipatingEventsFromStore();
        }, [user?.user_id])
    );

    // Always re-fetch the relevant data when a subtab is opened so the user
    // sees fresh content every time, not just the first time they visit.
    function handleTabOpen(view: 'profile' | 'friends' | 'events') {
        setActiveView(view);
        if (view === 'friends' && user?.user_id) {
            Promise.all([fetchFriends(), fetchFriendRequests()]).catch(() => {});
        }
        if (view === 'events' && user?.user_id) {
            setLoading(true);
            fetchMyEvents().finally(() => setLoading(false));
            loadParticipatingEventsFromStore();
        }
    }

    async function onRefresh() {
        if (!user?.user_id || !user?.token) {
            setRefreshing(false);
            return;
        }

        setRefreshing(true);
        await Promise.all([
            fetchProfile(),
            fetchTodayPost(),
            fetchPosts(),
            fetchFriends(),
            fetchFriendRequests(),
            fetchMyEvents(),
        ]);
        loadParticipatingEventsFromStore();
        lastFetchedRef.current = Date.now();
        setRefreshing(false);
    }

    const handleLogout = async () => {
        try {
            await signOut();
        } catch (err) {
            console.error('Error signing out:', err);
        }
    };

    const handleDeleteAccount = () => {
        Alert.alert(
            'DELETE ACCOUNT',
            'Are you absolutely sure? This action cannot be undone.',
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
        if (!user?.user_id || !user?.token) return;

        setDeletingAccount(true);
        try {
            await authenticatedFetch(
                `/user/profile?user_id=${user.user_id}`,
                user.token,
                { method: 'DELETE' }
            );

            showToast('Account deleted. Goodbye!', 'success');
            await signOut();
            setTimeout(() => {
                router.replace('/welcome');
            }, 1000);
        } catch (error: any) {
            showToast(error.message || 'Failed to delete account', 'error');
        } finally {
            setDeletingAccount(false);
        }
    };

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }} edges={['top', 'left', 'right']}>
            {/* FIXED HEADER */}
            <View style={{ borderBottomWidth: 2, borderBottomColor: COLORS.borderColor, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', zIndex: 10 }}>
                <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                    <Ionicons name="close" size={28} color={COLORS.white} />
                </TouchableOpacity>
                <Text style={{ color: COLORS.white, fontSize: 16, fontWeight: '900', letterSpacing: 1 }}>
                    {activeView === 'profile' ? 'PROFILE' : activeView === 'friends' ? 'CIRCLE' : 'MY EVENTS'}
                </Text>
                <TouchableOpacity onPress={() => router.push('/edit-profile')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                    <Ionicons name="pencil" size={20} color={COLORS.purple} />
                </TouchableOpacity>
            </View>

            <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingHorizontal: 0, paddingTop: 0, paddingBottom: 20 }}
                showsVerticalScrollIndicator={false}
                refreshControl={
                    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.purple} />
                }
            >
                {/* PROFILE/CIRCLE/MY EVENTS TABS */}
                <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, justifyContent: 'center' }}>
                    {(['profile', 'friends', 'events'] as const).map((view) => {
                        const label = view === 'profile' ? 'PROFILE' : view === 'friends' ? 'CIRCLE' : 'MY EVENTS';
                        const active = activeView === view;
                        return (
                            <TouchableOpacity
                                key={view}
                                onPress={() => handleTabOpen(view)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                style={{
                                    backgroundColor: active ? COLORS.purple : '#1C1C1C',
                                    borderRadius: 20,
                                    paddingHorizontal: 14,
                                    paddingVertical: 7,
                                    borderWidth: 1,
                                    borderColor: active ? COLORS.purple : COLORS.borderColor,
                                }}
                            >
                                <Text style={{ color: active ? '#FFFFFF' : COLORS.lightText, fontSize: 13, fontWeight: '900', letterSpacing: 0.8 }}>
                                    {label}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>

                {/* PROFILE VIEW */}
                {activeView === 'profile' && (
                    <>
                        {/* HERO SECTION - CENTERED IDENTITY */}
                        <View style={{ alignItems: 'center', paddingVertical: 24, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: COLORS.borderColor }}>
                            {/* AVATAR */}
                            {avatarUri ? (
                                <Image source={{ uri: avatarUri }} style={{ width: 100, height: 100, borderRadius: 50, borderWidth: 3, borderColor: COLORS.purple, marginBottom: 16, resizeMode: 'cover' }} />
                            ) : (
                                <View style={{ width: 100, height: 100, borderRadius: 50, borderWidth: 3, borderColor: COLORS.borderColor, marginBottom: 16, backgroundColor: COLORS.cardDark, alignItems: 'center', justifyContent: 'center' }}>
                                    <Ionicons name="person" size={48} color={COLORS.purple} />
                                </View>
                            )}
                            
                            {/* NAME + VERIFIED BADGE INLINE */}
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
                                <Text style={{ color: COLORS.white, fontSize: 28, fontWeight: '900', letterSpacing: -0.5 }}>
                                    {displayName}
                                </Text>
                                {profileData?.account_type === 'INFLUENCER' && (
                                    <View style={{ backgroundColor: COLORS.purple, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 }}>
                                        <Text style={{ color: COLORS.white, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 }}>
                                            ✨ Verified Influencer
                                        </Text>
                                    </View>
                                )}
                                {profileData?.account_type === 'BUSINESS' && (
                                    <View style={{ backgroundColor: '#1A1A2E', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: COLORS.purple }}>
                                        <Text style={{ color: COLORS.purple, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 }}>
                                            🏢 Verified Business
                                        </Text>
                                    </View>
                                )}
                            </View>

                            {/* USERNAME */}
                            <Text style={{ color: COLORS.lightText, fontSize: 14, fontWeight: '600', marginBottom: 12 }}>
                                @{username}
                            </Text>

                            {/* ACCOUNT TYPE */}
                            <View style={{ backgroundColor: accountType === 'NORMAL' ? COLORS.cardDark : COLORS.purple, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, marginBottom: 12, borderWidth: 1, borderColor: accountType === 'NORMAL' ? COLORS.borderColor : COLORS.purple }}>
                                <Text style={{ color: COLORS.white, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 }}>
                                    {accountTypeLabel} ACCOUNT
                                </Text>
                            </View>
                            
                            {/* BIO */}
                            {bio && (
                                <Text style={{ color: COLORS.lightText, fontSize: 13, fontWeight: '500', textAlign: 'center', lineHeight: 18, marginBottom: 16, maxWidth: '90%' }}>
                                    {bio}
                                </Text>
                            )}
                            
                            {/* STATS ROW */}
                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 20 }}>
                                <View style={{ backgroundColor: COLORS.cardDark, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: COLORS.borderColor }}>
                                    <Text style={{ color: COLORS.lightText, fontSize: 11, fontWeight: '700' }}>
                                        {radius} km
                                    </Text>
                                </View>
                                <View style={{ backgroundColor: isPublic ? COLORS.purple : COLORS.cardDark, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: isPublic ? COLORS.purple : COLORS.borderColor }}>
                                    <Text style={{ color: isPublic ? COLORS.white : COLORS.lightText, fontSize: 11, fontWeight: '700' }}>
                                        {isPublic ? 'PUBLIC' : 'PRIVATE'}
                                    </Text>
                                </View>
                            </View>
                            
                            {/* EDIT PROFILE BUTTON */}
                            <TouchableOpacity 
                                onPress={() => router.push('/edit-profile')}
                                style={{ width: '100%', backgroundColor: COLORS.cardDark, borderRadius: 25, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: COLORS.borderColor }}
                            >
                                <Text style={{ color: COLORS.white, fontSize: 13, fontWeight: '900', letterSpacing: 1 }}>EDIT PROFILE</Text>
                            </TouchableOpacity>
                        </View>

                        {/* YOUR MEMORY SECTION */}
                        <View style={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: 24 }}>
                            <Text style={{ color: COLORS.white, fontSize: 18, fontWeight: '900', marginBottom: 12 }}>YOUR MEMORY</Text>
                            
                            {todayPost ? (
                                <View style={{ backgroundColor: COLORS.cardDark, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.borderColor }}>
                                    {todayPost.media_url && (
                                        <Image source={{ uri: todayPost.media_url }} style={{ width: '100%', height: 240, resizeMode: 'cover' }} />
                                    )}
                                    <View style={{ padding: 16 }}>
                                        <Text style={{ color: COLORS.purple, fontSize: 10, fontWeight: '900', letterSpacing: 2, marginBottom: 8 }}>
                                            TODAY
                                        </Text>
                                        <Text style={{ color: COLORS.white, fontSize: 14, fontWeight: '700', lineHeight: 20 }}>
                                            {todayPost.post}
                                        </Text>
                                    </View>
                                </View>
                            ) : (
                                <TouchableOpacity 
                                    onPress={() => router.push('/create-post')}
                                    style={{ backgroundColor: COLORS.background, borderRadius: 16, borderWidth: 2, borderStyle: 'dashed', borderColor: COLORS.borderColor, paddingVertical: 40, alignItems: 'center', justifyContent: 'center' }}
                                >
                                    <Ionicons name="camera-outline" size={32} color={COLORS.lightText} style={{ marginBottom: 8 }} />
                                    <Text style={{ color: COLORS.white, fontSize: 13, fontWeight: '700', textAlign: 'center', marginBottom: 4 }}>
                                        CAPTURE YOUR DAY
                                    </Text>
                                    <Text style={{ color: COLORS.lightText, fontSize: 11, fontWeight: '600' }}>
                                        Start your memories
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>

                        {/* MEMORIES SECTION */}
                        {posts.length > 0 && (
                            <View style={{ paddingHorizontal: 16, paddingBottom: 24 }}>
                                <Text style={{ color: COLORS.white, fontSize: 18, fontWeight: '900', marginBottom: 12 }}>
                                    MEMORIES ({posts.length})
                                </Text>
                                {posts.map((post, idx) => (
                                    <View key={post.post_id} style={{ backgroundColor: COLORS.cardDark, borderRadius: 12, overflow: 'hidden', marginBottom: 12, borderWidth: 1, borderColor: COLORS.borderColor }}>
                                        {post.media_url && (
                                            <Image source={{ uri: post.media_url }} style={{ width: '100%', height: 140, resizeMode: 'cover' }} />
                                        )}
                                        <View style={{ padding: 12 }}>
                                            <Text style={{ color: COLORS.purple, fontSize: 9, fontWeight: '900', letterSpacing: 1.5, marginBottom: 6 }}>
                                                {new Date(post.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                                            </Text>
                                            <Text style={{ color: COLORS.white, fontSize: 13, fontWeight: '600', lineHeight: 18 }}>
                                                {post.post.substring(0, 100)}{post.post.length > 100 ? '...' : ''}
                                            </Text>
                                        </View>
                                    </View>
                                ))}
                            </View>
                        )}

                        {/* LOGOUT & DELETE */}
                        <View style={{ paddingHorizontal: 16, gap: 8 }}>
                            <TouchableOpacity 
                                style={{ borderRadius: 12, paddingVertical: 14, alignItems: 'center', borderWidth: 2, borderColor: COLORS.red, backgroundColor: 'rgba(229, 57, 53, 0.1)' }}
                                onPress={handleLogout}
                            >
                                <Text style={{ color: COLORS.red, fontSize: 12, fontWeight: '900', letterSpacing: 1.5 }}>LOGOUT</Text>
                            </TouchableOpacity>

                            <TouchableOpacity 
                                style={{ borderRadius: 12, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: COLORS.red, backgroundColor: 'rgba(229, 57, 53, 0.15)', flexDirection: 'row' }}
                                onPress={handleDeleteAccount}
                                disabled={deletingAccount}
                            >
                                {deletingAccount ? (
                                    <ActivityIndicator color={COLORS.red} size="small" />
                                ) : (
                                    <>
                                        <Ionicons name="trash-bin" size={14} color={COLORS.red} style={{ marginRight: 8 }} />
                                        <Text style={{ color: COLORS.red, fontSize: 11, fontWeight: '900', letterSpacing: 1.5 }}>DELETE ACCOUNT</Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        </View>
                    </>
                )}

                {/* CIRCLE/FRIENDS VIEW */}
                {activeView === 'friends' && (
                    <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
                        {/* FRIENDS/REQUESTS SUB-TABS */}
                        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 20, justifyContent: 'center' }}>
                            {([
                                { key: 'friends', label: `FRIENDS (${regularFriends.length})` },
                                { key: 'inner', label: `INNER FRIENDS (${innerFriends.length})` },
                                { key: 'requests', label: `REQUESTS${friendRequests.length > 0 ? ` (${friendRequests.length})` : ''}` },
                            ] as const).map(({ key, label }) => {
                                const active = friendsView === key;
                                return (
                                    <TouchableOpacity
                                        key={key}
                                        onPress={() => setFriendsView(key)}
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                        style={{
                                            backgroundColor: active ? COLORS.purple : '#1C1C1C',
                                            borderRadius: 20,
                                            paddingHorizontal: 14,
                                            paddingVertical: 7,
                                            borderWidth: 1,
                                            borderColor: active ? COLORS.purple : COLORS.borderColor,
                                        }}
                                    >
                                        <Text style={{ color: active ? '#FFFFFF' : COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 0.8 }}>
                                            {label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {/* FRIENDS LIST */}
                        {(friendsView === 'friends' || friendsView === 'inner') && (
                            <>
                                {displayedFriends.length === 0 ? (
                                    <View style={{ alignItems: 'center', paddingVertical: 40 }}>
                                        <Ionicons name="people-outline" size={32} color={COLORS.lightText} />
                                        <Text style={{ color: COLORS.white, fontSize: 14, fontWeight: '900', marginTop: 12 }}>
                                            {friendsView === 'inner' ? 'NO INNER FRIENDS YET' : 'NO FRIENDS YET'}
                                        </Text>
                                        <Text style={{ color: COLORS.lightText, fontSize: 11, fontWeight: '800', marginTop: 4, textAlign: 'center' }}>
                                            {friendsView === 'inner' ? 'ADD PEOPLE FROM FRIENDS INTO INNER FRIENDS' : 'CONNECT WITH THE BUBBLE COMMUNITY'}
                                        </Text>
                                    </View>
                                ) : (
                                    displayedFriends.map((friend) => (
                                        <View
                                            key={friend.user_id}
                                            style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.cardDark, borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: friend.close ? COLORS.purple : COLORS.borderColor }}
                                        >
                                            <TouchableOpacity
                                                style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
                                                onPress={() => router.push(`/user/${friend.user_id}`)}
                                            >
                                                {friend.profile_picture_url ? (
                                                    <Image
                                                        source={{ uri: friend.profile_picture_url }}
                                                        style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12, resizeMode: 'cover' }}
                                                    />
                                                ) : (
                                                    <View style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12, backgroundColor: COLORS.background, borderWidth: 1, borderColor: COLORS.borderColor, justifyContent: 'center', alignItems: 'center' }}>
                                                        <Ionicons name="person" size={22} color={COLORS.lightText} />
                                                    </View>
                                                )}
                                                <Text style={{ flex: 1, color: COLORS.white, fontSize: 14, fontWeight: '900', letterSpacing: 0.3 }}>
                                                    @{friend.username}
                                                </Text>
                                            </TouchableOpacity>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 8 }}>
                                                <TouchableOpacity
                                                    onPress={() => toggleInnerCircle(friend.user_id, !!friend.close)}
                                                    style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: friend.close ? COLORS.purple : 'transparent', borderWidth: 1, borderColor: COLORS.purple }}
                                                >
                                                    <Text style={{ color: friend.close ? COLORS.white : COLORS.purple, fontSize: 10, fontWeight: '900' }}>
                                                        {friend.close ? 'REMOVE' : '+ INNER'}
                                                    </Text>
                                                </TouchableOpacity>

                                                {friendsView === 'friends' && (
                                                    <TouchableOpacity
                                                        onPress={() => handleRemoveFriend(friend.user_id)}
                                                        style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: 'transparent', borderWidth: 1, borderColor: COLORS.red }}
                                                    >
                                                        <Text style={{ color: COLORS.red, fontSize: 10, fontWeight: '900' }}>
                                                            REMOVE
                                                        </Text>
                                                    </TouchableOpacity>
                                                )}
                                            </View>
                                        </View>
                                    ))
                                )}
                            </>
                        )}

                        {/* REQUESTS LIST */}
                        {friendsView === 'requests' && (
                            <>
                                {friendRequests.length === 0 ? (
                                    <View style={{ alignItems: 'center', paddingVertical: 40 }}>
                                        <Ionicons name="checkmark-circle-outline" size={32} color={COLORS.lightText} />
                                        <Text style={{ color: COLORS.white, fontSize: 14, fontWeight: '900', marginTop: 12 }}>ALL CAUGHT UP</Text>
                                        <Text style={{ color: COLORS.lightText, fontSize: 11, fontWeight: '800', marginTop: 4 }}>NO PENDING REQUESTS</Text>
                                    </View>
                                ) : (
                                    friendRequests.map((request) => (
                                        <View
                                            key={request.user_id}
                                            style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.cardDark, borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: COLORS.borderColor }}
                                        >
                                            {request.profile_picture_url ? (
                                                <Image
                                                    source={{ uri: request.profile_picture_url }}
                                                    style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12, resizeMode: 'cover' }}
                                                />
                                            ) : (
                                                <View style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12, backgroundColor: COLORS.background, borderWidth: 1, borderColor: COLORS.borderColor, justifyContent: 'center', alignItems: 'center' }}>
                                                    <Ionicons name="person" size={22} color={COLORS.lightText} />
                                                </View>
                                            )}
                                            <Text style={{ flex: 1, color: COLORS.white, fontSize: 14, fontWeight: '900', letterSpacing: 0.3 }}>
                                                @{request.username}
                                            </Text>
                                            <View style={{ flexDirection: 'row', gap: 6 }}>
                                                <TouchableOpacity
                                                    style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.purple, justifyContent: 'center', alignItems: 'center' }}
                                                    onPress={() => handleAcceptRequest(request.user_id)}
                                                >
                                                    <Ionicons name="checkmark" size={14} color={COLORS.white} />
                                                </TouchableOpacity>
                                                <TouchableOpacity
                                                    style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.red, justifyContent: 'center', alignItems: 'center' }}
                                                    onPress={() => handleDeclineRequest(request.user_id)}
                                                >
                                                    <Ionicons name="close" size={14} color={COLORS.white} />
                                                </TouchableOpacity>
                                            </View>
                                        </View>
                                    ))
                                )}
                            </>
                        )}
                    </View>
                )}

                {/* MY EVENTS VIEW */}
                {activeView === 'events' && (
                    <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
                        {/* CREATED/PARTICIPATING SUB-TABS */}
                        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16, justifyContent: 'center' }}>
                            {([
                                { key: 'created', label: `CREATED (${mergedCreatedEvents.length})` },
                                { key: 'participating', label: `PARTICIPATING (${participatingEvents.length})` },
                            ] as const).map(({ key, label }) => {
                                const active = myEventsMode === key;
                                return (
                                    <TouchableOpacity
                                        key={key}
                                        onPress={() => setMyEventsMode(key)}
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                        style={{
                                            backgroundColor: active ? COLORS.purple : '#1C1C1C',
                                            borderRadius: 20,
                                            paddingHorizontal: 14,
                                            paddingVertical: 7,
                                            borderWidth: 1,
                                            borderColor: active ? COLORS.purple : COLORS.borderColor,
                                        }}
                                    >
                                        <Text style={{ color: active ? '#FFFFFF' : COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 0.8 }}>
                                            {label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {myEventsMode === 'created' && (
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={{ gap: 10, marginBottom: 20, paddingHorizontal: 4 }}
                            >
                                {([
                                    { key: 'CLOSE_CIRCLE', label: `CLOSE CIRCLE (${myEvents.filter((ev) => getMyEventVisibility(ev) === 'CLOSE_CIRCLE').length})` },
                                    { key: 'FRIEND_CIRCLE', label: `FRIEND CIRCLE (${myEvents.filter((ev) => getMyEventVisibility(ev) === 'FRIEND_CIRCLE').length})` },
                                    { key: 'GLOBAL_BUBBLE', label: `GLOBAL BUBBLE (${myEvents.filter((ev) => getMyEventVisibility(ev) === 'GLOBAL_BUBBLE').length})` },
                                ] as const).map(({ key, label }) => {
                                    const active = myEventsVisibility === key;
                                    return (
                                        <TouchableOpacity
                                            key={key}
                                            onPress={() => setMyEventsVisibility(key)}
                                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                            style={{
                                                backgroundColor: active ? COLORS.purple : '#1C1C1C',
                                                borderRadius: 20,
                                                paddingHorizontal: 14,
                                                paddingVertical: 7,
                                                borderWidth: 1,
                                                borderColor: active ? COLORS.purple : COLORS.borderColor,
                                            }}
                                        >
                                            <Text style={{ color: active ? '#FFFFFF' : COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 0.8 }}>
                                                {label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        )}

                        {myEventsMode === 'participating' && (
                            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 20, justifyContent: 'center' }}>
                                {([
                                    { key: 'SPONTANEOUS', label: `SPONTANEOUS (${participatingEvents.filter((ev) => ev.event_type === 'SPONTANEOUS').length})` },
                                    { key: 'LONG_PLAN', label: `LONG PLAN (${participatingEvents.filter((ev) => ev.event_type === 'LONG_PLAN').length})` },
                                ] as const).map(({ key, label }) => {
                                    const active = participatingEventsView === key;
                                    return (
                                        <TouchableOpacity
                                            key={key}
                                            onPress={() => setParticipatingEventsView(key)}
                                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                            style={{
                                                backgroundColor: active ? COLORS.purple : '#1C1C1C',
                                                borderRadius: 20,
                                                paddingHorizontal: 14,
                                                paddingVertical: 7,
                                                borderWidth: 1,
                                                borderColor: active ? COLORS.purple : COLORS.borderColor,
                                            }}
                                        >
                                            <Text style={{ color: active ? '#FFFFFF' : COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 0.8 }}>
                                                {label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        )}

                        {loading ? (
                            <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 20 }} />
                        ) : displayedMyEvents.length === 0 ? (
                            <View style={{ alignItems: 'center', paddingVertical: 40 }}>
                                <Ionicons name="calendar-outline" size={32} color={COLORS.lightText} />
                                <Text style={{ color: COLORS.white, fontSize: 14, fontWeight: '900', marginTop: 12 }}>
                                    {myEventsMode === 'created'
                                        ? `NO ${myEventsVisibility === 'CLOSE_CIRCLE' ? 'CLOSE CIRCLE' : myEventsVisibility === 'FRIEND_CIRCLE' ? 'FRIEND CIRCLE' : 'GLOBAL BUBBLE'} EVENTS`
                                        : `NO ${participatingEventsView === 'SPONTANEOUS' ? 'SPONTANEOUS' : 'LONG PLAN'} PARTICIPATING EVENTS`}
                                </Text>
                                <Text style={{ color: COLORS.lightText, fontSize: 11, fontWeight: '800', marginTop: 4 }}>
                                    {myEventsMode === 'created'
                                        ? `CREATE A ${myEventsVisibility === 'CLOSE_CIRCLE' ? 'CLOSE CIRCLE' : myEventsVisibility === 'FRIEND_CIRCLE' ? 'FRIEND CIRCLE' : 'GLOBAL BUBBLE'} EVENT`
                                        : `ATTEND A ${participatingEventsView === 'SPONTANEOUS' ? 'SPONTANEOUS' : 'LONG PLAN'} EVENT TO SEE IT HERE`}
                                </Text>
                            </View>
                        ) : (
                            displayedMyEvents.map((ev) => (
                                <TouchableOpacity
                                    key={ev.event_id}
                                    activeOpacity={!ev.deleted_by_creator ? 0.8 : 1}
                                    disabled={!!ev.deleted_by_creator}
                                    onPress={() => openEventDetailModal(ev)}
                                    style={{
                                        backgroundColor: COLORS.cardDark,
                                        borderRadius: 12,
                                        borderWidth: 1,
                                        borderColor: COLORS.borderColor,
                                        overflow: 'hidden',
                                        marginBottom: 12,
                                    }}
                                >
                                    <View style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        borderBottomWidth: 1,
                                        borderBottomColor: COLORS.borderColor,
                                        paddingHorizontal: 12,
                                        paddingVertical: 10,
                                    }}>
                                        <View style={{
                                            width: 8,
                                            height: 8,
                                            borderRadius: 4,
                                            backgroundColor: ev.event_type === 'SPONTANEOUS' ? COLORS.purple : COLORS.lightText,
                                            marginRight: 8,
                                        }} />
                                        <Text style={{ color: COLORS.lightText, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 }}>
                                            {ev.event_type === 'SPONTANEOUS' ? 'LIVE PING // SPONTANEOUS' : 'PING // LONG PLAN'}
                                        </Text>
                                    </View>

                                    <View style={{ padding: 12 }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                                            <Text style={{ color: COLORS.white, fontSize: 14, fontWeight: '900' }}>
                                                {ev.title.toUpperCase()}
                                            </Text>
                                            {ev.deleted_by_creator ? (
                                                <Text style={{ color: COLORS.red, fontSize: 10, fontWeight: '900', letterSpacing: 0.8 }}>
                                                    DELETED BY CREATOR
                                                </Text>
                                            ) : null}
                                        </View>

                                        {ev.description ? (
                                            <Text style={{ color: COLORS.lightText, fontSize: 12, fontWeight: '600', lineHeight: 18, marginBottom: 10 }}>
                                                {ev.description}
                                            </Text>
                                        ) : null}

                                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                                            <Ionicons name="location-outline" size={12} color={COLORS.lightText} />
                                            <Text style={{ color: COLORS.lightText, fontSize: 11, fontWeight: '700', marginLeft: 6 }}>
                                                {(ev.place ? formatPlace(ev.place) : '').toUpperCase()}
                                            </Text>
                                        </View>

                                        <Text style={{ color: COLORS.lightText, fontSize: 11, fontWeight: '700', marginBottom: 8 }}>
                                            {new Date(ev.start_time).toLocaleTimeString('en-US', {
                                                hour: '2-digit', minute: '2-digit', timeZone: 'UTC'
                                            })} UTC
                                            {ev.event_type === 'LONG_PLAN' && ` · ${new Date(ev.start_time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase()}`}
                                        </Text>

                                        {ev.participant_limit !== undefined && ev.participant_limit > 0 ? (
                                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                                <View style={{
                                                    backgroundColor: 'rgba(139,44,255,0.12)',
                                                    borderWidth: 1,
                                                    borderColor: 'rgba(139,44,255,0.25)',
                                                    borderRadius: 999,
                                                    paddingHorizontal: 10,
                                                    paddingVertical: 5,
                                                }}>
                                                    <Text style={{ color: COLORS.white, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 }}>
                                                        PARTICIPANT LIMIT: {ev.participant_limit}
                                                    </Text>
                                                </View>
                                            </View>
                                        ) : null}
                                    </View>
                                </TouchableOpacity>
                            ))
                        )}
                    </View>
                )}
            </ScrollView>

            <EventDetailModal
                event={selectedEventForDetail}
                currentUserId={user?.user_id}
                currentUsername={user?.username}
                token={user?.token}
                isParticipating={myEventsMode === 'participating'}
                onClose={() => setSelectedEventForDetail(null)}
                onDelete={handleDeleteFromModal}
                onLeave={handleLeaveFromModal}
                onChatPress={() => {
                    const chatId = selectedEventForDetail?.chat_id;
                    if (!chatId) {
                        console.warn('Missing chat_id! Cannot route to chat.');
                        Alert.alert('Error', 'Chat is still initializing. Please try again in a moment.');
                        return;
                    }
                    setSelectedEventForDetail(null);
                    router.push(`/chat/${chatId}` as any);
                }}
                onParticipantPress={(uid) => {
                    setSelectedEventForDetail(null);
                    router.push(`/user/${uid}`);
                }}
                onEventUpdated={(updated) => {
                    setSelectedEventForDetail(updated);
                    setMyEvents(prev => prev.map(e =>
                        e.event_id === updated.event_id
                            ? {
                                ...e,
                                title: updated.title,
                                description: updated.description,
                                place: updated.place,
                                location_lat: updated.location_lat,
                                location_lon: updated.location_lon,
                                start_time: updated.start_time,
                                participant_limit: updated.participant_limit,
                                visibility: updated.visibility,
                            }
                            : e
                    ));
                }}
            />
        </SafeAreaView>
    );
}