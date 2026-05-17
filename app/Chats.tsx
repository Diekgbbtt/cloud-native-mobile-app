import React, { useState, useEffect, useCallback } from 'react';
import {
    View,
    Text,
    ScrollView,
    Image,
    StyleSheet,
    TouchableOpacity,
    ActivityIndicator,
    FlatList,
    Modal,
    TextInput,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { authenticatedFetch } from '@/utils/apiClient';
import storageClient from '@/utils/storageClient';
import { BubbleColors } from '@/constants/theme';

// ==========================================
// BUBBLE ELECTRIC BRAND PALETTE
// ==========================================
const COLORS = BubbleColors;

interface ChatItem {
    chat_id: string;
    type: 'DIRECT' | 'GROUP';
    participants: string[];
    chat_name?: string;
    event_id?: string;
    created_at: string;
    last_message?: string;
    last_message_time?: string;
}

interface Friend {
    user_id: string;
    username: string;
    first_name: string;
    last_name: string;
    profile_picture_url?: string;
}

export default function Chats() {
    const router = useRouter();
    const { user } = useAuth();
    const { showToast } = useToast();
    const insets = useSafeAreaInsets();

    const [chats, setChats] = useState<ChatItem[]>([]);
    const [friends, setFriends] = useState<Friend[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [showNewChatModal, setShowNewChatModal] = useState(false);
    const [selectedFriends, setSelectedFriends] = useState<string[]>([]);
    const [groupName, setGroupName] = useState<string>('');
    const [searchQuery, setSearchQuery] = useState('');
    const [creatingChatWithUserId, setCreatingChatWithUserId] = useState<string | null>(null);
    const [unreadChats, setUnreadChats] = useState<Set<string>>(new Set());
    const [activeTab, setActiveTab] = useState<'personal' | 'events'>('personal');

    // Auto-reload chats and friends when screen is focused
    useFocusEffect(
        useCallback(() => {
            loadChats();
            loadFriends();
        }, [user?.user_id, user?.token])
    );

    const loadChats = async () => {
        if (!user?.user_id || !user?.token) {
            setIsLoading(false);
            return;
        }

        setIsLoading(true);
        try {
            const data = await authenticatedFetch(
                `/chat/list?user_id=${user.user_id}`,
                user.token
            );
            const chatList: ChatItem[] = data.chats || [];
            chatList.sort((a, b) => {
                const aTime = a.last_message_time || a.created_at;
                const bTime = b.last_message_time || b.created_at;
                return new Date(bTime).getTime() - new Date(aTime).getTime();
            });
            setChats(chatList);
            await loadUnreadStatus(chatList);
        } catch (error: any) {
            console.error('[CHATS] Error loading chats:', error);
            // Don't show toast for network errors on load
            if (!error.message.includes('Failed to fetch')) {
                showToast(error.message || 'Failed to load chats', 'error');
            }
        } finally {
            setIsLoading(false);
        }
    };

    const loadFriends = async () => {
        if (!user?.user_id || !user?.token) return;

        try {
            const data = await authenticatedFetch(
                `/social/enriched-friends?user_id=${user.user_id}`,
                user.token
            );
            setFriends(data.friends || []);
        } catch (error: any) {
            showToast(error.message || 'Failed to load friends', 'error');
        }
    };

    const loadUnreadStatus = async (chatList: ChatItem[]) => {
        const unread = new Set<string>();
        await Promise.all(
            chatList.map(async (chat) => {
                if (!chat.last_message_time) return;
                try {
                    const lastRead = await storageClient.getItem(`chat_read_${chat.chat_id}`);
                    if (!lastRead || new Date(chat.last_message_time) > new Date(lastRead)) {
                        unread.add(chat.chat_id);
                    }
                } catch {
                    // non-critical — skip on storage error
                }
            })
        );
        setUnreadChats(new Set(unread));
    };

    const handleOpenNewChatModal = async () => {
        setShowNewChatModal(true);
        await loadFriends();
    };

    const handleStartDirectChat = async (friendId: string) => {
        if (!user?.user_id || !user?.token) {
            console.warn('[CHATS] Missing user or token');
            return;
        }

        console.log(`[CHATS] Starting direct chat with friend: ${friendId}`);
        setCreatingChatWithUserId(friendId);
        try {
            console.log(`[CHATS] Calling /chat/direct?user_id=${user.user_id}`);
            const result = await authenticatedFetch(
                `/chat/direct?user_id=${user.user_id}`,
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        target_user_id: friendId,
                    }),
                }
            );

            console.log('[CHATS] API Response:', result);
            const chatId = result?.chat_id;
            console.log(`[CHATS] Chat ID from response: ${chatId}`);

            if (chatId) {
                console.log(`[CHATS] Navigating to chat/${chatId}`);
                setShowNewChatModal(false);
                setSearchQuery('');
                // Use replace() instead of push() to avoid keeping modal in the stack
                router.replace(`/chat/${chatId}`);
                console.log('[CHATS] Navigation called');
            } else {
                console.error('[CHATS] No chat_id in response');
                showToast('Failed to create chat - no ID returned', 'error');
            }
        } catch (error: any) {
            console.error('[CHATS] Error starting direct chat:', error);
            console.error('[CHATS] Error message:', error.message);
            console.error('[CHATS] Error stack:', error.stack);
            showToast(error.message || 'Failed to start chat', 'error');
        } finally {
            setCreatingChatWithUserId(null);
        }
    };

    const toggleSelectFriend = (friendId: string) => {
        setSelectedFriends(prev => {
            if (prev.includes(friendId)) return prev.filter(id => id !== friendId);
            return [...prev, friendId];
        });
    };

    const handleStartChat = async () => {
        if (!user?.user_id || !user?.token) return;

        if (selectedFriends.length === 0) return;

        // Single selection: start or fetch direct chat
        if (selectedFriends.length === 1) {
            await handleStartDirectChat(selectedFriends[0]);
            return;
        }

        // Group chat: require a name (allow default)
        const payload = {
            participant_ids: selectedFriends,
            chat_name: groupName?.trim() || null,
        };

        try {
            const result = await authenticatedFetch(
                `/chat/group?user_id=${user.user_id}`,
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify(payload),
                }
            );

            const chatId = result?.chat_id;
            if (chatId) {
                setShowNewChatModal(false);
                setSearchQuery('');
                setSelectedFriends([]);
                setGroupName('');
                router.replace(`/chat/${chatId}`);
            } else {
                showToast('Failed to create chat', 'error');
            }
        } catch (error: any) {
            console.error('[CHATS] Error creating group chat:', error);
            showToast(error.message || 'Failed to create group chat', 'error');
        }
    };

    const filteredFriends = friends.filter(f =>
        (f.username?.toLowerCase() ?? '').includes(searchQuery.toLowerCase()) ||
        (f.first_name?.toLowerCase() ?? '').includes(searchQuery.toLowerCase()) ||
        (f.last_name?.toLowerCase() ?? '').includes(searchQuery.toLowerCase())
    );

    const handleChatPress = (chat: ChatItem) => {
        router.push(`/chat/${chat.chat_id}`);
    };

    const renderChatItem = useCallback(({ item }: { item: ChatItem }) => {
        const isUnread = unreadChats.has(item.chat_id);
        let displayName = item.chat_name || 'Chat';
        let displayImage = '';

        if (item.type === 'DIRECT' && item.participants.length === 2) {
            const otherUserId = item.participants.find(id => id !== user?.user_id);
            const friend = friends.find(f => f.user_id === otherUserId);
            displayName = friend ? `${friend.first_name} ${friend.last_name}` : 'Direct Chat';
            displayImage = friend?.profile_picture_url || '';
        }

        return (
            <TouchableOpacity
                key={item.chat_id}
                style={[styles.chatRow, isUnread && styles.chatRowUnread]}
                onPress={() => handleChatPress(item)}
                activeOpacity={0.7}
            >
                {/* Avatar with unread dot */}
                <View style={styles.chatImageContainer}>
                    {displayImage ? (
                        <Image source={{ uri: displayImage }} style={styles.chatImage} />
                    ) : (
                        <View style={[styles.chatImage, styles.chatImagePlaceholder]}>
                            {item.type === 'GROUP' ? (
                                <Ionicons name="people" size={32} color={COLORS.primary} />
                            ) : (
                                <Ionicons name="person" size={32} color={COLORS.primary} />
                            )}
                        </View>
                    )}
                    {isUnread && <View style={styles.unreadDot} />}
                </View>

                <View style={styles.chatRowContent}>
                    <View style={styles.chatRowHeader}>
                        <Text
                            style={[styles.chatTitle, isUnread && styles.chatTitleUnread]}
                            numberOfLines={1}
                        >
                            {displayName}
                        </Text>
                        <View style={styles.chatTimeRow}>
                            <Text style={[styles.chatTime, isUnread && styles.chatTimeUnread]}>
                                {item.last_message_time ? new Date(item.last_message_time).toLocaleDateString() : ''}
                            </Text>
                            {isUnread && <View style={styles.unreadBadge} />}
                        </View>
                    </View>

                    {item.type === 'GROUP' && (
                        <View style={styles.membersRow}>
                            <View style={styles.pillMini}>
                                <Text style={styles.membersText}>{item.participants.length} Members</Text>
                            </View>
                        </View>
                    )}

                    {item.last_message && (
                        <Text
                            style={[styles.latestMessage, isUnread && styles.latestMessageUnread]}
                            numberOfLines={1}
                        >
                            {item.last_message.length > 40
                                ? `${item.last_message.slice(0, 37)}...`
                                : item.last_message}
                        </Text>
                    )}
                </View>
            </TouchableOpacity>
        );
    }, [friends, user?.user_id, unreadChats]);

    const renderFriendItem = useCallback(({ item }: { item: Friend }) => {
        const isLoadingThisFriend = creatingChatWithUserId === item.user_id;
        const isSelected = selectedFriends.includes(item.user_id);
        return (
            <TouchableOpacity
                key={item.user_id}
                style={[styles.friendRow, isLoadingThisFriend && styles.friendRowLoading]}
                onPress={() => toggleSelectFriend(item.user_id)}
                disabled={isLoadingThisFriend}
                activeOpacity={isLoadingThisFriend ? 1 : 0.7}
            >
                {item.profile_picture_url ? (
                    <Image source={{ uri: item.profile_picture_url }} style={styles.friendAvatar} />
                ) : (
                    <View style={[styles.friendAvatar, styles.friendAvatarPlaceholder]}>
                        <Ionicons name="person" size={24} color={COLORS.primary} />
                    </View>
                )}
                <View style={{ flex: 1 }}>
                    <Text style={styles.friendName}>{item.first_name} {item.last_name}</Text>
                    <Text style={styles.friendUsername}>@{item.username}</Text>
                </View>
                {isLoadingThisFriend ? (
                    <ActivityIndicator size="small" color={COLORS.primary} />
                ) : isSelected ? (
                    <Ionicons name="checkmark-circle" size={22} color={COLORS.primary} />
                ) : (
                    <Ionicons name="chevron-forward" size={20} color={COLORS.textSecondary} />
                )}
            </TouchableOpacity>
        );
    }, [creatingChatWithUserId, selectedFriends]);

    return (
        <SafeAreaView style={styles.container}>
            {/* Persistent header — always visible regardless of load state */}
            <View style={styles.screenHeader}>
                <TouchableOpacity
                    onPress={() => router.back()}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                    <Ionicons name="chevron-back" size={28} color={COLORS.primary} />
                </TouchableOpacity>
                <Text style={styles.screenHeaderTitle}>Chats</Text>
                {/* Right spacer keeps the title visually centered */}
                <View style={{ width: 28 }} />
            </View>

            {isLoading ? (
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color={COLORS.primary} />
                    <Text style={styles.loadingText}>Loading chats...</Text>
                </View>
            ) : (
                <>
                    {chats.length === 0 ? (
                        <ScrollView contentContainerStyle={styles.emptyContainer}>
                            <Ionicons name="chatbubbles-outline" size={80} color={COLORS.textGrey} />
                            <Text style={styles.emptyTitle}>No chats yet</Text>
                            <Text style={styles.emptyMessage}>
                                Start a conversation with a friend by tapping the button below
                            </Text>
                            <TouchableOpacity
                                style={styles.emptyButton}
                                onPress={handleOpenNewChatModal}
                            >
                                <Ionicons name="chatbubble-outline" size={20} color={COLORS.text} />
                                <Text style={styles.emptyButtonText}>Start a chat</Text>
                            </TouchableOpacity>
                        </ScrollView>
                    ) : (() => {
                        const personalChats = chats.filter(c => c.type === 'DIRECT' || (c.type === 'GROUP' && !c.event_id));
                        const eventChats = chats.filter(c => c.type === 'GROUP' && !!c.event_id);
                        const personalUnread = personalChats.filter(c => unreadChats.has(c.chat_id)).length;
                        const eventUnread = eventChats.filter(c => unreadChats.has(c.chat_id)).length;
                        const displayed = activeTab === 'personal' ? personalChats : eventChats;

                        return (
                            <>
                                {/* Tab toggle */}
                                <View style={styles.tabRow}>
                                    <TouchableOpacity
                                        style={[styles.tab, activeTab === 'personal' && styles.tabActive]}
                                        onPress={() => setActiveTab('personal')}
                                        activeOpacity={0.7}
                                    >
                                        <Text style={[styles.tabText, activeTab === 'personal' && styles.tabTextActive]}>
                                            PERSONAL
                                        </Text>
                                        {personalUnread > 0 && (
                                            <View style={styles.tabBadge}>
                                                <Text style={styles.tabBadgeText}>{personalUnread}</Text>
                                            </View>
                                        )}
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={[styles.tab, activeTab === 'events' && styles.tabActive]}
                                        onPress={() => setActiveTab('events')}
                                        activeOpacity={0.7}
                                    >
                                        <Text style={[styles.tabText, activeTab === 'events' && styles.tabTextActive]}>
                                            EVENT CHATS
                                        </Text>
                                        {eventUnread > 0 && (
                                            <View style={styles.tabBadge}>
                                                <Text style={styles.tabBadgeText}>{eventUnread}</Text>
                                            </View>
                                        )}
                                    </TouchableOpacity>
                                </View>

                                <FlatList
                                    data={displayed}
                                    renderItem={renderChatItem}
                                    keyExtractor={(item) => item.chat_id}
                                    contentContainerStyle={styles.listContent}
                                    scrollIndicatorInsets={{ right: 1 }}
                                    ListEmptyComponent={
                                        <View style={styles.emptyTabContainer}>
                                            <Ionicons name="chatbubbles-outline" size={48} color={COLORS.textGrey} />
                                            <Text style={styles.emptyTabText}>
                                                {activeTab === 'personal' ? 'No personal chats yet' : 'No event chats yet'}
                                            </Text>
                                        </View>
                                    }
                                />
                            </>
                        );
                    })()}

                    {/* Floating Action Button */}
                    <TouchableOpacity
                        style={styles.fab}
                        onPress={handleOpenNewChatModal}
                    >
                        <Ionicons name="add" size={32} color={COLORS.text} />
                    </TouchableOpacity>

                    {/* New Chat Modal */}
                    <Modal
                        visible={showNewChatModal}
                        animationType="slide"
                        transparent={false}
                        onRequestClose={() => setShowNewChatModal(false)}
                    >
                        <SafeAreaView style={styles.modalContainer}>
                            {/* Modal Header with Safe Area Insets */}
                            <View style={[styles.modalHeader, { paddingTop: insets.top }]}>
                                <TouchableOpacity
                                    onPress={() => {
                                        setShowNewChatModal(false);
                                        setSearchQuery('');
                                    }}
                                    style={styles.closeButton}
                                >
                                    <Text style={styles.closeButtonText}>Close</Text>
                                </TouchableOpacity>
                                <Text style={styles.modalTitle}>New Chat</Text>
                                <View style={{ width: 32 }} />
                            </View>

                            {/* Search Bar */}
                            <View style={styles.searchContainer}>
                                <Ionicons name="search" size={20} color={COLORS.textGrey} />
                                <TextInput
                                    style={styles.searchInput}
                                    placeholder="Search friends..."
                                    placeholderTextColor={COLORS.textGrey}
                                    value={searchQuery}
                                    onChangeText={setSearchQuery}
                                />
                            </View>

                            {/* Group name input for multi-select */}
                            {selectedFriends.length >= 2 && (
                                <View style={{ paddingHorizontal: 16, marginBottom: 8 }}>
                                    <TextInput
                                        placeholder="Group name (optional)"
                                        placeholderTextColor={COLORS.textGrey}
                                        value={groupName}
                                        onChangeText={setGroupName}
                                        style={{
                                            backgroundColor: COLORS.surface,
                                            paddingHorizontal: 12,
                                            paddingVertical: 10,
                                            borderRadius: 12,
                                            color: COLORS.text,
                                            borderWidth: 1,
                                            borderColor: COLORS.border,
                                        }}
                                    />
                                </View>
                            )}

                            {/* Friends List */}
                            {filteredFriends.length === 0 ? (
                                <View style={styles.emptyFriendsContainer}>
                                    <Text style={styles.emptyFriendsText}>
                                        {searchQuery ? 'No friends found' : 'No friends yet'}
                                    </Text>
                                </View>
                            ) : (
                                <FlatList
                                    data={filteredFriends}
                                    renderItem={renderFriendItem}
                                    keyExtractor={(item) => item.user_id}
                                    contentContainerStyle={styles.friendsListContent}
                                />
                            )}
                            {/* Modal action row */}
                            <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: COLORS.border }}>
                                <TouchableOpacity
                                    style={{
                                        backgroundColor: selectedFriends.length ? COLORS.primary : COLORS.surface,
                                        paddingVertical: 12,
                                        borderRadius: 12,
                                        alignItems: 'center',
                                    }}
                                    disabled={selectedFriends.length === 0}
                                    onPress={handleStartChat}
                                >
                                    <Text style={{ color: selectedFriends.length ? COLORS.text : COLORS.textGrey, fontWeight: '700' }}>
                                        Start Chat
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </SafeAreaView>
                    </Modal>
                </>
            )}
        </SafeAreaView>
    );
}

