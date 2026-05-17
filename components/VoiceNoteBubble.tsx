import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { Audio, AVPlaybackStatus } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import { Ionicons } from '@expo/vector-icons';
import CryptoJS from 'crypto-js';

type Props = {
    audioUri: string;
    messageId: string;
    isMe: boolean;
    mediaPayload?: {
        url: string;
        aes_key?: string;          // legacy CBC key (plaintext)
        iv?: string;
        sealed_key_map?: { [userId: string]: string };
        _gcmKey?: Uint8Array | any; // pre-unsealed AES key bytes from decryptMessages
    };
};

const RATE_STEPS = [1.0, 1.5, 2.0] as const;
const BAR_COUNT = 30;

function formatMillis(ms: number): string {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function generateWaveform(seed: string): number[] {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
        hash = (hash * 31 + seed.charCodeAt(i)) | 0;
    }
    return Array.from({ length: BAR_COUNT }, (_, i) => {
        const n = Math.sin(hash + i * 2.5) * 0.5 + Math.sin(hash * 0.7 + i * 1.3) * 0.5;
        return 0.2 + Math.abs(n) * 0.8;
    });
}

export default function VoiceNoteBubble({ audioUri, messageId, isMe, mediaPayload }: Props) {
    const soundRef = useRef<Audio.Sound | null>(null);
    const isMountedRef = useRef(true);
    // Prevent re-running loadSound after a failed attempt (avoids AVPlayer spam).
    const loadAttemptedRef = useRef(false);

    const [sound, setSound] = useState<Audio.Sound | null>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [position, setPosition] = useState(0);
    const [duration, setDuration] = useState(0);
    const [playbackRate, setPlaybackRate] = useState(1.0);
    const [isLoading, setIsLoading] = useState(true);
    const [hasError, setHasError] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const waveform = useMemo(() => generateWaveform(messageId || 'default'), [messageId]);

    const playableUri = useMemo(() => {
        const safeMessageId = messageId || 'unknown';
        return `${FileSystem.documentDirectory}decrypted_${safeMessageId}.m4a`;
    }, [messageId]);

    const total = duration > 0 ? duration : 1;
    const progress = Math.min(position / total, 1);

    const onPlaybackStatusUpdate = useCallback((status: AVPlaybackStatus) => {
        if (!status.isLoaded || !isMountedRef.current) return;
        setIsPlaying(status.isPlaying ?? false);
        setPosition(status.positionMillis ?? 0);
        setDuration(status.durationMillis ?? 0);
    }, []);

    // Stable key for detecting when we need to (re-)load.
    // Include _gcmKey presence so the effect re-runs when decryptMessages finishes
    // unsealing the AES key asynchronously (first render has no key yet).
    const hasGcmKey = !!mediaPayload?._gcmKey;
    const loadKey = `${messageId}:${mediaPayload?.url ?? audioUri}:${hasGcmKey}`;

    useEffect(() => {
        isMountedRef.current = true;
        loadAttemptedRef.current = false;

        return () => {
            isMountedRef.current = false;
            const cleanupSound = soundRef.current;
            soundRef.current = null;
            setSound(null);
            void cleanupSound?.unloadAsync();
        };
    }, [loadKey]);

    useEffect(() => {
        if (loadAttemptedRef.current) return;

        const loadSound = async () => {
            loadAttemptedRef.current = true;
            setIsLoading(true);
            setHasError(false);
            setErrorMessage(null);

            try {
                await Audio.setAudioModeAsync({
                    playsInSilentModeIOS: true,
                    allowsRecordingIOS: false,
                    staysActiveInBackground: false,
                });

                let uriToPlay: string | null = null;

                // ── 1. Already decrypted and cached locally ──────────────────
                const fileInfo = await FileSystem.getInfoAsync(playableUri);
                if (fileInfo.exists) {
                    uriToPlay = playableUri;

                // ── 2. Local file (just-recorded or optimistic send URI) ──────
                // MUST come before the _gcmKey path: local files are raw audio,
                // NOT encrypted ciphertext. Running AES decrypt on them always fails.
                } else if (audioUri.startsWith('file://')) {
                    const recordingInfo = await FileSystem.getInfoAsync(audioUri);
                    if (recordingInfo.exists) {
                        uriToPlay = audioUri;
                    } else {
                        throw new Error('__UNAVAILABLE__');
                    }

                // ── 3. New E2EE path — AES key pre-unsealed as _gcmKey ───────
                } else if (mediaPayload?._gcmKey && mediaPayload?.iv && mediaPayload?.url) {
                    console.log(`[AUDIO] Decrypting E2EE voice message ${messageId} with pre-unsealed key`);
                    const response = await fetch(mediaPayload.url);
                    if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
                    const ciphertext = await response.text();
                    if (!ciphertext?.trim()) throw new Error('Empty response from storage');

                    const key = CryptoJS.lib.WordArray.create(mediaPayload._gcmKey as any);
                    const ivWA = CryptoJS.enc.Base64.parse(mediaPayload.iv);
                    const decrypted = CryptoJS.AES.decrypt(ciphertext, key, {
                        iv: ivWA,
                        mode: CryptoJS.mode.CBC,
                        padding: CryptoJS.pad.Pkcs7,
                    });
                    const decryptedBase64 = decrypted.toString(CryptoJS.enc.Utf8);
                    if (!decryptedBase64) throw new Error('Decryption produced empty output — key or IV mismatch.');

                    await FileSystem.writeAsStringAsync(playableUri, decryptedBase64, { encoding: 'base64' });
                    uriToPlay = playableUri;

                // ── 4. Legacy CBC path — plaintext aes_key in payload ────────
                } else if (mediaPayload?.aes_key && mediaPayload?.iv && mediaPayload?.url) {
                    console.log(`[AUDIO] Decrypting legacy CBC voice message ${messageId}`);
                    const response = await fetch(mediaPayload.url);
                    if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
                    const ciphertext = await response.text();
                    if (!ciphertext?.trim()) throw new Error('Empty response from storage');

                    const key = CryptoJS.enc.Base64.parse(mediaPayload.aes_key);
                    const iv = CryptoJS.enc.Base64.parse(mediaPayload.iv);
                    const decrypted = CryptoJS.AES.decrypt(ciphertext, key, {
                        iv,
                        mode: CryptoJS.mode.CBC,
                        padding: CryptoJS.pad.Pkcs7,
                    });
                    const decryptedBase64 = decrypted.toString(CryptoJS.enc.Utf8);
                    if (!decryptedBase64) throw new Error('Decryption produced empty output — keys or IV mismatch.');

                    await FileSystem.writeAsStringAsync(playableUri, decryptedBase64, { encoding: 'base64' });
                    uriToPlay = playableUri;

                // ── 5. No usable key or local file — media unavailable ────────
                } else {
                    throw new Error('__UNAVAILABLE__');
                }

                if (!uriToPlay) throw new Error('Missing audio URI');

                const { sound: createdSound, status } = await Audio.Sound.createAsync(
                    { uri: uriToPlay },
                    { shouldPlay: false, progressUpdateIntervalMillis: 100 },
                    onPlaybackStatusUpdate
                );

                if (!isMountedRef.current) {
                    await createdSound.unloadAsync();
                    return;
                }

                soundRef.current = createdSound;
                setSound(createdSound);

                if (status.isLoaded) {
                    setDuration(status.durationMillis ?? 0);
                    setPosition(status.positionMillis ?? 0);
                }
            } catch (error) {
                if (!isMountedRef.current) return;
                const msg = error instanceof Error ? error.message : 'Unknown audio error';
                // Only log unexpected errors — __UNAVAILABLE__ is a known state.
                if (msg !== '__UNAVAILABLE__') {
                    console.error(`[AUDIO ERROR] Failed to load message ${messageId}:`, error);
                }
                setHasError(true);
                setErrorMessage(msg);
            } finally {
                if (isMountedRef.current) setIsLoading(false);
            }
        };

        void loadSound();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loadKey]);

    const handlePlayPause = useCallback(async () => {
        if (!sound) return;
        const status = await sound.getStatusAsync();
        if (!status.isLoaded) return;
        if (status.isPlaying) {
            await sound.pauseAsync();
        } else {
            if (status.positionMillis >= (status.durationMillis ?? 0) - 100) {
                await sound.setPositionAsync(0);
            }
            await sound.playAsync();
        }
    }, [sound]);

    const handleToggleRate = useCallback(async () => {
        if (!sound) return;
        const status = await sound.getStatusAsync();
        if (!status.isLoaded) return;
        const index = RATE_STEPS.findIndex((r) => r === playbackRate);
        const nextRate = RATE_STEPS[(index + 1) % RATE_STEPS.length];
        setPlaybackRate(nextRate);
        await sound.setRateAsync(nextRate, true);
    }, [playbackRate, sound]);

    const handleSlidingComplete = useCallback(
        async (value: number) => {
            if (!sound) return;
            await sound.setPositionAsync(value);
            setPosition(value);
        },
        [sound]
    );

    const timeLabel = useMemo(
        () => (duration > 0 ? formatMillis(isPlaying || position > 0 ? position : duration) : '0:00'),
        [position, duration, isPlaying]
    );

    if (hasError && errorMessage === '__UNAVAILABLE__') {
        return (
            <View style={[styles.container, isMe ? styles.containerMe : styles.containerThem, styles.unavailableContainer]}>
                <View style={styles.row}>
                    <View style={styles.iconButton}>
                        <Ionicons name="mic-off-outline" size={18} color="rgba(255,255,255,0.4)" />
                    </View>
                    <Text style={styles.unavailableText}>Recording no longer available</Text>
                </View>
            </View>
        );
    }

    const accentColor = isMe ? '#a855f7' : '#8B2CFF';
    const trackColor = isMe ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.12)';

    return (
        <View style={[styles.container, isMe ? styles.containerMe : styles.containerThem]}>
            <View style={styles.row}>
                {/* Play/Pause button */}
                <TouchableOpacity
                    style={styles.playButton}
                    onPress={handlePlayPause}
                    disabled={!sound || isLoading}
                    activeOpacity={0.75}
                >
                    {isLoading ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                    ) : hasError ? (
                        <Ionicons name="alert-circle-outline" size={20} color="#ffffff" />
                    ) : (
                        <Ionicons name={isPlaying ? 'pause' : 'play'} size={20} color="#ffffff" />
                    )}
                </TouchableOpacity>

                {/* Waveform + Slider overlay */}
                <View style={styles.waveformContainer}>
                    {/* Waveform bars */}
                    <View style={styles.waveformBars} pointerEvents="none">
                        {waveform.map((amplitude, i) => {
                            const barProgress = i / (BAR_COUNT - 1);
                            const filled = barProgress <= progress;
                            return (
                                <View
                                    key={i}
                                    style={[
                                        styles.bar,
                                        {
                                            height: `${Math.round(amplitude * 100)}%` as any,
                                            backgroundColor: filled ? accentColor : trackColor,
                                        },
                                    ]}
                                />
                            );
                        })}
                    </View>

                    {/* Transparent slider on top for seeking */}
                    <Slider
                        style={styles.slider}
                        minimumValue={0}
                        maximumValue={total}
                        value={Math.min(position, total)}
                        minimumTrackTintColor="transparent"
                        maximumTrackTintColor="transparent"
                        thumbTintColor="transparent"
                        thumbImage={{ uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' }}
                        onSlidingComplete={handleSlidingComplete}
                        disabled={!sound || isLoading || hasError}
                    />
                </View>

                {/* Speed badge + time stacked */}
                <View style={styles.metaCol}>
                    <TouchableOpacity
                        style={styles.rateButton}
                        onPress={handleToggleRate}
                        disabled={!sound || isLoading || hasError}
                        activeOpacity={0.75}
                    >
                        <Text style={styles.rateText}>{playbackRate}×</Text>
                    </TouchableOpacity>
                    <Text style={styles.timeText}>{timeLabel}</Text>
                </View>
            </View>

            {hasError && errorMessage && errorMessage !== '__UNAVAILABLE__' ? (
                <Text style={styles.errorText}>{errorMessage}</Text>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        borderRadius: 16,
        paddingHorizontal: 10,
        paddingVertical: 10,
        minWidth: 220,
        maxWidth: 280,
    },
    containerMe: {
        backgroundColor: 'rgba(0,0,0,0.22)',
    },
    containerThem: {
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    unavailableContainer: {
        opacity: 0.55,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    iconButton: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(139,44,255,0.2)',
    },
    playButton: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(139,44,255,0.6)',
    },
    waveformContainer: {
        flex: 1,
        height: 36,
        position: 'relative',
        justifyContent: 'center',
    },
    waveformBars: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
    },
    bar: {
        flex: 1,
        borderRadius: 2,
        minHeight: 3,
    },
    slider: {
        position: 'absolute',
        left: -8,
        right: -8,
        top: 0,
        bottom: 0,
    },
    metaCol: {
        alignItems: 'center',
        gap: 2,
    },
    rateButton: {
        minWidth: 38,
        height: 22,
        borderRadius: 6,
        backgroundColor: 'rgba(139,44,255,0.35)',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 5,
    },
    rateText: {
        color: '#fff',
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.3,
    },
    timeText: {
        color: '#d1d5db',
        fontSize: 10,
        fontWeight: '500',
    },
    unavailableText: {
        color: '#9ca3af',
        fontSize: 12,
        fontStyle: 'italic',
        flex: 1,
    },
    errorText: {
        color: '#fca5a5',
        fontSize: 10,
        marginTop: 4,
    },
});
