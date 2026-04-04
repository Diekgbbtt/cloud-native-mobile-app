import React, { useState, useEffect } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    KeyboardAvoidingView, Platform, ScrollView, Image,
    Alert, ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '@/app/context/AuthContext';

const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
};

const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;

export default function CreatePostScreen() {
    const router = useRouter();
    const { user } = useAuth();
    const [caption, setCaption] = useState('');
    const [mediaUri, setMediaUri] = useState<string | null>(null);
    const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
    const [publishing, setPublishing] = useState(false);

    const userId = (user as any)?.userId || (user as any)?.sub || '999';
    const [alreadyPosted, setAlreadyPosted] = useState(false);
    const [nextPostTime, setNextPostTime] = useState('');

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
                if (posted) {
                    setAlreadyPosted(true);
                    const tomorrow = new Date();
                    tomorrow.setDate(tomorrow.getDate() + 1);
                    tomorrow.setHours(8, 31, 0, 0);
                    setNextPostTime(
                        tomorrow.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) +
                        ' ' + tomorrow.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                    );
                }
            } catch {
                // ignore — allow posting if check fails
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
                    events: [],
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

                    <TouchableOpacity style={styles.mediaPlaceholder} onPress={pickMedia}>
                        {mediaUri ? (
                            <Image source={{ uri: mediaUri }} style={styles.mediaPreview} resizeMode="cover" />
                        ) : (
                            <>
                                <Ionicons name="camera" size={32} color={COLORS.purple} style={{ marginBottom: 10 }} />
                                <Text style={styles.mediaText}>ATTACH MEDIA</Text>
                            </>
                        )}
                    </TouchableOpacity>

                    <View style={styles.inputContainer}>
                        <Text style={styles.label}>CAPTION</Text>
                        <TextInput
                            style={styles.textArea}
                            placeholder="WHAT'S HAPPENING?"
                            placeholderTextColor={COLORS.greyText}
                            multiline
                            maxLength={300}
                            value={caption}
                            onChangeText={setCaption}
                        />
                    </View>

                </ScrollView>

                <View style={styles.footer}>
                    {alreadyPosted ? (
                        <View style={[styles.button, styles.buttonDisabled]}>
                            <Ionicons name="checkmark-circle" size={20} color={COLORS.lightText} style={{ marginRight: 8 }} />
                            <Text style={[styles.buttonText, { color: COLORS.lightText }]}>
                                NEXT DISPATCH: {nextPostTime}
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

    titleSection: { marginBottom: 40 },
    title: { fontSize: 52, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: { fontSize: 52, fontWeight: '900', color: COLORS.purple, letterSpacing: -2, marginTop: -10 },
    subtitle: {
        fontSize: 12, color: COLORS.lightText, fontWeight: '900', letterSpacing: 2,
        marginTop: 15, borderLeftWidth: 2, borderLeftColor: COLORS.purple, paddingLeft: 10,
    },

    mediaPlaceholder: {
        height: 250, backgroundColor: COLORS.cardDark, borderRadius: 24,
        justifyContent: 'center', alignItems: 'center', marginBottom: 30,
        borderWidth: 2, borderColor: COLORS.borderColor, borderStyle: 'dashed',
        overflow: 'hidden',
    },
    mediaPreview: { width: '100%', height: '100%' },
    mediaText: { color: COLORS.purple, fontSize: 13, fontWeight: '900', letterSpacing: 2 },

    inputContainer: { marginBottom: 30 },
    label: { fontSize: 12, fontWeight: '900', color: COLORS.white, marginBottom: 10, letterSpacing: 1.5 },
    textArea: {
        backgroundColor: COLORS.cardDark, borderRadius: 20, padding: 20,
        color: COLORS.white, fontSize: 16, fontWeight: '600',
        borderWidth: 2, borderColor: COLORS.borderColor, minHeight: 120, textAlignVertical: 'top',
    },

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
