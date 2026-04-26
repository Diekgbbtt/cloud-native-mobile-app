import { useState, useEffect } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    KeyboardAvoidingView, Platform, ScrollView, Image,
    Alert, ActivityIndicator,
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
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    green: '#22C55E',
};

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

export default function CreatePostScreen() {
    const router = useRouter();
    const { user, updateUser } = useAuth();
    const userId = user?.user_id;

    const [caption, setCaption] = useState('');
    const [mediaUri, setMediaUri] = useState<string | null>(null);
    const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
    const [publishing, setPublishing] = useState(false);
    const [alreadyPosted, setAlreadyPosted] = useState(false);
    const [windowOpen] = useState(isPostingWindowOpen);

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

    async function publish() {
        if (!caption.trim() || !userId) return;
        setPublishing(true);
        try {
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
                router.back();
                return;
            }
            if (res.status === 403) {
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

            updateUser({ has_posted_today: true });
            setAlreadyPosted(true);

            // Share with all friends automatically
            try {
                const friendsRes = await fetch(`${API_BASE_URL}/social/friends?user_id=${userId}`, {
                    headers: { Authorization: `Bearer ${user?.token}` },
                });
                if (friendsRes.ok) {
                    const data = await friendsRes.json();
                    const allFriendIds: string[] = (data.friends ?? []).map((f: { friend_id: string }) => f.friend_id);
                    if (allFriendIds.length > 0) {
                        await fetch(`${API_BASE_URL}/dailypost/share`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` },
                            body: JSON.stringify({ post_id: postId, sender_id: userId, friend_ids: allFriendIds }),
                        });
                    }
                }
            } catch {}

            router.back();
        } catch (err: any) {
            Alert.alert('Error', err?.message ?? 'Could not publish post. Is the dailypost service running?');
        } finally {
            setPublishing(false);
        }
    }

    const canPost = windowOpen && !alreadyPosted;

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
});
