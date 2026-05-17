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
    Modal,
    Dimensions,
    Linking,
    ScrollView,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { useDecryptedMedia } from '@/app/_hooks/useDecryptedMedia';
import VoiceNoteBubble from '@/components/VoiceNoteBubble';
import * as FileSystem from 'expo-file-system';
import {
    generateAESKeyBytes,
    encryptFileDataGCM,
    EncryptedMediaPayload,
} from '@/utils/cryptoMedia';
import {
    encryptGroupMessage,
    decryptGroupMessage,
    sealAesKey,
    unsealAesKey,
    getRecipientPublicKey,
} from '@/utils/cryptoKeys';
import { authenticatedFetch } from '@/utils/apiClient';
import { Ionicons } from '@expo/vector-icons';
import EventDetailModal, { EventData } from '@/components/EventDetailModal';
import storageClient from '@/utils/storageClient';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useAudioRecorder, AudioModule, RecordingPresets } from 'expo-audio';
import EmojiKeyboard from 'rn-emoji-keyboard';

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

// ==========================================
// TYPES & INTERFACES
// ==========================================

interface MessagePayload {
    type: 'TEXT' | 'IMAGE' | 'VOICE' | 'LOCATION' | 'GIF';
    text?: string;
    media_url?: string;
    media?: {
        url: string;
        aes_key?: string;         // legacy CBC key (plaintext) — old messages only
        iv?: string;
        sealed_key_map?: { [userId: string]: string }; // RSA-sealed AES key per recipient
        _gcmKey?: Uint8Array | any; // pre-unsealed AES key bytes — client-side only, never sent to server
    };
    // E2EE text fields (present when type='TEXT' and message is encrypted)
    ciphertext?: string;
    iv?: string;
    sender_key_map?: { [userId: string]: string };
    metadata?: {
        lat?: number;
        lng?: number;
        duration_seconds?: number;
        [key: string]: any;
    };
}