// ==========================================
// STYLES
// ==========================================
const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        fontSize: 14,
        color: COLORS.textSecondary,
        marginTop: 12,
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 20,
    },
    emptyTitle: {
        fontSize: 24,
        fontWeight: '900',
        color: COLORS.text,
        marginTop: 20,
        letterSpacing: -0.5,
    },
    emptyMessage: {
        fontSize: 14,
        color: COLORS.textSecondary,
        textAlign: 'center',
        marginTop: 12,
        marginBottom: 32,
    },
    emptyButton: {
        backgroundColor: COLORS.primary,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 24,
        paddingVertical: 14,
        borderRadius: 20,
    },
    emptyButtonText: {
        fontSize: 15,
        fontWeight: '900',
        color: COLORS.text,
        letterSpacing: 0.5,
    },

    listContent: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 100,
    },

    screenHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.border,
    },
    screenHeaderTitle: {
        fontSize: 18,
        fontWeight: '900',
        color: COLORS.text,
        letterSpacing: -0.5,
    },

    chatRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 20,
        paddingHorizontal: 0,
    },
    chatRowUnread: {
        backgroundColor: 'rgba(139, 44, 255, 0.07)',
        borderRadius: 16,
        paddingHorizontal: 8,
        marginHorizontal: -8,
        paddingVertical: 4,
        marginVertical: -4,
    },
    chatImageContainer: {
        marginRight: 12,
        position: 'relative',
    },
    chatImage: {
        width: 64,
        height: 64,
        borderRadius: 20,
        borderWidth: 2,
        borderColor: COLORS.border,
    },
    chatImagePlaceholder: {
        backgroundColor: COLORS.surface,
        justifyContent: 'center',
        alignItems: 'center',
    },

    chatRowContent: {
        flex: 1,
    },
    chatRowHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 4,
    },
    chatTitle: {
        color: COLORS.text,
        fontSize: 16,
        fontWeight: '900',
        flex: 1,
        paddingRight: 10,
        letterSpacing: -0.5,
    },
    chatTitleUnread: {
        color: COLORS.text,
        fontWeight: '900',
    },
    chatTimeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    chatTime: {
        color: COLORS.textSecondary,
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.5,
    },
    chatTimeUnread: {
        color: COLORS.primary,
    },
    unreadDot: {
        position: 'absolute',
        top: -2,
        right: -2,
        width: 14,
        height: 14,
        borderRadius: 7,
        backgroundColor: COLORS.primary,
        borderWidth: 2,
        borderColor: COLORS.background,
    },
    unreadBadge: {
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: COLORS.primary,
    },
    latestMessageUnread: {
        color: COLORS.text,
        fontWeight: '600',
    },

    membersRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 8,
    },
    pillMini: {
        backgroundColor: COLORS.surface,
        borderRadius: 12,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderWidth: 1,
        borderColor: COLORS.border,
    },
    membersText: {
        fontSize: 10,
        fontWeight: '700',
        color: COLORS.textSecondary,
        letterSpacing: 1,
    },

    latestMessage: {
        color: COLORS.textSecondary,
        fontSize: 12,
        fontWeight: '500',
    },

    // FAB
    fab: {
        position: 'absolute',
        bottom: 32,
        right: 32,
        width: 60,
        height: 60,
        borderRadius: 30,
        backgroundColor: COLORS.primary,
        justifyContent: 'center',
        alignItems: 'center',
        shadowColor: COLORS.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.4,
        shadowRadius: 8,
        elevation: 8,
    },

    // Modal
    modalContainer: {
        flex: 1,
        backgroundColor: COLORS.background,
        display: 'flex',
        flexDirection: 'column',
    },
    modalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 10,
        backgroundColor: COLORS.background,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.border,
    },
    closeButton: {
        padding: 8,
    },
    closeButtonText: {
        fontSize: 16,
        color: COLORS.primary,
        fontWeight: '600',
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '600',
        color: COLORS.text,
        letterSpacing: -0.5,
    },

    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 16,
        marginVertical: 12,
        paddingHorizontal: 16,
        backgroundColor: COLORS.surface,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: COLORS.border,
        gap: 8,
    },
    searchInput: {
        flex: 1,
        color: COLORS.text,
        fontSize: 14,
        paddingVertical: 12,
    },

    emptyFriendsContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 16,
    },
    emptyFriendsText: {
        fontSize: 16,
        color: COLORS.textSecondary,
    },

    friendsListContent: {
        paddingHorizontal: 16,
        paddingVertical: 12,
        paddingBottom: 20,
    },
    friendRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 12,
        marginBottom: 8,
        backgroundColor: COLORS.surface,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: COLORS.border,
    },
    friendRowLoading: {
        opacity: 0.6,
    },
    friendAvatar: {
        width: 48,
        height: 48,
        borderRadius: 24,
        marginRight: 12,
    },
    friendAvatarPlaceholder: {
        backgroundColor: COLORS.surfaceLight,
        justifyContent: 'center',
        alignItems: 'center',
    },
    friendName: {
        fontSize: 16,
        fontWeight: '600',
        color: COLORS.text,
    },
    friendUsername: {
        fontSize: 12,
        color: COLORS.textSecondary,
        marginTop: 2,
    },

    sectionHeader: {
        marginBottom: 12,
        marginTop: 8,
    },
    sectionDivider: {
        height: 1,
        backgroundColor: COLORS.border,
        marginBottom: 10,
    },
    sectionLabelRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    sectionLabel: {
        fontSize: 10,
        fontWeight: '900',
        color: COLORS.textSecondary,
        letterSpacing: 2,
    },
    sectionBadge: {
        backgroundColor: COLORS.primary,
        borderRadius: 10,
        minWidth: 20,
        height: 20,
        paddingHorizontal: 6,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sectionBadgeText: {
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.text,
    },

    tabRow: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginVertical: 12,
        backgroundColor: COLORS.surface,
        borderRadius: 16,
        padding: 4,
        borderWidth: 1,
        borderColor: COLORS.border,
    },
    tab: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        borderRadius: 12,
        gap: 6,
    },
    tabActive: {
        backgroundColor: COLORS.primary,
    },
    tabText: {
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1,
        color: COLORS.textSecondary,
    },
    tabTextActive: {
        color: COLORS.text,
    },
    tabBadge: {
        backgroundColor: COLORS.text,
        borderRadius: 8,
        minWidth: 18,
        height: 18,
        paddingHorizontal: 5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    tabBadgeText: {
        fontSize: 10,
        fontWeight: '900',
        color: COLORS.primary,
    },
    emptyTabContainer: {
        alignItems: 'center',
        paddingTop: 60,
        gap: 12,
    },
    emptyTabText: {
        fontSize: 14,
        fontWeight: '700',
        color: COLORS.textSecondary,
    },
});

