import { useState, useRef, useEffect, useCallback } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    TextInput,
    KeyboardAvoidingView,
    Platform,
    FlatList,
    ActivityIndicator,
    Image,
    Dimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { authenticatedFetch } from '@/utils/apiClient';
import { Ionicons } from '@expo/vector-icons';
import storageClient from '@/utils/storageClient';

const COLORS = {
    background: '#000000',
    surface: '#111111',
    surfaceLight: '#1a1a1a',
    purple: '#8B2CFF',
    purpleDark: '#6B1FD9',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    error: '#EF4444',
    success: '#10B981',
};

const SCREEN_WIDTH = Dimensions.get('window').width;

interface Message {
    message_id: string;
    sender_id: string;
    encrypted_payload?: string;
    created_at: string;
    status?: 'sending' | 'sent' | 'failed';
}

interface Chat {
    chat_id: string;
    type: string;
    participants: string[];
    chat_name?: string;
    event_id?: string;
    created_at: string;
}

interface Friend {
    user_id: string;
    username: string;
    first_name: string;
    last_name: string;
    profile_picture_url?: string;
}

export default function ChatRoomScreen() {
    const { chat_id } = useLocalSearchParams();
    const { user } = useAuth();
    const { showToast } = useToast();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [chat, setChat] = useState<Chat | null>(null);
    const [messages, setMessages] = useState<Message[]>([]);
    const [messageText, setMessageText] = useState('');
    const [isLoading, setIsLoading] = useState(true);
    const [isSending, setIsSending] = useState(false);
    const [friends, setFriends] = useState<Friend[]>([]);

    const flatListRef = useRef<FlatList>(null);

    const chatIdStr = Array.isArray(chat_id) ? chat_id[0] : chat_id;

    // ==========================================
    // LOCAL STORAGE HELPERS
    // ==========================================
    const getCacheKey = (id: string) => `chat_messages_${id}`;

    const loadLocalMessages = async (cacheKey: string) => {
        try {
            const cached = await storageClient.getItem(cacheKey);
            if (cached) {
                const parsedMessages = JSON.parse(cached);
                // Sort with newest first for inverted FlatList
                parsedMessages.sort(
                    (a: Message, b: Message) => 
                        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
                );
                setMessages(parsedMessages);
                console.log('[CHAT] Loaded', parsedMessages.length, 'messages from cache');
            }
        } catch (error) {
            console.warn('[CHAT] Error loading cached messages:', error);
        }
    };

    const saveMessagesToCache = async (cacheKey: string, msgs: Message[]) => {
        try {
            await storageClient.setItem(cacheKey, JSON.stringify(msgs));
            console.log('[CHAT] Saved', msgs.length, 'messages to cache');
        } catch (error) {
            console.warn('[CHAT] Error saving messages to cache:', error);
        }
    };

    // ==========================================
    // DATA LOADING
    // ==========================================
    useEffect(() => {
        if (chatIdStr) {
            loadChatData();
        }
    }, [chatIdStr, user?.user_id]);

    const loadChatData = async () => {
        if (!user?.user_id || !user?.token || !chatIdStr) return;

        setIsLoading(true);
        const cacheKey = getCacheKey(chatIdStr);

        try {
            // Load from cache immediately
            await loadLocalMessages(cacheKey);

            // Fetch fresh data from backend
            console.log('[CHAT] Fetching chat details from backend...');
            const chatData = await authenticatedFetch(
                `/chat/details?chat_id=${chatIdStr}`,
                user.token
            );
            setChat(chatData);
            console.log('[CHAT] Chat details:', chatData);

            // Load friends for both DIRECT and GROUP so names/avatars resolve correctly
            if (chatData.participants && chatData.participants.length > 0) {
                await loadChatFriends(chatData.participants);
            }

            // Fetch message history from backend
            console.log('[CHAT] Fetching message history from backend...');
            const historyData = await authenticatedFetch(
                `/chat/history?chat_id=${chatIdStr}&limit=100`,
                user.token
            );
            const freshMessages = historyData.messages || [];
            
            // Sort with newest first
            freshMessages.sort(
                (a: Message, b: Message) =>
                    new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );

            setMessages(freshMessages);
            
            // Save to cache for next time
            await saveMessagesToCache(cacheKey, freshMessages);

            // Mark this chat as read so the Chats list clears the unread badge
            await storageClient.setItem(`chat_read_${chatIdStr}`, new Date().toISOString());

            console.log('[CHAT] Loaded', freshMessages.length, 'messages from backend');
        } catch (error: any) {
            console.error('[CHAT] Error loading chat data:', error);
            showToast(error.message || 'Failed to load chat', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const loadChatFriends = async (participantIds: string[]) => {
        if (!user?.user_id || !user?.token) return;

        try {
            const data = await authenticatedFetch(
                `/social/friends?user_id=${user.user_id}`,
                user.token
            );
            const friendsList = data.friends || [];
            
            // Filter to only participants in this chat
            const chatFriends = friendsList.filter((f: Friend) =>
                participantIds.includes(f.user_id)
            );
            
            setFriends(chatFriends);
        } catch (error: any) {
            console.warn('[CHAT] Error loading chat friends:', error);
        }
    };

    // ==========================================
    // MESSAGE SENDING - WITH OPTIMISTIC UPDATES
    // ==========================================
    const handleSendMessage = useCallback(async () => {
        if (!messageText.trim() || !user?.user_id || !user?.token || !chatIdStr) return;

        const messageContent = messageText.trim();
        setMessageText('');
        setIsSending(true);

        // Create temporary message for optimistic rendering
        const tempMessageId = `temp_${Date.now()}`;
        const tempMessage: Message = {
            message_id: tempMessageId,
            sender_id: user.user_id,
            encrypted_payload: messageContent,
            created_at: new Date().toISOString(),
            status: 'sending',
        };

        // Add to front of list (newest first due to inverted)
        setMessages(prevMessages => [tempMessage, ...prevMessages]);

        try {
            console.log('[CHAT] Sending message...');
            
            const response = await authenticatedFetch(
                `/chat/send`,
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        chat_id: chatIdStr,
                        sender_id: user.user_id,
                        encrypted_payload: messageContent,
                    }),
                }
            );

            const realMessageId = response.message_id;

            // Update temporary message with real ID and mark as sent
            setMessages(prevMessages =>
                prevMessages.map(msg =>
                    msg.message_id === tempMessageId
                        ? {
                            ...msg,
                            message_id: realMessageId,
                            status: 'sent',
                        }
                        : msg
                )
            );

            // Update cache
            const cacheKey = getCacheKey(chatIdStr);
            setMessages(currentMessages => {
                saveMessagesToCache(cacheKey, currentMessages);
                return currentMessages;
            });

            console.log('[CHAT] Message sent successfully');
        } catch (error: any) {
            console.error('[CHAT] Error sending message:', error);

            // Mark message as failed
            setMessages(prevMessages =>
                prevMessages.map(msg =>
                    msg.message_id === tempMessageId
                        ? { ...msg, status: 'failed' }
                        : msg
                )
            );

            showToast(error.message || 'Failed to send message', 'error');
        } finally {
            setIsSending(false);
        }
    }, [messageText, user?.user_id, user?.token, chatIdStr]);

    // ==========================================
    // RETRY FAILED MESSAGE
    // ==========================================
    const handleRetryMessage = useCallback(
        async (failedMessage: Message) => {
            if (!user?.user_id || !user?.token || !chatIdStr) return;

            // Remove failed message temporarily
            setMessages(prevMessages =>
                prevMessages.filter(m => m.message_id !== failedMessage.message_id)
            );

            try {
                const response = await authenticatedFetch(
                    `/chat/send`,
                    user.token,
                    {
                        method: 'POST',
                        body: JSON.stringify({
                            chat_id: chatIdStr,
                            sender_id: user.user_id,
                            encrypted_payload: failedMessage.encrypted_payload,
                        }),
                    }
                );

                const realMessageId = response.message_id;

                // Add back with real ID
                const newMessage: Message = {
                    ...failedMessage,
                    message_id: realMessageId,
                    status: 'sent',
                };

                setMessages(prevMessages => [newMessage, ...prevMessages]);

                const cacheKey = getCacheKey(chatIdStr);
                setMessages(currentMessages => {
                    saveMessagesToCache(cacheKey, currentMessages);
                    return currentMessages;
                });

                showToast('Message resent', 'success');
            } catch (error: any) {
                console.error('[CHAT] Error retrying message:', error);

                // Add back with failed status
                setMessages(prevMessages => [failedMessage, ...prevMessages]);
                showToast(error.message || 'Failed to resend message', 'error');
            }
        },
        [user?.user_id, user?.token, chatIdStr]
    );

    // ==========================================
    // FIND FRIEND NAME FROM ID
    // ==========================================
    const getFriendName = useCallback(
        (userId: string) => {
            const friend = friends.find(f => f.user_id === userId);
            if (friend) {
                return `${friend.first_name} ${friend.last_name}`;
            }
            return 'Unknown User';
        },
        [friends]
    );

    const getFriendAvatar = useCallback(
        (userId: string) => {
            const friend = friends.find(f => f.user_id === userId);
            return friend?.profile_picture_url || null;
        },
        [friends]
    );

    // ==========================================
    // RENDER MESSAGE BUBBLE
    // ==========================================
    const renderMessage = useCallback(
        ({ item }: { item: Message }) => {
            const isOwnMessage = item.sender_id === user?.user_id;
            const isSendingMessage = item.status === 'sending';
            const isFailedMessage = item.status === 'failed';

            return (
                <View
                    style={[
                        styles.messageContainer,
                        isOwnMessage ? styles.ownMessageContainer : styles.otherMessageContainer,
                    ]}
                >
                    {/* Other user's avatar in group chats */}
                    {!isOwnMessage && chat?.type === 'GROUP' && (
                        <View style={styles.avatarContainer}>
                            {getFriendAvatar(item.sender_id) ? (
                                <Image
                                    source={{ uri: getFriendAvatar(item.sender_id) ?? undefined }}
                                    style={styles.avatar}
                                />
                            ) : (
                                <View style={[styles.avatar, styles.avatarPlaceholder]}>
                                    <Ionicons name="person" size={12} color={COLORS.purple} />
                                </View>
                            )}
                        </View>
                    )}

                    {/* Message Bubble */}
                    <TouchableOpacity
                        style={[
                            styles.messageBubble,
                            isOwnMessage
                                ? styles.ownBubble
                                : styles.otherBubble,
                            isSendingMessage && styles.sendingBubble,
                            isFailedMessage && styles.failedBubble,
                        ]}
                        onLongPress={() => {
                            if (isFailedMessage) {
                                handleRetryMessage(item);
                            }
                        }}
                        activeOpacity={isFailedMessage ? 0.7 : 1}
                    >
                        {/* Group chat - sender name */}
                        {!isOwnMessage && chat?.type === 'GROUP' && (
                            <Text style={styles.senderName}>
                                {getFriendName(item.sender_id)}
                            </Text>
                        )}

                        <Text
                            style={[
                                styles.messageText,
                                isOwnMessage && styles.ownMessageText,
                                isFailedMessage && styles.failedMessageText,
                            ]}
                        >
                            {item.encrypted_payload || '[Empty Message]'}
                        </Text>

                        <View style={styles.messageFooter}>
                            <Text
                                style={[
                                    styles.messageTime,
                                    isOwnMessage && styles.ownMessageTime,
                                ]}
                            >
                                {new Date(item.created_at).toLocaleTimeString('en-US', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                })}
                            </Text>

                            {/* Status indicators */}
                            {isOwnMessage && (
                                <View style={styles.statusIcon}>
                                    {isSendingMessage && (
                                        <ActivityIndicator
                                            size="small"
                                            color={COLORS.lightText}
                                        />
                                    )}
                                    {isFailedMessage && (
                                        <Ionicons
                                            name="alert-circle"
                                            size={12}
                                            color={COLORS.error}
                                        />
                                    )}
                                    {item.status === 'sent' && (
                                        <Ionicons
                                            name="checkmark-done"
                                            size={12}
                                            color={COLORS.success}
                                        />
                                    )}
                                </View>
                            )}
                        </View>
                    </TouchableOpacity>

                    {/* Retry button for failed messages */}
                    {isFailedMessage && isOwnMessage && (
                        <TouchableOpacity
                            style={styles.retryButton}
                            onPress={() => handleRetryMessage(item)}
                        >
                            <Ionicons name="refresh" size={16} color={COLORS.error} />
                        </TouchableOpacity>
                    )}
                </View>
            );
        },
        [user?.user_id, chat?.type, getFriendName, getFriendAvatar, handleRetryMessage]
    );

    const keyExtractor = useCallback(
        (item: Message) => item.message_id,
        []
    );

    // ==========================================
    // EMPTY STATE (defined here to satisfy Rules of Hooks — must not be after early return)
    // ==========================================
    const renderEmptyState = useCallback(() => (
        <View style={styles.emptyContainer}>
            <Ionicons name="chatbubbles-outline" size={72} color={COLORS.borderColor} />
            <Text style={styles.emptyText}>NO MESSAGES YET</Text>
            <Text style={styles.emptySubtext}>Be the first to say something.</Text>
        </View>
    ), []);

    // ==========================================
    // RENDER LOADING STATE
    // ==========================================
    if (isLoading) {
        return (
            <View style={styles.centerContainer}>
                <ActivityIndicator size="large" color={COLORS.purple} />
                <Text style={styles.loadingText}>Loading chat...</Text>
            </View>
        );
    }

    if (!chat) {
        return (
            <View style={styles.centerContainer}>
                <Ionicons name="alert-circle" size={64} color={COLORS.borderColor} />
                <Text style={styles.errorText}>Chat not found</Text>
                <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => router.back()}
                >
                    <Text style={styles.backButtonText}>Go Back</Text>
                </TouchableOpacity>
            </View>
        );
    }

    const chatTitle = chat.type === 'GROUP'
        ? (chat.chat_name || 'Group Chat')
        : getFriendName(chat.participants.find(p => p !== user?.user_id) ?? '');

    return (
        <View style={[styles.container, { paddingTop: insets.top }]}>
            {/* Header - LOCKED AT TOP */}
            <View style={styles.header}>
                <TouchableOpacity
                    onPress={() => router.back()}
                    style={styles.backIconButton}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                    <Ionicons name="chevron-back" size={28} color={COLORS.white} />
                </TouchableOpacity>
                <View style={styles.headerInfo}>
                    <Text style={styles.headerTitle} numberOfLines={1}>{chatTitle.toUpperCase()}</Text>
                    <Text style={styles.headerSubtitle}>
                        {chat.type === 'GROUP'
                            ? `${chat.participants.length} MEMBERS`
                            : 'ENCRYPTED'}
                    </Text>
                </View>
                <TouchableOpacity style={styles.menuButton}>
                    <Ionicons name="ellipsis-vertical" size={20} color={COLORS.white} />
                </TouchableOpacity>
            </View>

            {/* KEYBOARD AVOIDING VIEW - Only wraps scrollable content + input */}
            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
            >
                {/* Messages List - ALWAYS USE FLATLIST with ListEmptyComponent */}
                <FlatList
                    ref={flatListRef}
                    data={messages}
                    renderItem={renderMessage}
                    keyExtractor={keyExtractor}
                    ListEmptyComponent={renderEmptyState}
                    inverted={true}
                    style={{ flex: 1 }}
                    contentContainerStyle={{ flexGrow: 1, paddingVertical: 12, paddingHorizontal: 8 }}
                    scrollEnabled={true}
                    removeClippedSubviews={false}
                    maxToRenderPerBatch={10}
                    updateCellsBatchingPeriod={50}
                />

                {/* Input Bar - ALWAYS VISIBLE */}
                <View style={styles.inputContainer}>
                    <View style={styles.inputWrapper}>
                        <TextInput
                            style={styles.textInput}
                            placeholder="Type a message..."
                            placeholderTextColor={COLORS.greyText}
                            value={messageText}
                            onChangeText={setMessageText}
                            multiline
                            maxLength={500}
                            editable={!isSending}
                        />
                        <TouchableOpacity
                            style={[
                                styles.sendButton,
                                (!messageText.trim() || isSending) && styles.sendButtonDisabled,
                            ]}
                            onPress={handleSendMessage}
                            disabled={!messageText.trim() || isSending}
                        >
                            {isSending ? (
                                <ActivityIndicator size="small" color={COLORS.white} />
                            ) : (
                                <Ionicons name="send" size={20} color={COLORS.white} />
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </View>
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

    // ── Header ────────────────────────────────────────────────────────────────
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
        backgroundColor: COLORS.background,
    },

    backIconButton: {
        padding: 4,
    },

    headerInfo: {
        flex: 1,
        alignItems: 'center',
        marginHorizontal: 8,
    },

    headerTitle: {
        fontSize: 16,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -0.5,
        textAlign: 'center',
    },

    headerSubtitle: {
        fontSize: 10,
        fontWeight: '700',
        color: COLORS.purple,
        letterSpacing: 1.5,
        marginTop: 3,
        textAlign: 'center',
    },

    menuButton: {
        padding: 4,
    },

    // ── Message bubbles ───────────────────────────────────────────────────────
    messageContainer: {
        flexDirection: 'row',
        marginVertical: 3,
        paddingHorizontal: 12,
    },

    ownMessageContainer: {
        justifyContent: 'flex-end',
    },

    otherMessageContainer: {
        justifyContent: 'flex-start',
    },

    avatarContainer: {
        marginRight: 8,
        justifyContent: 'flex-end',
    },

    avatar: {
        width: 30,
        height: 30,
        borderRadius: 15,
    },

    avatarPlaceholder: {
        backgroundColor: COLORS.surfaceLight,
        justifyContent: 'center',
        alignItems: 'center',
    },

    messageBubble: {
        maxWidth: SCREEN_WIDTH * 0.72,
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 20,
    },

    // Own messages: brand purple
    ownBubble: {
        backgroundColor: COLORS.purple,
        borderBottomRightRadius: 4,
        alignSelf: 'flex-end',
    },

    // Other messages: dark surface with border — readable on black background
    otherBubble: {
        backgroundColor: COLORS.surface,
        borderBottomLeftRadius: 4,
        alignSelf: 'flex-start',
        borderWidth: 1,
        borderColor: COLORS.borderColor,
    },

    sendingBubble: {
        opacity: 0.55,
    },

    failedBubble: {
        backgroundColor: COLORS.surfaceLight,
        borderWidth: 1,
        borderColor: COLORS.error,
    },

    senderName: {
        fontSize: 11,
        fontWeight: '800',
        color: COLORS.purple,
        marginBottom: 5,
        letterSpacing: 0.3,
    },

    // White text on both bubble types (purple + dark surface)
    messageText: {
        fontSize: 15,
        color: COLORS.white,
        lineHeight: 21,
    },

    ownMessageText: {
        color: COLORS.white,
    },

    failedMessageText: {
        color: COLORS.error,
    },

    messageFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        marginTop: 5,
        gap: 4,
    },

    messageTime: {
        fontSize: 10,
        color: COLORS.lightText,
        letterSpacing: 0.2,
    },

    ownMessageTime: {
        color: 'rgba(255, 255, 255, 0.55)',
    },

    statusIcon: {
        marginLeft: 2,
    },

    retryButton: {
        marginLeft: 8,
        padding: 8,
        justifyContent: 'center',
        alignItems: 'center',
    },

    // ── Input bar ─────────────────────────────────────────────────────────────
    inputContainer: {
        paddingHorizontal: 12,
        paddingVertical: 10,
        paddingBottom: 14,
        borderTopWidth: 1,
        borderTopColor: COLORS.borderColor,
        backgroundColor: COLORS.background,
    },

    inputWrapper: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        backgroundColor: COLORS.surface,
        borderRadius: 26,
        paddingHorizontal: 16,
        paddingVertical: 6,
        gap: 10,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
    },

    textInput: {
        flex: 1,
        color: COLORS.white,
        fontSize: 15,
        paddingVertical: 8,
        maxHeight: 110,
    },

    sendButton: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: COLORS.purple,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 1,
    },

    sendButtonDisabled: {
        backgroundColor: COLORS.borderColor,
        opacity: 0.8,
    },

    // ── Loading / empty / error states ───────────────────────────────────────
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: COLORS.background,
    },

    loadingText: {
        color: COLORS.lightText,
        fontSize: 12,
        marginTop: 12,
        fontWeight: '700',
        letterSpacing: 1.5,
    },

    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 32,
    },

    emptyText: {
        fontSize: 18,
        fontWeight: '900',
        color: COLORS.white,
        marginTop: 20,
        letterSpacing: -0.5,
    },

    emptySubtext: {
        fontSize: 13,
        color: COLORS.lightText,
        marginTop: 8,
        textAlign: 'center',
        lineHeight: 20,
    },

    errorText: {
        fontSize: 15,
        color: COLORS.error,
        marginTop: 12,
        textAlign: 'center',
        fontWeight: '700',
    },

    backButton: {
        marginTop: 24,
        paddingHorizontal: 28,
        paddingVertical: 14,
        backgroundColor: COLORS.purple,
        borderRadius: 24,
    },

    backButtonText: {
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 0.5,
    },
});