interface Message {
    message_id: string;
    sender_id: string;
    encrypted_payload?: string;
    created_at: string;
    status?: 'sending' | 'sent' | 'failed';
    // Populated after client-side decryption; used by renderMessage instead of raw payload
    decryptedPayload?: MessagePayload;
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


function MessageImage({ uri, style, messageId, isEncrypted }: { uri: string; style: any; messageId?: string; isEncrypted?: boolean }) {
    const [broken, setBroken] = useState(false);
    
    // If media is encrypted, use decryption hook
    if (isEncrypted && messageId) {
        return <EncryptedMessageImage uri={uri} style={style} messageId={messageId} />;
    }

    // Otherwise render as plain image (for backward compatibility)
    if (broken) {
        return (
            <View style={[style, { justifyContent: 'center', alignItems: 'center', backgroundColor: '#1a1a1a' }]}>
                <Ionicons name="image-outline" size={32} color="#444" />
                <Text style={{ color: '#444', fontSize: 11, marginTop: 6 }}>Image unavailable</Text>
            </View>
        );
    }
    return <ExpoImage source={{ uri }} style={style} cachePolicy="disk" contentFit="cover" onError={() => setBroken(true)} />;
}

/**
 * Encrypted Media Image Component
 * Automatically decrypts and caches media before rendering
 */
function EncryptedMessageImage({ 
    uri, 
    style, 
    messageId 
}: { 
    uri: string; 
    style: any; 
    messageId: string 
}) {
    const [broken, setBroken] = useState(false);
    const [payloadData, setPayloadData] = useState<any>(null);

    // Parse encrypted payload from URI (passed as JSON string)
    useEffect(() => {
        try {
            if (typeof uri === 'string' && uri.startsWith('{')) {
                const parsed = JSON.parse(uri);
                setPayloadData(parsed);
            }
        } catch (err) {
            console.error('[DECRYPT] Failed to parse payload:', err);
        }
    }, [uri]);

    // Use decryption hook
    const { uri: decryptedUri, isLoading, error } = useDecryptedMedia({
        messageId,
        payload: payloadData,
        mediaType: 'IMAGE',
    });

    // Loading state
    if (isLoading) {
        return (
            <View style={[style, { justifyContent: 'center', alignItems: 'center', backgroundColor: '#1a1a1a' }]}>
                <ActivityIndicator size="small" color={COLORS.purple} />
            </View>
        );
    }

    // Error state
    if (error || !decryptedUri) {
        return (
            <View style={[style, { justifyContent: 'center', alignItems: 'center', backgroundColor: '#1a1a1a' }]}>
                <Ionicons name="alert-circle-outline" size={32} color={COLORS.error} />
                <Text style={{ color: '#888', fontSize: 10, marginTop: 4, textAlign: 'center' }}>
                    {error || 'Decryption failed'}
                </Text>
            </View>
        );
    }

    // Render decrypted image
    if (broken) {
        return (
            <View style={[style, { justifyContent: 'center', alignItems: 'center', backgroundColor: '#1a1a1a' }]}>
                <Ionicons name="image-outline" size={32} color="#444" />
                <Text style={{ color: '#444', fontSize: 11, marginTop: 6 }}>Image failed</Text>
            </View>
        );
    }

    return <ExpoImage source={{ uri: decryptedUri }} style={style} cachePolicy="disk" contentFit="cover" onError={() => setBroken(true)} />;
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
    const [eventData, setEventData] = useState<EventData | null>(null);
    const [showEventModal, setShowEventModal] = useState(false);
    const [showAttachmentSheet, setShowAttachmentSheet] = useState(false);
    const [showGifPicker, setShowGifPicker] = useState(false);
    const [gifSearchQuery, setGifSearchQuery] = useState('');
    const [gifs, setGifs] = useState<any[]>([]);
    const [isSearchingGifs, setIsSearchingGifs] = useState(false);
    const [showEmojiKeyboard, setShowEmojiKeyboard] = useState(false);
    const [isRecording, setIsRecording] = useState(false);
    const [recordingDuration, setRecordingDuration] = useState(0);

    const flatListRef = useRef<FlatList>(null);
    const gifSearchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
    const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const recordingDurationRef = useRef(0);

    const chatIdStr = Array.isArray(chat_id) ? chat_id[0] : chat_id;

    // ==========================================
    // HELPER FUNCTIONS
    // ==========================================
    /**
     * Safely parse the encrypted_payload JSON.
     * Falls back to TEXT type if parsing fails.
     * NOTE: for E2EE text messages the returned payload has `ciphertext` instead
     * of `text` — callers should prefer `message.decryptedPayload` when present.
     */
    const parseMessagePayload = (payload?: string): MessagePayload => {
        if (!payload) return { type: 'TEXT', text: '[Empty Message]' };
        try {
            const parsed = JSON.parse(payload);
            if (parsed.type && ['TEXT', 'IMAGE', 'VOICE', 'LOCATION', 'GIF'].includes(parsed.type)) {
                return parsed;
            }
        } catch {
            // silent fallback
        }
        return { type: 'TEXT', text: payload };
    };

    /**
     * Decrypt a batch of messages in-place.
     * Returns new array with `decryptedPayload` set on each E2EE message.
     */
    const decryptMessages = async (msgs: Message[], myUserId: string): Promise<Message[]> => {
        return Promise.all(msgs.map(async (msg) => {
            if (msg.decryptedPayload) return msg; // already done
            const raw = parseMessagePayload(msg.encrypted_payload);
            // E2EE text: has ciphertext + sender_key_map
            if (raw.type === 'TEXT' && raw.ciphertext && raw.iv && raw.sender_key_map) {
                try {
                    const text = await decryptGroupMessage(raw.ciphertext, raw.iv, raw.sender_key_map, myUserId);
                    return { ...msg, decryptedPayload: { type: 'TEXT', text } };
                } catch {
                    return { ...msg, decryptedPayload: { type: 'TEXT', text: '🔒 Unable to decrypt' } };
                }
            }
            // E2EE media: has sealed_key_map instead of plaintext aes_key
            if (raw.media?.sealed_key_map?.[myUserId] && raw.media.iv) {
                try {
                    const aesKeyBytes = await unsealAesKey(raw.media.sealed_key_map[myUserId]);
                    return { ...msg, decryptedPayload: { ...raw, media: { ...raw.media, _gcmKey: aesKeyBytes as any } } };
                } catch {
                    return msg;
                }
            }
            return msg;
        }));
    };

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

            // Load event details if this is a group chat with event_id
            if (chatData.type === 'GROUP' && chatData.event_id) {
                try {
                    console.log('[CHAT] Fetching event details for group chat...');
                    const event = await authenticatedFetch(
                        `/event/details?event_id=${chatData.event_id}`,
                        user.token
                    );
                    setEventData(event);
                } catch (eventErr) {
                    console.warn('[CHAT] Could not load event details:', eventErr);
                }
            }

            // ✅ DELTA FETCHING: Only fetch messages since latest cached
            console.log('[CHAT] Fetching message history from backend...');
            const latestCachedMessage = messages[0]; // Newest (due to reverse sort)
            let historyUrl = `/chat/history?chat_id=${chatIdStr}&limit=100`;
            
            if (latestCachedMessage?.created_at) {
                // Add delta parameter to only fetch newer messages
                historyUrl += `&since=${encodeURIComponent(latestCachedMessage.created_at)}`;
                console.log('[CHAT] Fetching delta since:', latestCachedMessage.created_at);
            }
            
            const historyData = await authenticatedFetch(historyUrl, user.token);
            const newMessages = historyData.messages || [];
            
            // Sort new messages with newest first
            newMessages.sort(
                (a: Message, b: Message) =>
                    new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );

            // ✅ MERGE: Combine new + cached messages, deduplicating by message_id
            const allMessages = [...newMessages, ...messages];
            const deduped = Array.from(
                new Map(allMessages.map(m => [m.message_id, m])).values()
            );
            const sorted = deduped.sort(
                (a: Message, b: Message) =>
                    new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );

            // Decrypt E2EE messages before rendering
            const decrypted = await decryptMessages(sorted, user.user_id);
            setMessages(decrypted);

            // Save to cache for next time
            await saveMessagesToCache(cacheKey, sorted);

            // Mark this chat as read so the Chats list clears the unread badge
            await storageClient.setItem(`chat_read_${chatIdStr}`, new Date().toISOString());

            console.log('[CHAT] Loaded', newMessages.length, 'new messages from backend');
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

    /**
     * ✅ SKELETON: Handle voice note recording
     * TODO: Implement using expo-av (Audio Recording API)
     * 1. Request microphone permissions
     * 2. Start recording
     * 3. Show recording UI with timer
     * 4. Stop recording on user action
     * 5. Get audio file URI
     * 6. Call handleMediaUpload('VOICE', audioUri, { duration_seconds: ... })
     */
    const handleStartRecording = useCallback(async () => {
        try {
            const { granted } = await AudioModule.requestRecordingPermissionsAsync();
            if (!granted) {
                showToast('Microphone permission required', 'error');
                return;
            }

            await AudioModule.setAudioModeAsync({
                allowsRecording: true,
                playsInSilentMode: true,
            });

            await audioRecorder.prepareToRecordAsync();
            audioRecorder.record();

            setIsRecording(true);
            setRecordingDuration(0);
            recordingDurationRef.current = 0;

            recordingTimerRef.current = setInterval(() => {
                recordingDurationRef.current += 1;
                setRecordingDuration(recordingDurationRef.current);
            }, 1000);
        } catch (error: any) {
            showToast('Failed to start recording: ' + error.message, 'error');
        }
    }, [audioRecorder, showToast]);

    const handleStopRecording = useCallback(async (send: boolean) => {
        try {
            if (recordingTimerRef.current) {
                clearInterval(recordingTimerRef.current);
                recordingTimerRef.current = null;
            }

            await audioRecorder.stop();
            const uri = audioRecorder.uri;
            const duration = recordingDurationRef.current;

            setIsRecording(false);
            setRecordingDuration(0);
            recordingDurationRef.current = 0;

            await AudioModule.setAudioModeAsync({ allowsRecording: false });

            if (send && uri) {
                await handleMediaUpload('VOICE', uri, { duration_seconds: duration });
            }
        } catch (error: any) {
            showToast('Failed to stop recording: ' + error.message, 'error');
            setIsRecording(false);
        }
    }, [audioRecorder, handleMediaUpload, showToast]);

    // Cleanup audio on unmount — do NOT call audioRecorder.stop() here;
    // the useAudioRecorder hook manages its own native lifecycle.
    useEffect(() => {
        return () => {
            if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        };
    }, []);

    const handleVoiceNote = handleStartRecording;

    /**
     * Handle location sharing
     * Uses expo-location to get current GPS coordinates
     */
    const handleLocationShare = useCallback(async () => {
        try {
            // Request location permissions
            const { status } = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') {
                showToast('Location permission required', 'error');
                return;
            }

            // Get current location
            const location = await Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.High,
            });

            console.log('[MEDIA] Location captured:', location.coords);

            // Create payload with coordinates
            const payload: MessagePayload = {
                type: 'LOCATION',
                metadata: {
                    lat: location.coords.latitude,
                    lng: location.coords.longitude,
                },
            };

            await handleSendMediaMessage(payload);
            setShowAttachmentSheet(false);
        } catch (error: any) {
            console.error('[MEDIA] Location error:', error);
            showToast('Failed to get location: ' + error.message, 'error');
        }
    }, [user?.user_id, user?.token, chatIdStr, showToast]);

    // ==========================================
    // GIF SEARCH & SELECTION
    // ==========================================
    /**
     * Fetch trending GIFs or search results from Tenor API (using public test key)
     */
    const searchGifs = useCallback(async (query: string = '') => {
        try {
            setIsSearchingGifs(true);
            
            // Using Tenor's public test key for trending GIFs
            const TENOR_API_KEY = 'LIVDSRZULELA';
            const endpoint = query.trim()
                ? `https://g.tenor.com/v1/search?q=${encodeURIComponent(query)}&key=${TENOR_API_KEY}&limit=20&media_filter=basic`
                : `https://g.tenor.com/v1/trending?key=${TENOR_API_KEY}&limit=20&media_filter=basic`;
            
            const response = await fetch(endpoint);
            const data = await response.json();
            
            setGifs(data.results || []);
        } catch (error) {
            // Silent fail - don't spam console
            showToast('Failed to load GIFs', 'error');
        } finally {
            setIsSearchingGifs(false);
        }
    }, [showToast]);

    /**
     * Handle debounced GIF search
     */
    const handleGifSearch = useCallback((query: string) => {
        setGifSearchQuery(query);
        
        // Clear previous timeout
        if (gifSearchTimeoutRef.current) {
            clearTimeout(gifSearchTimeoutRef.current);
        }
        
        // Set new timeout for debounced search
        gifSearchTimeoutRef.current = setTimeout(() => {
            searchGifs(query);
        }, 300);
    }, [searchGifs]);

    /**
     * Handle GIF selection - send it as a message
     */
    const handleSelectGif = useCallback(
        async (gif: any) => {
            try {
                if (!user?.user_id || !user?.token || !chatIdStr) {
                    showToast('Missing auth info', 'error');
                    return;
                }

                // Extract GIF URL from Tenor API (media[0].gif.url)
                const gifUrl = gif.media?.[0]?.gif?.url;
                if (!gifUrl) {
                    showToast('Could not get GIF URL', 'error');
                    return;
                }

                // Create payload in standard media format
                const payload: MessagePayload = {
                    type: 'GIF',
                    media_url: gifUrl,
                };

                // Close picker immediately
                setShowGifPicker(false);
                setShowAttachmentSheet(false);

                // Use standard media message sender (handles optimistic update + metadata)
                await handleSendMediaMessage(payload);
            } catch (error: any) {
                console.error('[GIF] Send failed:', error);
                showToast('Failed to send GIF: ' + error.message, 'error');
            }
        },
        [user?.user_id, user?.token, chatIdStr, showToast, handleSendMediaMessage]
    );

    /**
     * Handle opening GIF picker - load trending GIFs
     */
    const handleOpenGifPicker = useCallback(() => {
        setShowAttachmentSheet(false);
        setShowGifPicker(true);
        setGifSearchQuery('');
        searchGifs('');
    }, [searchGifs]);

    const handleGifSelection = useCallback(async () => {
        handleOpenGifPicker();
    }, [handleOpenGifPicker]);

    /**
     * Send media message (after successful hardware capture)
     * Handles message sending with proper optimistic updates and metadata
     */
    const handleSendMediaMessage = useCallback(
        async (payload: MessagePayload, decryptedPayload?: MessagePayload) => {
            if (!user?.user_id || !user?.token || !chatIdStr) {
                showToast('Missing user or chat info', 'error');
                return;
            }

            try {
                const tempId = `temp_${Date.now()}`;

                // Determine if message has media and what type
                const hasMedia = payload.type !== 'TEXT';
                const mediaType = payload.type || 'NONE';

                // Optimistic message — use decryptedPayload if provided so media renders
                // immediately from the local file without waiting for S3 download + decrypt.
                const optimisticMessage: Message = {
                    message_id: tempId,
                    sender_id: user.user_id,
                    encrypted_payload: JSON.stringify(payload),
                    decryptedPayload,
                    created_at: new Date().toISOString(),
                    status: 'sending',
                };

                setMessages(prev => [optimisticMessage, ...prev]);

                // Send to backend with metadata for DynamoDB indexing
                const response = await authenticatedFetch(
                    `/chat/send`,
                    user.token,
                    {
                        method: 'POST',
                        body: JSON.stringify({
                            chat_id: chatIdStr,
                            sender_id: user.user_id,
                            encrypted_payload: JSON.stringify(payload),
                            has_media: hasMedia,
                            media_type: mediaType,
                        }),
                    }
                );

                // Update message status
                setMessages(prev =>
                    prev.map(msg =>
                        msg.message_id === tempId
                            ? {
                                ...msg,
                                message_id: response.message_id,
                                status: 'sent',
                            }
                            : msg
                    )
                );

                // Save to cache
                const cacheKey = getCacheKey(chatIdStr);
                setMessages(currentMessages => {
                    saveMessagesToCache(cacheKey, currentMessages);
                    return currentMessages;
                });

                console.log('[MEDIA] Message sent successfully');
            } catch (error: any) {
                console.error('[MEDIA] Send error:', error);
                showToast('Failed to send: ' + error.message, 'error');

                // Mark as failed
                setMessages(prev =>
                    prev.map(msg =>
                        msg.sender_id === user.user_id && msg.status === 'sending'
                            ? { ...msg, status: 'failed' }
                            : msg
                    )
                );
            }
        },
        [user?.user_id, user?.token, chatIdStr, showToast, getCacheKey]
    );

    const handleImageFromCamera = useCallback(async () => {
        try {
            const { status } = await ImagePicker.requestCameraPermissionsAsync();
            if (status !== 'granted') { showToast('Camera permission required', 'error'); return; }

            const result = await ImagePicker.launchCameraAsync({
                mediaTypes: ['images'],
                allowsEditing: true,
                aspect: [4, 3],
                quality: 0.2,
                base64: true,
                exif: false,
            });

            if (!result.canceled && result.assets[0]) {
                setShowAttachmentSheet(false);
                const b64 = result.assets[0].base64;
                const mediaUrl = b64 ? `data:image/jpeg;base64,${b64}` : result.assets[0].uri;
                await handleSendMediaMessage({ type: 'IMAGE', media_url: mediaUrl });
            }
        } catch (error: any) {
            showToast('Failed to capture photo: ' + error.message, 'error');
        }
    }, [showToast, handleSendMediaMessage]);

    const handleImageFromLibrary = useCallback(async () => {
        try {
            const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (status !== 'granted') { showToast('Photo library permission required', 'error'); return; }

            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['images'],
                allowsEditing: true,
                aspect: [4, 3],
                quality: 0.2,
                base64: true,
                exif: false,
            });

            if (!result.canceled && result.assets[0]) {
                setShowAttachmentSheet(false);
                const b64 = result.assets[0].base64;
                const mediaUrl = b64 ? `data:image/jpeg;base64,${b64}` : result.assets[0].uri;
                await handleSendMediaMessage({ type: 'IMAGE', media_url: mediaUrl });
            }
        } catch (error: any) {
            showToast('Failed to select photo: ' + error.message, 'error');
        }
    }, [showToast, handleSendMediaMessage]);

    /**
     * ✅ UNIFIED: Handle media upload to S3 with AES-256 Encryption
     * 
     * Complete E2EE Media Upload Flow:
     * 1. Generate random AES-256 key and IV
     * 2. Download file from URI (camera/library/voice/location)
     * 3. Encrypt file locally using AES-256-CBC
     * 4. Request presigned S3 upload URL from backend
     * 5. Upload encrypted blob to S3
     * 6. Create encrypted JSON payload with S3 URL + encryption keys
     * 7. Send message with fully encrypted payload
     * 
     * Backend never sees:
     * - Unencrypted file content
     * - Decryption keys
     * - Only receives opaque encrypted_payload string
     */
    const handleMediaUpload = useCallback(
        async (
            mediaType: 'IMAGE' | 'VOICE' | 'LOCATION' | 'GIF',
            mediaUri: string | null,
            metadata?: Record<string, any>,
            textCaption?: string
        ) => {
            if (!user?.user_id || !user?.token || !chatIdStr) {
                showToast('Missing auth info', 'error');
                return;
            }

            try {
                setShowAttachmentSheet(false);
                showToast('Encrypting and uploading...', 'info');

                // ============================================
                // STEP 1: Generate encryption keys
                // ============================================
                const aesKeyBytes = generateAESKeyBytes(); // raw bytes for GCM + sealing

                // ============================================
                // STEP 2: Determine file metadata and local URI
                // ============================================
                let fileName = '';
                let contentType = '';
                let fileExtension = '';
                let localUri = mediaUri;

                if (mediaType === 'IMAGE' && mediaUri) {
                    fileName = `image_${Date.now()}.jpg`;
                    contentType = 'image/jpeg';
                    fileExtension = 'jpg';
                } else if (mediaType === 'VOICE' && mediaUri) {
                    fileName = `voice_${Date.now()}.m4a`;
                    contentType = 'audio/mp4';
                    fileExtension = 'm4a';
                } else if (mediaType === 'LOCATION') {
                    // Location doesn't have file upload; metadata is sent directly
                    console.log('[E2EE] Location payload (no file encryption needed)');
                    const payload: EncryptedMediaPayload = {
                        type: 'LOCATION',
                        metadata: metadata || {},
                    };

                    await handleSendMediaMessage(payload);
                    return;

                } else if (mediaType === 'GIF' && mediaUri) {
                    fileName = `gif_${Date.now()}.gif`;
                    contentType = 'image/gif';
                    fileExtension = 'gif';

                    // Download GIF file to a temporary local file first
                    console.log('[E2EE] Downloading GIF to local storage...');
                    const tempGifPath = `${FileSystem.cacheDirectory}temp_${Date.now()}.gif`;
                    const downloadResult = await FileSystem.downloadAsync(mediaUri, tempGifPath);
                    localUri = downloadResult.uri;

                } else {
                    showToast('Invalid media or missing file', 'error');
                    return;
                }

                if (!localUri) throw new Error('No local URI to encrypt');

                // ============================================
                // STEP 3: Encrypt file locally (AES-256-GCM)
                // ============================================
                console.log(`[E2EE] Encrypting ${mediaType} file from ${localUri}...`);
                const { ciphertext, iv: gcmIv } = await encryptFileDataGCM(localUri, aesKeyBytes);
                console.log(`[E2EE] Encryption complete: ${localUri} → Ciphertext length: ${ciphertext.length}`);

                // ============================================
                // STEP 4: Get presigned S3 upload URL
                // ============================================
                console.log('[S3] Requesting presigned upload URL...');
                const uploadUrlResponse = await authenticatedFetch(
                    '/chat/upload-url',
                    user.token,
                    {
                        method: 'POST',
                        body: JSON.stringify({
                            file_name: fileName,
                            content_type: 'text/plain; charset=utf-8',
                        }),
                    }
                );

                const { upload_url: presignedUrl, file_url: s3Url } = uploadUrlResponse;
                console.log('[S3] Got presigned URL:', s3Url);

                // ============================================
                // STEP 5: Upload encrypted file to S3
                // ============================================
                // FileSystem.uploadAsync hangs on S3 presigned PUT URLs — use fetch instead.
                // The encrypted data is a CryptoJS base64 ciphertext string.
                // Uploading it as a string body is consistent with how decryptAndCacheMediaAsync
                // reads it back (response.text() → ciphertext string → CryptoJS.decrypt).
                console.log('[S3] Uploading encrypted ciphertext via fetch...');
                const uploadResponse = await fetch(presignedUrl, {
                    method: 'PUT',
                    body: ciphertext,
                    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
                });

                if (!uploadResponse.ok) {
                    throw new Error(`S3 upload failed: HTTP ${uploadResponse.status}`);
                }
                console.log('[S3] File uploaded successfully');

                // ============================================
                // STEP 6: Seal AES key per recipient, build payload
                // ============================================
                const participants = chat?.participants ?? [user.user_id];
                const sealedKeyMap: { [userId: string]: string } = {};
                for (const pid of participants) {
                    try {
                        const pubKey = await getRecipientPublicKey(pid, user.token);
                        sealedKeyMap[pid] = await sealAesKey(aesKeyBytes, pubKey);
                    } catch { /* skip participant if public key unavailable */ }
                }
                const mediaPayload: EncryptedMediaPayload = {
                    type: mediaType,
                    text: textCaption,
                    media: {
                        url: s3Url,
                        sealed_key_map: sealedKeyMap,
                        iv: gcmIv,
                    },
                    metadata: metadata || {},
                };

                // Optimistic decrypted payload: use the local file URI so the sender
                // sees their own media immediately without an S3 download + decrypt round-trip.
                // localUri still exists (encryptFileDataGCM only reads it, never deletes).
                // _gcmKey is kept so VoiceNoteBubble can fall back to S3 if the local file
                // is cleaned up before the bubble renders.
                const optimisticDecrypted: MessagePayload = {
                    type: mediaType as MessagePayload['type'],
                    text: textCaption,
                    media: {
                        url: localUri!,
                        iv: gcmIv,
                        _gcmKey: aesKeyBytes,
                    },
                    metadata: metadata || {},
                };

                // ============================================
                // STEP 7: Send message with fully encrypted payload
                // ============================================
                console.log('[CHAT] Sending encrypted message...');
                await handleSendMediaMessage(mediaPayload, optimisticDecrypted);

                showToast('Message sent securely!', 'success');

            } catch (error: any) {
                console.error('[E2EE] Media upload failed:', error);
                showToast('Upload failed: ' + error.message, 'error');
            }
        },
        [user?.user_id, user?.token, chatIdStr, showToast, handleSendMediaMessage]
    );

    const handleSendMessage = useCallback(async () => {
        if (!messageText.trim() || !user?.user_id || !user?.token || !chatIdStr) return;

        const messageContent = messageText.trim();
        setMessageText('');
        setIsSending(true);

        // Optimistic message shows plaintext immediately
        const tempMessageId = `temp_${Date.now()}`;
        const tempMessage: Message = {
            message_id: tempMessageId,
            sender_id: user.user_id,
            encrypted_payload: messageContent,
            decryptedPayload: { type: 'TEXT', text: messageContent },
            created_at: new Date().toISOString(),
            status: 'sending',
        };
        setMessages(prevMessages => [tempMessage, ...prevMessages]);

        try {
            // Encrypt with the sender-key model (same for DMs and groups).
            // All participants (including self) get a sealed copy of the AES key.
            const participants = chat?.participants ?? [user.user_id];
            const { encryptedMessage, senderKeyMap, iv, missingKeyUserIds } = await encryptGroupMessage({
                messageText: messageContent,
                groupParticipantIds: participants,
                myUserId: user.user_id,
                authToken: user.token,
            });

            // Warn if any participant can't decrypt — their app isn't E2EE-enabled yet.
            if (missingKeyUserIds.length > 0) {
                const names = missingKeyUserIds
                    .map(id => friends.find(f => f.user_id === id)?.first_name ?? 'A participant')
                    .join(', ');
                showToast(`${names} hasn't set up encryption yet and won't be able to read this message`, 'error');
            }

            const encryptedPayload = JSON.stringify({
                type: 'TEXT',
                ciphertext: encryptedMessage,
                iv,
                sender_key_map: senderKeyMap,
            });

            const response = await authenticatedFetch(
                `/chat/send`,
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        chat_id: chatIdStr,
                        sender_id: user.user_id,
                        encrypted_payload: encryptedPayload,
                        has_media: false,
                        media_type: 'NONE',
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
                // Re-encrypt before retrying — the original encrypted_payload on the
                // failed message was set to plaintext (optimistic message), so sending
                // it as-is would expose the message to the server unencrypted.
                const plaintext = failedMessage.decryptedPayload?.text ?? failedMessage.encrypted_payload ?? '';
                const participants = chat?.participants ?? [user.user_id];
                const { encryptedMessage, senderKeyMap, iv, missingKeyUserIds } = await encryptGroupMessage({
                    messageText: plaintext,
                    groupParticipantIds: participants,
                    myUserId: user.user_id,
                    authToken: user.token,
                });
                if (missingKeyUserIds.length > 0) {
                    const names = missingKeyUserIds
                        .map(id => friends.find(f => f.user_id === id)?.first_name ?? 'A participant')
                        .join(', ');
                    showToast(`${names} hasn't set up encryption yet and won't be able to read this message`, 'error');
                }
                const encryptedPayload = JSON.stringify({
                    type: 'TEXT',
                    ciphertext: encryptedMessage,
                    iv,
                    sender_key_map: senderKeyMap,
                });

                const response = await authenticatedFetch(
                    `/chat/send`,
                    user.token,
                    {
                        method: 'POST',
                        body: JSON.stringify({
                            chat_id: chatIdStr,
                            sender_id: user.user_id,
                            encrypted_payload: encryptedPayload,
                            has_media: false,
                            media_type: 'NONE',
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
    // RENDER MESSAGE BUBBLE (with Rich Media Support)
    // ==========================================
    const renderMessage = useCallback(
        ({ item }: { item: Message }) => {
            const isOwnMessage = item.sender_id === user?.user_id;
            const isSendingMessage = item.status === 'sending';
            const isFailedMessage = item.status === 'failed';
            const payload = item.decryptedPayload ?? parseMessagePayload(item.encrypted_payload);

            return (
                <View
                    style={[
                        styles.messageContainer,
                        isOwnMessage ? styles.ownMessageContainer : styles.otherMessageContainer,
                    ]}
                >
                    {/* Other user's avatar in group chats - TAPPABLE */}
                    {!isOwnMessage && chat?.type === 'GROUP' && (
                        <TouchableOpacity
                            onPress={() => router.push(`/user/${item.sender_id}`)}
                            style={styles.avatarContainer}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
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
                        </TouchableOpacity>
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

                        {/* Conditional Media Rendering */}
                        {payload.type === 'TEXT' && (
                            payload.text === '🔒 Unable to decrypt' ? (
                                <Text style={styles.undecryptableText}>
                                    Message unavailable
                                </Text>
                            ) : (
                                <Text
                                    style={[
                                        styles.messageText,
                                        isOwnMessage && styles.ownMessageText,
                                        isFailedMessage && styles.failedMessageText,
                                    ]}
                                >
                                    {payload.text || '[Empty Message]'}
                                </Text>
                            )
                        )}

                        {/* IMAGE - Supports both encrypted (payload.media) and legacy (payload.media_url) formats */}
                        {payload.type === 'IMAGE' && (
                            payload.media?.url?.startsWith('file://') ? (
                                // Optimistic message: local file URI — render directly, no decrypt needed
                                <ExpoImage source={{ uri: payload.media.url }} style={styles.mediaImage} cachePolicy="memory" contentFit="cover" />
                            ) : payload.media ? (
                                // Encrypted remote image: download + decrypt via hook
                                <EncryptedMessageImage
                                    uri={JSON.stringify(payload.media)}
                                    style={styles.mediaImage}
                                    messageId={item.message_id}
                                />
                            ) : payload.media_url ? (
                                // Legacy format (backward compatibility)
                                <ExpoImage source={{ uri: payload.media_url }} style={styles.mediaImage} cachePolicy="disk" contentFit="cover" />
                            ) : null
                        )}

                        {/* VOICE - Scrubbable audio bubble with rate controls */}
                        {payload.type === 'VOICE' && (
                            <VoiceNoteBubble
                                audioUri={payload.media?.url || payload.media_url || ''}
                                messageId={item.message_id}
                                isMe={isOwnMessage}
                                mediaPayload={payload.media}
                            />
                        )}

                        {payload.type === 'LOCATION' && payload.metadata?.lat && payload.metadata?.lng && (
                            <TouchableOpacity
                                onPress={() => {
                                    const lat = payload.metadata!.lat;
                                    const lng = payload.metadata!.lng;
                                    const url = Platform.OS === 'ios'
                                        ? `maps://?q=${lat},${lng}`
                                        : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
                                    Linking.openURL(url);
                                }}
                                activeOpacity={0.85}
                            >
                                <View style={styles.locationCard}>
                                    <View style={styles.locationCardIcon}>
                                        <Ionicons name="location" size={32} color="#EF4444" />
                                    </View>
                                    <View style={styles.locationCardBody}>
                                        <Text style={styles.locationCardTitle}>Current Location</Text>
                                        <Text style={styles.locationCardCoords}>
                                            {payload.metadata!.lat!.toFixed(4)}, {payload.metadata!.lng!.toFixed(4)}
                                        </Text>
                                        <Text style={styles.locationCardHint}>Tap to open in Maps</Text>
                                    </View>
                                    <Ionicons name="chevron-forward" size={18} color={COLORS.lightText} />
                                </View>
                            </TouchableOpacity>
                        )}

                        {/* GIF - Supports both encrypted and legacy formats */}
                        {payload.type === 'GIF' && (
                            <Image
                                source={{ uri: payload.media?.url || payload.media_url || '' }}
                                style={styles.mediaGif}
                                onError={() => console.warn('[CHAT] GIF failed to load')}
                            />
                        )}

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
        <View style={[styles.emptyContainer, { transform: [{ scaleY: -1 }] }]}>
            <Ionicons name="chatbubbles-outline" size={72} color={COLORS.borderColor} />
            <Text style={styles.emptyText}>No messages yet</Text>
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
            {/* EVENT BANNER - opens detail modal */}
            {chat.type === 'GROUP' && eventData && (
                <TouchableOpacity
                    onPress={() => setShowEventModal(true)}
                    activeOpacity={0.85}
                    style={styles.eventHeaderCard}
                >
                    <View style={styles.eventHeaderLeft}>
                        <View style={styles.eventHeaderDot} />
                        <Text style={styles.eventHeaderLabel}>
                            {eventData.event_type === 'SPONTANEOUS' ? 'LIVE PING' : 'LONG PLAN'}
                        </Text>
                    </View>
                    <Text style={styles.eventHeaderTitle} numberOfLines={1}>
                        {eventData.title.toUpperCase()}
                    </Text>
                    <Text style={styles.eventHeaderDate}>
                        {new Date(eventData.start_time).toLocaleTimeString('en-US', {
                            hour: '2-digit',
                            minute: '2-digit',
                            timeZone: 'UTC',
                        })} UTC
                        {eventData.event_type === 'LONG_PLAN'
                            ? ` · ${new Date(eventData.start_time).toLocaleDateString('en-US', {
                                month: 'short', day: 'numeric', timeZone: 'UTC',
                            }).toUpperCase()}`
                            : ''}
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color={COLORS.purple} style={styles.eventHeaderChevron} />
                </TouchableOpacity>
            )}

            {/* EVENT DETAIL MODAL — passes null when closed to hide it */}
            <EventDetailModal
                event={showEventModal ? eventData : null}
                currentUserId={user?.user_id}
                currentUsername={user?.username}
                token={user?.token}
                isParticipating={true}
                onClose={() => setShowEventModal(false)}
                onParticipantPress={(uid) => { setShowEventModal(false); router.push(`/user/${uid}`); }}
                onEventUpdated={(updated) => setEventData(updated)}
                disableChat={true}
            />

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
                    <Text style={styles.headerTitle} numberOfLines={1}>{chatTitle}</Text>
                    <Text style={styles.headerSubtitle}>
                        {chat.type === 'GROUP'
                            ? `${chat.participants.length} Members`
                            : 'Encrypted'}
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
                    inverted
                    style={{ flex: 1 }}
                    contentContainerStyle={{ flexGrow: 1, paddingVertical: 12, paddingHorizontal: 8 }}
                    scrollEnabled={true}
                    removeClippedSubviews={false}
                    maxToRenderPerBatch={10}
                    updateCellsBatchingPeriod={50}
                />

                {/* Input Bar - INSTAGRAM STYLE PILL */}
                <View style={styles.inputContainer}>
                    {isRecording ? (
                        <View style={styles.recordingPill}>
                            <TouchableOpacity
                                style={styles.recordingCancelButton}
                                onPress={() => handleStopRecording(false)}
                            >
                                <Ionicons name="trash-outline" size={22} color={COLORS.error} />
                            </TouchableOpacity>
                            <View style={styles.recordingDot} />
                            <Text style={styles.recordingTimer}>
                                {String(Math.floor(recordingDuration / 60)).padStart(2, '0')}:
                                {String(recordingDuration % 60).padStart(2, '0')}
                            </Text>
                            <TouchableOpacity
                                style={styles.recordingSendButton}
                                onPress={() => handleStopRecording(true)}
                            >
                                <Ionicons name="send" size={18} color={COLORS.white} />
                            </TouchableOpacity>
                        </View>
                    ) : (
                        <View style={styles.inputPill}>
                            {/* Left Icons: + and Camera */}
                            <TouchableOpacity
                                style={styles.inputLeftButton}
                                onPress={() => setShowAttachmentSheet(true)}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                            >
                                <Ionicons name="add" size={24} color={COLORS.purple} />
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={styles.inputLeftButton}
                                onPress={handleImageFromCamera}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                            >
                                <Ionicons name="camera" size={20} color={COLORS.purple} />
                            </TouchableOpacity>

                            {/* TextInput in Center */}
                            <TextInput
                                style={styles.instagramTextInput}
                                placeholder="Aa"
                                placeholderTextColor={COLORS.greyText}
                                value={messageText}
                                onChangeText={setMessageText}
                                multiline
                                maxLength={500}
                                editable={!isSending}
                            />

                            {/* Emoji Button */}
                            <TouchableOpacity
                                style={styles.inputLeftButton}
                                onPress={() => setShowEmojiKeyboard(!showEmojiKeyboard)}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                            >
                                <Ionicons name="happy" size={20} color={COLORS.purple} />
                            </TouchableOpacity>

                            {/* Right Icon: Microphone or Send */}
                            <TouchableOpacity
                                style={[
                                    styles.inputRightButton,
                                    messageText.trim() && styles.inputRightButtonActive,
                                ]}
                                onPress={messageText.trim() ? handleSendMessage : handleVoiceNote}
                                disabled={isSending}
                            >
                                {isSending ? (
                                    <ActivityIndicator size="small" color={COLORS.purple} />
                                ) : messageText.trim() ? (
                                    <Ionicons name="send" size={20} color={COLORS.white} />
                                ) : (
                                    <Ionicons name="mic" size={20} color={COLORS.purple} />
                                )}
                            </TouchableOpacity>
                        </View>
                    )}

                    {/* Emoji Keyboard */}
                    <EmojiKeyboard
                        onEmojiSelected={(emoji) => {
                            setMessageText(prev => prev + emoji.emoji);
                        }}
                        open={showEmojiKeyboard}
                        onClose={() => setShowEmojiKeyboard(false)}
                    />
                </View>

                {/* ATTACHMENT BOTTOM SHEET */}
                <Modal
                    visible={showAttachmentSheet}
                    animationType="slide"
                    transparent={true}
                    onRequestClose={() => setShowAttachmentSheet(false)}
                >
                    <View style={styles.bottomSheetOverlay}>
                        <View style={styles.bottomSheetContainer}>
                            {/* Handle Bar */}
                            <View style={styles.handleBar} />

                            <Text style={styles.bottomSheetTitle}>Attachments</Text>

                            {/* Photo Library */}
                            <TouchableOpacity
                                style={styles.bottomSheetItem}
                                onPress={handleImageFromLibrary}
                            >
                                <View style={styles.bottomSheetItemIcon}>
                                    <Ionicons name="images" size={28} color={COLORS.purple} />
                                </View>
                                <View style={styles.bottomSheetItemContent}>
                                    <Text style={styles.bottomSheetItemTitle}>Photo Library</Text>
                                    <Text style={styles.bottomSheetItemSubtitle}>Choose from your photos</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={20} color={COLORS.lightText} />
                            </TouchableOpacity>

                            {/* Location */}
                            <TouchableOpacity
                                style={styles.bottomSheetItem}
                                onPress={handleLocationShare}
                            >
                                <View style={styles.bottomSheetItemIcon}>
                                    <Ionicons name="location" size={28} color={COLORS.purple} />
                                </View>
                                <View style={styles.bottomSheetItemContent}>
                                    <Text style={styles.bottomSheetItemTitle}>Location</Text>
                                    <Text style={styles.bottomSheetItemSubtitle}>Share your location</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={20} color={COLORS.lightText} />
                            </TouchableOpacity>

                            {/* GIFs */}
                            <TouchableOpacity
                                style={styles.bottomSheetItem}
                                onPress={handleOpenGifPicker}
                            >
                                <View style={styles.bottomSheetItemIcon}>
                                    <Ionicons name="play-circle" size={28} color={COLORS.purple} />
                                </View>
                                <View style={styles.bottomSheetItemContent}>
                                    <Text style={styles.bottomSheetItemTitle}>GIFs</Text>
                                    <Text style={styles.bottomSheetItemSubtitle}>Search and send GIFs</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={20} color={COLORS.lightText} />
                            </TouchableOpacity>

                            {/* Cancel Button */}
                            <TouchableOpacity
                                style={styles.bottomSheetCancel}
                                onPress={() => setShowAttachmentSheet(false)}
                            >
                                <Text style={styles.bottomSheetCancelText}>Cancel</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </Modal>

                {/* GIF PICKER MODAL */}
                <Modal
                    visible={showGifPicker}
                    animationType="slide"
                    transparent={false}
                    onRequestClose={() => setShowGifPicker(false)}
                >
                    <View style={styles.gifPickerContainer}>
                        {/* Header */}
                        <View style={[styles.gifPickerHeader, { paddingTop: insets.top }]}>
                            <TouchableOpacity
                                style={styles.gifPickerBackButton}
                                onPress={() => setShowGifPicker(false)}
                            >
                                <Ionicons name="chevron-back" size={28} color={COLORS.white} />
                            </TouchableOpacity>
                            <Text style={styles.gifPickerTitle}>Search GIFs</Text>
                            <View style={{ width: 40 }} />
                        </View>

                        {/* Search Bar */}
                        <View style={styles.gifPickerSearchContainer}>
                            <Ionicons name="search" size={20} color={COLORS.lightText} />
                            <TextInput
                                style={styles.gifPickerSearchInput}
                                placeholder="Search GIFs..."
                                placeholderTextColor={COLORS.greyText}
                                value={gifSearchQuery}
                                onChangeText={handleGifSearch}
                            />
                            {gifSearchQuery ? (
                                <TouchableOpacity onPress={() => handleGifSearch('')}>
                                    <Ionicons name="close" size={20} color={COLORS.lightText} />
                                </TouchableOpacity>
                            ) : null}
                        </View>

                        {/* GIF Grid */}
                        {isSearchingGifs ? (
                            <View style={styles.gifPickerLoadingContainer}>
                                <ActivityIndicator size="large" color={COLORS.purple} />
                            </View>
                        ) : (
                            <FlatList
                                data={gifs}
                                numColumns={2}
                                keyExtractor={(item, index) => `${item.id}-${index}`}
                                contentContainerStyle={styles.gifPickerGrid}
                                renderItem={({ item, index }) => (
                                    <TouchableOpacity
                                        style={styles.gifPickerItem}
                                        onPress={() => handleSelectGif(item)}
                                    >
                                        <Image
                                            source={{ uri: item.media?.[0]?.tinygif?.url }}
                                            style={styles.gifPickerImage}
                                        />
                                    </TouchableOpacity>
                                )}
                                ListEmptyComponent={
                                    <View style={styles.gifPickerEmpty}>
                                        <Ionicons name="sad-outline" size={48} color={COLORS.lightText} />
                                        <Text style={styles.gifPickerEmptyText}>No GIFs found</Text>
                                    </View>
                                }
                            />
                        )}
                    </View>
                </Modal>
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

    undecryptableText: {
        color: 'rgba(255,255,255,0.35)',
        fontSize: 13,
        fontStyle: 'italic',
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

    // ── Input bar (Instagram Style) ─────────────────────────────────────────────
    inputContainer: {
        paddingHorizontal: 12,
        paddingVertical: 10,
        paddingBottom: 14,
        borderTopWidth: 1,
        borderTopColor: COLORS.borderColor,
        backgroundColor: COLORS.background,
    },

    inputPill: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        backgroundColor: 'rgba(255, 255, 255, 0.05)',
        borderRadius: 24,
        paddingHorizontal: 8,
        paddingVertical: 6,
        gap: 8,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.1)',
    },

    inputLeftButton: {
        padding: 8,
        justifyContent: 'center',
        alignItems: 'center',
    },

    instagramTextInput: {
        flex: 1,
        color: COLORS.white,
        fontSize: 15,
        paddingVertical: 10,
        maxHeight: 90,
    },

    inputRightButton: {
        padding: 8,
        justifyContent: 'center',
        alignItems: 'center',
        borderRadius: 12,
    },

    inputRightButtonActive: {
        backgroundColor: COLORS.purple,
    },

    // ── Bottom Sheet (Attachments) ────────────────────────────────────────────
    bottomSheetOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
    },

    bottomSheetContainer: {
        backgroundColor: COLORS.surface,
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        paddingTop: 16,
        paddingBottom: 32,
        maxHeight: '75%',
    },

    handleBar: {
        width: 40,
        height: 4,
        backgroundColor: COLORS.borderColor,
        borderRadius: 2,
        alignSelf: 'center',
        marginBottom: 16,
    },

    bottomSheetTitle: {
        fontSize: 20,
        fontWeight: '800',
        color: COLORS.white,
        paddingHorizontal: 16,
        marginBottom: 16,
        letterSpacing: -0.5,
    },

    bottomSheetItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 16,
        gap: 12,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
    },

    bottomSheetItemIcon: {
        width: 50,
        height: 50,
        borderRadius: 12,
        backgroundColor: 'rgba(139, 44, 255, 0.1)',
        justifyContent: 'center',
        alignItems: 'center',
    },

    bottomSheetItemContent: {
        flex: 1,
    },

    bottomSheetItemTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: COLORS.white,
        marginBottom: 4,
    },

    bottomSheetItemSubtitle: {
        fontSize: 13,
        color: COLORS.lightText,
    },

    bottomSheetCancel: {
        marginHorizontal: 16,
        marginTop: 16,
        paddingVertical: 14,
        backgroundColor: COLORS.surfaceLight,
        borderRadius: 12,
        alignItems: 'center',
    },

    bottomSheetCancelText: {
        fontSize: 16,
        fontWeight: '700',
        color: COLORS.error,
    },

    // ── GIF Picker ─────────────────────────────────────────────────────────────
    gifPickerContainer: {
        flex: 1,
        backgroundColor: COLORS.background,
    },

    gifPickerHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
    },

    gifPickerBackButton: {
        padding: 4,
    },

    gifPickerTitle: {
        fontSize: 18,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -0.5,
    },

    gifPickerSearchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 16,
        marginVertical: 12,
        paddingHorizontal: 12,
        backgroundColor: COLORS.surface,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        gap: 8,
    },

    gifPickerSearchInput: {
        flex: 1,
        color: COLORS.white,
        fontSize: 15,
        paddingVertical: 10,
    },

    gifPickerGrid: {
        paddingHorizontal: 8,
        paddingVertical: 12,
    },

    gifPickerItem: {
        flex: 1,
        margin: 4,
        borderRadius: 12,
        overflow: 'hidden',
        aspectRatio: 1,
        backgroundColor: COLORS.surfaceLight,
    },

    gifPickerImage: {
        width: '100%',
        height: '100%',
        borderRadius: 12,
    },

    gifPickerLoadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },

    gifPickerEmpty: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 100,
    },

    gifPickerEmptyText: {
        fontSize: 16,
        color: COLORS.lightText,
        marginTop: 12,
    },

    // ── Media Button & Menu ────────────────────────────────────────────────────
    mediaButton: {
        padding: 6,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 4,
    },

    mediaMenu: {
        position: 'absolute',
        bottom: 62,
        left: 12,
        right: 12,
        backgroundColor: COLORS.surface,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        padding: 12,
        gap: 8,
        maxHeight: 280,
    },

    mediaMenuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 12,
        backgroundColor: COLORS.surfaceLight,
        gap: 12,
    },

    mediaMenuItemText: {
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '600',
    },

    mediaMenuClose: {
        backgroundColor: 'rgba(239, 68, 68, 0.1)',
        marginTop: 4,
        borderTopWidth: 1,
        borderTopColor: COLORS.borderColor,
        paddingTop: 12,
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

    // ── Rich Media Styles ─────────────────────────────────────────────────────
    mediaImage: {
        width: SCREEN_WIDTH * 0.65,
        height: 240,
        borderRadius: 12,
        marginVertical: 4,
    },

    mediaGif: {
        width: SCREEN_WIDTH * 0.65,
        height: 240,
        borderRadius: 12,
        marginVertical: 4,
    },

    voiceMessageContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 8,
    },

    voicePlayButton: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: 'rgba(0, 0, 0, 0.2)',
        justifyContent: 'center',
        alignItems: 'center',
    },

    voiceWaveform: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        flex: 1,
    },

    waveLine: {
        width: 3,
        backgroundColor: COLORS.lightText,
        borderRadius: 2,
    },

    waveLineActive: {
        backgroundColor: COLORS.white,
    },

    voiceDuration: {
        fontSize: 12,
        color: COLORS.lightText,
        minWidth: 30,
    },

    // ── Recording bar ────────────────────────────────────────────────────────
    recordingPill: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.05)',
        borderRadius: 24,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderWidth: 1,
        borderColor: COLORS.error,
        gap: 12,
    },

    recordingDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: COLORS.error,
    },

    recordingTimer: {
        flex: 1,
        fontSize: 16,
        fontWeight: '700',
        color: COLORS.white,
        letterSpacing: 1,
    },

    recordingCancelButton: {
        padding: 8,
    },

    recordingSendButton: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: COLORS.purple,
        justifyContent: 'center',
        alignItems: 'center',
    },

    locationCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: COLORS.surfaceLight,
        borderRadius: 14,
        padding: 12,
        gap: 10,
        width: SCREEN_WIDTH * 0.65,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
    },

    locationCardIcon: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: 'rgba(239, 68, 68, 0.12)',
        justifyContent: 'center',
        alignItems: 'center',
    },

    locationCardBody: {
        flex: 1,
        gap: 2,
    },

    locationCardTitle: {
        fontSize: 13,
        fontWeight: '700',
        color: COLORS.white,
    },

    locationCardCoords: {
        fontSize: 11,
        color: COLORS.lightText,
    },

    locationCardHint: {
        fontSize: 11,
        color: COLORS.purple,
        fontWeight: '600',
        marginTop: 2,
    },

    // ── Event Header Card ──────────────────────────────────────────────────────
    eventHeaderCard: {
        backgroundColor: COLORS.surface,
        borderBottomWidth: 2,
        borderBottomColor: COLORS.purple,
        paddingHorizontal: 16,
        paddingVertical: 10,
    },

    eventHeaderLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 4,
    },

    eventHeaderDot: {
        width: 7,
        height: 7,
        borderRadius: 4,
        backgroundColor: COLORS.purple,
    },

    eventHeaderLabel: {
        fontSize: 10,
        fontWeight: '900',
        color: COLORS.purple,
        letterSpacing: 2,
    },

    eventHeaderTitle: {
        fontSize: 15,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -0.3,
        marginBottom: 2,
    },

    eventHeaderDate: {
        fontSize: 10,
        fontWeight: '700',
        color: COLORS.lightText,
        letterSpacing: 0.5,
    },

    eventHeaderChevron: {
        position: 'absolute',
        right: 14,
        top: '50%',
    },
});
