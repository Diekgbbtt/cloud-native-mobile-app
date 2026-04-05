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

/** Returns true if the 8:30 AM posting window is currently open (i.e. >= 8:30 AM today). */
function isPostingWindowOpen(): boolean {
    const now = new Date();
    const open = new Date();
    open.setHours(8, 30, 0, 0);
    return now >= open;
}

/** "8:30 AM Apr 5" — the next window opening time. */
function nextWindowLabel(): string {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(8, 30, 0, 0);
    return (
        d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) +
        ' ' +
        d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    );
}

/** "8:29 AM Apr 5" — the deadline of the current window. */
function deadlineLabel(): string {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(8, 29, 0, 0);
    return (
        d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) +
        ' ' +
        d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    );
}

/** Convert "HH:MM" string to a full ISO timestamp for today. */
function timeInputToISO(hhMM: string): string {
    const [h, m] = hhMM.split(':').map(Number);
    const d = new Date();
    d.setHours(isNaN(h) ? 12 : h, isNaN(m) ? 0 : m, 0, 0);
    return d.toISOString();
}

interface EventEntry {
    title: string;
    time: string; // "HH:MM"
}

export default function CreatePostScreen() {
    const router = useRouter();
    const { user } = useAuth();
    const userId = (user as any)?.userId || (user as any)?.sub || '999';

    const [caption, setCaption] = useState('');
    const [mediaUri, setMediaUri] = useState<string | null>(null);
    const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
    const [publishing, setPublishing] = useState(false);

    const [alreadyPosted, setAlreadyPosted] = useState(false);
    const [windowOpen] = useState(isPostingWindowOpen);

    // Events planned for the day
    const [events, setEvents] = useState<EventEntry[]>([]);
    const [addingEvent, setAddingEvent] = useState(false);
    const [newEventTitle, setNewEventTitle] = useState('');
    const [newEventTime, setNewEventTime] = useState('');

    useEffect(() => {
        async function checkAlreadyPosted() {
            try {
                const res = await fetch(`${API_BASE_URL}/dailypost/posts?user_id=${userId}`, {
                    headers: { Authorization: user?.token },
                });
                const data = await res.json();
                const today = new Date().toDateString();
                const posted = (data.items ?? []).some(
                    (p: any) => new Date(p.created_at).toDateString() === today
                );
                setAlreadyPosted(posted);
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
                headers: { 'Content-Type': 'application/json', Authorization: user?.token },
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

    function confirmAddEvent() {
        if (!newEventTitle.trim()) return;
        setEvents(prev => [...prev, { title: newEventTitle.trim(), time: newEventTime.trim() || '12:00' }]);
        setNewEventTitle('');
        setNewEventTime('');
        setAddingEvent(false);
    }

    function removeEvent(idx: number) {
        setEvents(prev => prev.filter((_, i) => i !== idx));
    }

    async function publish() {
        if (!caption.trim()) return;
        setPublishing(true);
        try {
            const uploadedUrl = await uploadMedia();
            const res = await fetch(`${API_BASE_URL}/dailypost/create`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: user?.token },
                body: JSON.stringify({
                    user_id: userId,
                    post: caption.trim(),
                    events: events.map(ev => ({
                        title: ev.title,
                        start_time: timeInputToISO(ev.time),
                        scope: 'PERSONAL',
                    })),
                    media_url: uploadedUrl,
                    media_type: mediaType,
                }),
            });
            if (!res.ok) throw new Error(`Status ${res.status}`);
            router.back();
        } catch {
            Alert.alert('Error', 'Could not publish post. Is the dailypost service running?');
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

                    {/* Events section */}
                    <View style={styles.eventsSection}>
                        <View style={styles.eventsSectionHeader}>
                            <Text style={styles.label}>EVENTS TODAY</Text>
                            {canPost && (
                                <TouchableOpacity onPress={() => setAddingEvent(true)} style={styles.addEventBtn}>
                                    <Ionicons name="add" size={16} color={COLORS.purple} />
                                    <Text style={styles.addEventBtnText}>ADD</Text>
                                </TouchableOpacity>
                            )}
                        </View>

                        {events.length === 0 && !addingEvent && (
                            <Text style={styles.eventsEmpty}>NO EVENTS ADDED YET.</Text>
                        )}

                        {events.map((ev, idx) => (
                            <View key={idx} style={styles.eventChip}>
                                <Ionicons name="flash-outline" size={13} color={COLORS.purple} />
                                <Text style={styles.eventChipTitle}>{ev.title.toUpperCase()}</Text>
                                <Text style={styles.eventChipTime}>{ev.time}</Text>
                                {canPost && (
                                    <TouchableOpacity onPress={() => removeEvent(idx)} style={{ marginLeft: 8 }}>
                                        <Ionicons name="close-circle" size={16} color={COLORS.greyText} />
                                    </TouchableOpacity>
                                )}
                            </View>
                        ))}

                        {addingEvent && (
                            <View style={styles.addEventForm}>
                                <TextInput
                                    style={styles.addEventInput}
                                    placeholder="EVENT TITLE"
                                    placeholderTextColor={COLORS.greyText}
                                    value={newEventTitle}
                                    onChangeText={setNewEventTitle}
                                    autoFocus
                                />
                                <TextInput
                                    style={[styles.addEventInput, { width: 90 }]}
                                    placeholder="HH:MM"
                                    placeholderTextColor={COLORS.greyText}
                                    value={newEventTime}
                                    onChangeText={setNewEventTime}
                                    keyboardType="numbers-and-punctuation"
                                    maxLength={5}
                                />
                                <TouchableOpacity style={styles.addEventConfirm} onPress={confirmAddEvent}>
                                    <Ionicons name="checkmark" size={18} color={COLORS.background} />
                                </TouchableOpacity>
                                <TouchableOpacity style={styles.addEventCancel} onPress={() => { setAddingEvent(false); setNewEventTitle(''); setNewEventTime(''); }}>
                                    <Ionicons name="close" size={18} color={COLORS.lightText} />
                                </TouchableOpacity>
                            </View>
                        )}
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

    eventsSection: { marginBottom: 30 },
    eventsSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
    addEventBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: COLORS.purple, borderRadius: 10, paddingVertical: 4, paddingHorizontal: 10 },
    addEventBtnText: { color: COLORS.purple, fontSize: 11, fontWeight: '900', letterSpacing: 1 },
    eventsEmpty: { color: COLORS.greyText, fontSize: 12, fontWeight: '700', letterSpacing: 1, paddingVertical: 8 },
    eventChip: {
        flexDirection: 'row', alignItems: 'center', gap: 8,
        backgroundColor: COLORS.cardDark, borderRadius: 12, borderWidth: 1, borderColor: COLORS.borderColor,
        paddingVertical: 10, paddingHorizontal: 14, marginBottom: 8,
    },
    eventChipTitle: { flex: 1, color: COLORS.white, fontSize: 12, fontWeight: '900', letterSpacing: 0.5 },
    eventChipTime: { color: COLORS.lightText, fontSize: 11, fontWeight: '700' },
    addEventForm: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
    addEventInput: {
        flex: 1, backgroundColor: COLORS.cardDark, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14,
        color: COLORS.white, fontSize: 13, fontWeight: '700', borderWidth: 1, borderColor: COLORS.borderColor,
    },
    addEventConfirm: { backgroundColor: COLORS.purple, borderRadius: 10, padding: 10 },
    addEventCancel: { borderWidth: 1, borderColor: COLORS.borderColor, borderRadius: 10, padding: 10 },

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
