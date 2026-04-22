import { useState, useEffect } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    KeyboardAvoidingView, Platform, ScrollView, Image,
    Alert, ActivityIndicator, Modal, FlatList, useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '@/app/context/AuthContext';
import { getApiBaseUrl } from '@/constants/apiUrl';

const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    purpleDim: '#2A1045',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    green: '#22C55E',
};

const MAX_RECIPIENTS = 15;

const API_BASE_URL = getApiBaseUrl();

/** Returns true if the 8:30 AM posting window is currently open (i.e. >= 8:30 AM UTC). */
function isPostingWindowOpen(): boolean {
    const now = new Date();
    const open = new Date();
    open.setUTCHours(8, 30, 0, 0);
    return now >= open;
}

/** "8:30 AM Apr 5" — the next window opening time (always shown in UTC). */
function nextWindowLabel(): string {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + 1);
    d.setUTCHours(8, 30, 0, 0);
    return (
        d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) +
        ' ' +
        d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    );
}

/** "8:29 AM Apr 5" — the deadline of the current window (always shown in UTC). */
function deadlineLabel(): string {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + 1);
    d.setUTCHours(8, 29, 0, 0);
    return (
        d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) +
        ' ' +
        d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    );
}

interface FriendItem {
    friend_id: string;
    username: string;
    display_name: string;
    profile_picture_url?: string;
}

// ---------------------------------------------------------------------------
// Friend row inside the share modal
// ---------------------------------------------------------------------------
function FriendRow({
    item,
    selected,
    disabled,
    onToggle,
}: {
    item: FriendItem;
    selected: boolean;
    disabled: boolean;
    onToggle: () => void;
}) {
    const initials = item.display_name
        .split(' ')
        .map(w => w[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);

    return (
        <TouchableOpacity
            style={[styles.friendRow, selected && styles.friendRowSelected]}
            onPress={onToggle}
            disabled={disabled && !selected}
            activeOpacity={0.7}
        >
            {item.profile_picture_url ? (
                <Image source={{ uri: item.profile_picture_url }} style={styles.friendAvatar} />
            ) : (
                <View style={[styles.friendAvatar, styles.friendAvatarPlaceholder]}>
                    <Text style={styles.friendAvatarInitials}>{initials}</Text>
                </View>
            )}
            <View style={styles.friendInfo}>
                <Text style={styles.friendName}>{item.display_name}</Text>
                <Text style={styles.friendUsername}>@{item.username}</Text>
            </View>
            <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                {selected && <Ionicons name="checkmark" size={14} color={COLORS.white} />}
            </View>
        </TouchableOpacity>
    );
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------
export default function CreatePostScreen() {
    const router = useRouter();
    const { user, updateUser } = useAuth();
    const { height: screenHeight } = useWindowDimensions();
    const userId = user?.user_id;

    const [caption, setCaption] = useState('');
    const [mediaUri, setMediaUri] = useState<string | null>(null);
    const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
    const [publishing, setPublishing] = useState(false);

    const [alreadyPosted, setAlreadyPosted] = useState(false);
    const [windowOpen] = useState(isPostingWindowOpen);


    // Share modal
    const [showShareModal, setShowShareModal] = useState(false);
    const [friends, setFriends] = useState<FriendItem[]>([]);
    const [selectedFriends, setSelectedFriends] = useState<Set<string>>(new Set());
    const [loadingFriends, setLoadingFriends] = useState(false);
    const [sharing, setSharing] = useState(false);

    useEffect(() => {
        async function checkAlreadyPosted() {
            try {
                const res = await fetch(`${API_BASE_URL}/dailypost/posts?user_id=${userId}`, {
                    headers: { Authorization: `Bearer ${user?.token}` },
                });
                const data = await res.json();
                setAlreadyPosted((data.items ?? []).length > 0);
            } catch {
                // allow posting if check fails
            }
        }
        checkAlreadyPosted();
    }, [userId]);

    async function pickMedia() {
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images', 'videos'],
            quality: 0.8,
        });
        if (!result.canceled && result.assets[0]) {
            const asset = result.assets[0];
            setMediaUri(asset.uri);
            setMediaType(asset.type === 'video' ? 'video' : 'image');
        }
    }

    async function uploadMedia(): Promise<string | null> {
        if (!mediaUri || !mediaType) return null;
        try {
            const ext = mediaUri.split('.').pop()?.split('?')[0] ?? (mediaType === 'video' ? 'mp4' : 'jpg');
            const contentType = mediaType === 'video' ? `video/${ext}` : `image/${ext}`;
            const fileName = `${Date.now()}.${ext}`;

            const res = await fetch(`${API_BASE_URL}/dailypost/media/upload-url`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` },
                body: JSON.stringify({ user_id: userId, file_name: fileName, content_type: contentType }),
            });
            const { upload_url, public_url } = await res.json();
            const blob = await fetch(mediaUri).then(r => r.blob());
            await fetch(upload_url, { method: 'PUT', body: blob, headers: { 'Content-Type': contentType } });
            return public_url;
        } catch {
            return null;
        }
    }

    function toggleFriend(id: string) {
        setSelectedFriends((prev: Set<string>) => {
            const next = new Set<string>(prev);
            if (next.has(id)) {
                next.delete(id);
            } else if (next.size < MAX_RECIPIENTS) {
                next.add(id);
            }
            return next;
        });
    }

    async function loadFriends() {
        setLoadingFriends(true);
        try {
            const res = await fetch(`${API_BASE_URL}/social/friends?user_id=${userId}`, {
                headers: { Authorization: `Bearer ${user?.token}` },
            });
            if (!res.ok) { setFriends([]); return; }
            const data = await res.json();
            const friendList: { friend_id: string }[] = data.friends ?? [];

            // Enrich with profiles in parallel
            const profileResults = await Promise.allSettled(
                friendList.map((f: { friend_id: string }) =>
                    fetch(`${API_BASE_URL}/user/profile?user_id=${f.friend_id}`, {
                        headers: { Authorization: `Bearer ${user?.token}` },
                    }).then(r => r.ok ? r.json() : null)
                )
            );

            const enriched: FriendItem[] = friendList.map((f: { friend_id: string }, i: number) => {
                const result = profileResults[i];
                const p = result.status === 'fulfilled' ? result.value : null;
                const first = p?.first_name ?? '';
                const last = p?.last_name ?? '';
                return {
                    friend_id: f.friend_id,
                    username: p?.username ?? f.friend_id,
                    display_name: (first + ' ' + last).trim() || (p?.username ?? f.friend_id),
                    profile_picture_url: p?.profile_picture_url,
                };
            });
            setFriends(enriched);
        } catch {
            setFriends([]);
        } finally {
            setLoadingFriends(false);
        }
    }

    async function publish() {
        if (!caption.trim()) return;
        if (!userId) {
            Alert.alert('Error', 'Not signed in. Please restart the app.');
            return;
        }
        setPublishing(true);
        try {
            // Just load friends and open the modal — post is not created yet
            setSelectedFriends(new Set());
            await loadFriends();
            setShowShareModal(true);
        } catch (err: any) {
            Alert.alert('Error', err?.message ?? 'Something went wrong.');
        } finally {
            setPublishing(false);
        }
    }

    async function sendShare() {
        if (!userId) {
            setShowShareModal(false);
            return;
        }
        setSharing(true);
        try {
            // Step 1: create the post
            const uploadedUrl = await uploadMedia();
            const res = await fetch(`${API_BASE_URL}/dailypost/create`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` },
                body: JSON.stringify({
                    user_id: userId,
                    post: caption.trim(),
                    media_url: uploadedUrl,
                    media_type: mediaType,
                }),
            });
            if (res.status === 409) {
                setAlreadyPosted(true);
                setShowShareModal(false);
                router.back();
                return;
            }
            if (res.status === 403) {
                setShowShareModal(false);
                Alert.alert('Too Early', 'The posting window opens at 8:30 AM UTC.');
                return;
            }
            if (!res.ok) {
                let detail = `HTTP ${res.status}`;
                try { const errBody = await res.json(); detail = errBody?.detail ?? detail; } catch {}
                throw new Error(detail);
            }
            const postData = await res.json();
            const postId = postData.post_id;

            // Sync global state immediately so other screens can unlock without waiting for a refetch.
            updateUser({ has_posted_today: true });
            setAlreadyPosted(true);

            // Step 2: share with selected + random fill
            const selected = Array.from(selectedFriends);
            const remaining = MAX_RECIPIENTS - selected.length;
            const unselected = friends
                .filter((f: FriendItem) => !selectedFriends.has(f.friend_id))
                .map((f: FriendItem) => f.friend_id)
                .sort(() => Math.random() - 0.5)
                .slice(0, remaining);
            const allRecipients = [...selected, ...unselected];

            if (allRecipients.length > 0) {
                await fetch(`${API_BASE_URL}/dailypost/share`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` },
                    body: JSON.stringify({
                        post_id: postId,
                        sender_id: userId,
                        friend_ids: allRecipients,
                    }),
                });
            }

            setShowShareModal(false);
            router.back();
        } catch (err: any) {
            Alert.alert('Error', err?.message ?? 'Could not publish post. Is the dailypost service running?');
        } finally {
            setSharing(false);
        }
    }

    function cancelShare() {
        setShowShareModal(false);
        // Post has NOT been created — user returns to the edit screen
    }

    const canPost = windowOpen && !alreadyPosted;
    const selectedCount = selectedFriends.size;
    const atLimit = selectedCount >= MAX_RECIPIENTS;

    return (
        <View style={styles.container}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>

                <View style={styles.header}>
                    <TouchableOpacity onPress={() => router.back()} style={styles.closeButton}>
                        <Ionicons name="close" size={32} color={COLORS.white} />
                    </TouchableOpacity>
                </View>

                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

                    <View style={styles.titleSection}>
                        <Text style={styles.title}>FIELD /</Text>
                        <Text style={styles.titleHighlight}>UPDATE</Text>
                        <Text style={styles.subtitle}>BROADCAST TO THE INNER CIRCLE.</Text>
                    </View>

                    {/* Window status banner */}
                    {alreadyPosted ? (
                        <View style={[styles.windowBanner, { borderColor: COLORS.green }]}>
                            <Ionicons name="checkmark-circle" size={16} color={COLORS.green} />
                            <Text style={[styles.windowBannerText, { color: COLORS.green }]}>
                                POSTED TODAY // NEXT WINDOW: {nextWindowLabel()}
                            </Text>
                        </View>
                    ) : !windowOpen ? (
                        <View style={styles.windowBanner}>
                            <Ionicons name="time-outline" size={16} color={COLORS.lightText} />
                            <Text style={styles.windowBannerText}>
                                WINDOW OPENS AT 8:30 AM TODAY
                            </Text>
                        </View>
                    ) : (
                        <View style={[styles.windowBanner, { borderColor: COLORS.purple }]}>
                            <Ionicons name="flash" size={16} color={COLORS.purple} />
                            <Text style={[styles.windowBannerText, { color: COLORS.purple }]}>
                                POST BY {deadlineLabel()}
                            </Text>
                        </View>
                    )}

                    <TouchableOpacity
                        style={[styles.mediaPlaceholder, !canPost && styles.disabledSection]}
                        onPress={canPost ? pickMedia : undefined}
                        activeOpacity={canPost ? 0.7 : 1}
                    >
                        {mediaUri ? (
                            <Image source={{ uri: mediaUri }} style={styles.mediaPreview} resizeMode="cover" />
                        ) : (
                            <>
                                <Ionicons name="camera" size={32} color={canPost ? COLORS.purple : COLORS.greyText} style={{ marginBottom: 10 }} />
                                <Text style={[styles.mediaText, !canPost && { color: COLORS.greyText }]}>ATTACH MEDIA</Text>
                            </>
                        )}
                    </TouchableOpacity>

                    <View style={styles.inputContainer}>
                        <Text style={styles.label}>CAPTION</Text>
                        <TextInput
                            style={[styles.textArea, !canPost && styles.disabledInput]}
                            placeholder="WHAT'S HAPPENING?"
                            placeholderTextColor={COLORS.greyText}
                            multiline
                            maxLength={300}
                            value={caption}
                            onChangeText={setCaption}
                            editable={canPost}
                        />
                    </View>

                </ScrollView>

                <View style={styles.footer}>
                    {alreadyPosted ? (
                        <View style={[styles.button, styles.buttonDisabled]}>
                            <Ionicons name="checkmark-circle" size={20} color={COLORS.green} style={{ marginRight: 8 }} />
                            <Text style={[styles.buttonText, { color: COLORS.lightText }]}>
                                ALREADY POSTED TODAY
                            </Text>
                        </View>
                    ) : !windowOpen ? (
                        <View style={[styles.button, styles.buttonDisabled]}>
                            <Ionicons name="time-outline" size={20} color={COLORS.lightText} style={{ marginRight: 8 }} />
                            <Text style={[styles.buttonText, { color: COLORS.lightText }]}>
                                OPENS AT 8:30 AM
                            </Text>
                        </View>
                    ) : (
                        <TouchableOpacity
                            style={[styles.button, (!caption.trim() || publishing) && styles.buttonDisabled]}
                            disabled={!caption.trim() || publishing}
                            onPress={publish}
                        >
                            {publishing ? (
                                <ActivityIndicator color={COLORS.background} />
                            ) : (
                                <>
                                    <Text style={styles.buttonText}>PUBLISH POST</Text>
                                    <Ionicons name="arrow-up" size={20} color={COLORS.background} style={{ marginLeft: 8 }} />
                                </>
                            )}
                        </TouchableOpacity>
                    )}
                </View>

            </KeyboardAvoidingView>

            {/* ----------------------------------------------------------------
                Share modal — choose up to 15 friends to receive this dispatch
            ---------------------------------------------------------------- */}
            <Modal
                visible={showShareModal}
                transparent
                animationType="fade"
                onRequestClose={cancelShare}
                statusBarTranslucent
            >
                <View style={styles.modalBackdrop}>
                    <View style={[styles.modalCard, { maxHeight: screenHeight * 0.72 }]}>

                        {/* Modal header */}
                        <View style={styles.modalHeader}>
                            <View style={styles.modalTitleRow}>
                                <Ionicons name="flash" size={18} color={COLORS.purple} />
                                <Text style={styles.modalTitle}>WHO GETS YOUR DISPATCH?</Text>
                            </View>
                            <Text style={styles.modalSubtitle}>
                                Pick up to {MAX_RECIPIENTS} friends. Remaining slots are filled randomly.
                            </Text>

                            {/* Selection counter pill */}
                            <View style={styles.counterRow}>
                                <View style={[
                                    styles.counterPill,
                                    atLimit && styles.counterPillFull,
                                ]}>
                                    <Text style={[
                                        styles.counterText,
                                        atLimit && styles.counterTextFull,
                                    ]}>
                                        {selectedCount} / {MAX_RECIPIENTS} SELECTED
                                    </Text>
                                </View>
                                {atLimit && (
                                    <Text style={styles.limitNote}>MAX REACHED</Text>
                                )}
                            </View>
                        </View>

                        <View style={styles.modalDivider} />

                        {/* Friend list */}
                        {loadingFriends ? (
                            <View style={styles.modalLoading}>
                                <ActivityIndicator size="large" color={COLORS.purple} />
                                <Text style={styles.modalLoadingText}>LOADING FRIENDS...</Text>
                            </View>
                        ) : friends.length === 0 ? (
                            <View style={styles.modalEmpty}>
                                <Ionicons name="people-outline" size={40} color={COLORS.greyText} />
                                <Text style={styles.modalEmptyText}>NO FRIENDS YET</Text>
                                <Text style={styles.modalEmptySubtext}>
                                    Add friends to choose who sees your dispatch.
                                </Text>
                            </View>
                        ) : (
                            <FlatList<FriendItem>
                                data={friends}
                                keyExtractor={(item: FriendItem) => item.friend_id}
                                renderItem={({ item }: { item: FriendItem }) => (
                                    <FriendRow
                                        item={item}
                                        selected={selectedFriends.has(item.friend_id)}
                                        disabled={atLimit}
                                        onToggle={() => toggleFriend(item.friend_id)}
                                    />
                                )}
                                style={styles.friendList}
                                showsVerticalScrollIndicator={false}
                                contentContainerStyle={{ paddingVertical: 8 }}
                            />
                        )}

                        <View style={styles.modalDivider} />

                        {/* Modal footer */}
                        <View style={styles.modalFooter}>
                            <TouchableOpacity
                                style={[styles.modalSendButton, sharing && styles.buttonDisabled]}
                                onPress={sendShare}
                                disabled={sharing}
                            >
                                {sharing ? (
                                    <ActivityIndicator color={COLORS.white} />
                                ) : (
                                    <>
                                        <Ionicons name="send" size={16} color={COLORS.white} style={{ marginRight: 8 }} />
                                        <Text style={styles.modalSendText}>SEND</Text>
                                    </>
                                )}
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={styles.modalSkipButton}
                                onPress={cancelShare}
                                disabled={sharing}
                            >
                                <Text style={styles.modalSkipText}>CANCEL</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.background },
    header: {
        paddingHorizontal: 20,
        paddingTop: Platform.OS === 'ios' ? 60 : 40,
        paddingBottom: 20,
        alignItems: 'flex-start',
    },
    closeButton: { padding: 4, marginLeft: -4 },
    scrollContent: { paddingHorizontal: 20, paddingBottom: 40 },

    titleSection: { marginBottom: 24 },
    title: { fontSize: 52, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: { fontSize: 52, fontWeight: '900', color: COLORS.purple, letterSpacing: -2, marginTop: -10 },
    subtitle: {
        fontSize: 12, color: COLORS.lightText, fontWeight: '900', letterSpacing: 2,
        marginTop: 15, borderLeftWidth: 2, borderLeftColor: COLORS.purple, paddingLeft: 10,
    },

    windowBanner: {
        flexDirection: 'row', alignItems: 'center', gap: 8,
        borderWidth: 1, borderColor: COLORS.borderColor, borderRadius: 12,
        paddingVertical: 10, paddingHorizontal: 14, marginBottom: 24,
    },
    windowBannerText: {
        color: COLORS.lightText, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, flex: 1,
    },

    mediaPlaceholder: {
        height: 250, backgroundColor: COLORS.cardDark, borderRadius: 24,
        justifyContent: 'center', alignItems: 'center', marginBottom: 30,
        borderWidth: 2, borderColor: COLORS.borderColor, borderStyle: 'dashed',
        overflow: 'hidden',
    },
    mediaPreview: { width: '100%', height: '100%' },
    mediaText: { color: COLORS.purple, fontSize: 13, fontWeight: '900', letterSpacing: 2 },
    disabledSection: { opacity: 0.4 },

    inputContainer: { marginBottom: 24 },
    label: { fontSize: 12, fontWeight: '900', color: COLORS.white, marginBottom: 10, letterSpacing: 1.5 },
    textArea: {
        backgroundColor: COLORS.cardDark, borderRadius: 20, padding: 20,
        color: COLORS.white, fontSize: 16, fontWeight: '600',
        borderWidth: 2, borderColor: COLORS.borderColor, minHeight: 120, textAlignVertical: 'top',
    },
    disabledInput: { opacity: 0.4 },

    footer: {
        padding: 20, paddingBottom: Platform.OS === 'ios' ? 40 : 20,
        borderTopWidth: 2, borderTopColor: COLORS.borderColor, backgroundColor: COLORS.background,
    },
    button: {
        backgroundColor: COLORS.purple, borderRadius: 30, paddingVertical: 20,
        flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
        borderWidth: 2, borderColor: COLORS.purple,
    },
    buttonDisabled: { backgroundColor: COLORS.cardDark, borderColor: COLORS.borderColor, opacity: 0.7 },
    buttonText: { color: COLORS.background, fontSize: 15, fontWeight: '900', letterSpacing: 2 },

    // -------------------------------------------------------------------------
    // Modal
    // -------------------------------------------------------------------------
    modalBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.88)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    modalCard: {
        width: '100%',
        maxWidth: 480,
        backgroundColor: COLORS.cardDark,
        borderRadius: 28,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        overflow: 'hidden',
    },
    modalHeader: {
        paddingHorizontal: 20,
        paddingTop: 24,
        paddingBottom: 16,
    },
    modalTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 8,
    },
    modalTitle: {
        fontSize: 16,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 1.5,
    },
    modalSubtitle: {
        fontSize: 12,
        fontWeight: '600',
        color: COLORS.lightText,
        lineHeight: 18,
        marginBottom: 14,
    },
    counterRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    counterPill: {
        backgroundColor: '#1A1A1A',
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        borderRadius: 20,
        paddingVertical: 5,
        paddingHorizontal: 12,
    },
    counterPillFull: {
        backgroundColor: COLORS.purpleDim,
        borderColor: COLORS.purple,
    },
    counterText: {
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 1.5,
    },
    counterTextFull: {
        color: COLORS.purple,
    },
    limitNote: {
        fontSize: 10,
        fontWeight: '900',
        color: COLORS.purple,
        letterSpacing: 2,
    },
    modalDivider: {
        height: 1,
        backgroundColor: COLORS.borderColor,
    },
    friendList: {
        flexGrow: 0,
    },
    friendRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 12,
        gap: 14,
    },
    friendRowSelected: {
        backgroundColor: '#18102A',
    },
    friendAvatar: {
        width: 44,
        height: 44,
        borderRadius: 22,
    },
    friendAvatarPlaceholder: {
        backgroundColor: '#2A1045',
        justifyContent: 'center',
        alignItems: 'center',
    },
    friendAvatarInitials: {
        fontSize: 14,
        fontWeight: '900',
        color: COLORS.purple,
    },
    friendInfo: {
        flex: 1,
    },
    friendName: {
        fontSize: 14,
        fontWeight: '800',
        color: COLORS.white,
        marginBottom: 2,
    },
    friendUsername: {
        fontSize: 12,
        fontWeight: '600',
        color: COLORS.lightText,
    },
    checkbox: {
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
    },
    checkboxSelected: {
        backgroundColor: COLORS.purple,
        borderColor: COLORS.purple,
    },
    modalLoading: {
        paddingVertical: 40,
        alignItems: 'center',
        gap: 12,
    },
    modalLoadingText: {
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 2,
    },
    modalEmpty: {
        paddingVertical: 36,
        alignItems: 'center',
        gap: 10,
    },
    modalEmptyText: {
        fontSize: 13,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 2,
    },
    modalEmptySubtext: {
        fontSize: 12,
        fontWeight: '600',
        color: COLORS.greyText,
        textAlign: 'center',
        paddingHorizontal: 24,
    },
    modalFooter: {
        padding: 16,
        gap: 10,
    },
    modalSendButton: {
        backgroundColor: COLORS.purple,
        borderRadius: 24,
        paddingVertical: 16,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
    },
    modalSendText: {
        fontSize: 13,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 1.5,
    },
    modalSkipButton: {
        borderRadius: 24,
        paddingVertical: 12,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: COLORS.borderColor,
    },
    modalSkipText: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 2,
    },
});
