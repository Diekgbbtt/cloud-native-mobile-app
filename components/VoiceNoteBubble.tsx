import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { Audio, AVPlaybackStatus } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import { Ionicons } from '@expo/vector-icons';

type Props = {
    audioUri: string;
    messageId: string;
    isMe: boolean;
};

const RATE_STEPS = [1.0, 1.5, 2.0] as const;

function formatMillis(ms: number): string {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export default function VoiceNoteBubble({ audioUri, messageId, isMe }: Props) {
    const soundRef = useRef<Audio.Sound | null>(null);
    const isMountedRef = useRef(true);

    const [sound, setSound] = useState<Audio.Sound | null>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [position, setPosition] = useState(0);
    const [duration, setDuration] = useState(0);
    const [playbackRate, setPlaybackRate] = useState(1.0);
    const [isLoading, setIsLoading] = useState(true);
    const [hasError, setHasError] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const localUri = useMemo(() => {
        const safeMessageId = messageId || 'unknown';
        return `${FileSystem.documentDirectory ?? ''}voice_${safeMessageId}.m4a`;
    }, [messageId]);

    const total = duration > 0 ? duration : 1;

    const onPlaybackStatusUpdate = useCallback((status: AVPlaybackStatus) => {
        if (!status.isLoaded || !isMountedRef.current) {
            return;
        }

        setIsPlaying(status.isPlaying ?? false);
        setPosition(status.positionMillis ?? 0);
        setDuration(status.durationMillis ?? 0);
    }, []);

    useEffect(() => {
        isMountedRef.current = true;

        const loadSound = async () => {
            setIsLoading(true);
            setHasError(false);
            setErrorMessage(null);

            try {
                console.log(`[AUDIO] Preparing voice note ${messageId}`);
                await Audio.setAudioModeAsync({
                    playsInSilentModeIOS: true,
                    allowsRecordingIOS: false,
                    staysActiveInBackground: false,
                });

                let uriToPlay = localUri;
                const fileInfo = await FileSystem.getInfoAsync(localUri);

                if (fileInfo.exists) {
                    console.log(`[AUDIO] Using cached file for ${messageId}: ${localUri}`);
                } else if (audioUri.startsWith('file://')) {
                    console.log(`[AUDIO] Using local recording for ${messageId}: ${audioUri}`);
                    uriToPlay = audioUri;
                } else if (fileInfo.exists) {
                    uriToPlay = localUri;
                } else if (audioUri) {
                    console.log(`[AUDIO] Downloading from S3 for ${messageId}: ${audioUri}`);
                    const downloadResult = await FileSystem.downloadAsync(audioUri, localUri);
                    uriToPlay = downloadResult.uri;
                    console.log(`[AUDIO] Download complete for ${messageId}: ${uriToPlay}`);
                }

                if (!uriToPlay) {
                    throw new Error('Missing audio URI');
                }

                console.log(`[AUDIO] Loading sound for ${messageId} from: ${uriToPlay}`);
                const { sound: createdSound, status } = await Audio.Sound.createAsync(
                    { uri: uriToPlay },
                    { shouldPlay: false, progressUpdateIntervalMillis: 250 },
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
                console.error(`[AUDIO ERROR] Failed to load message ${messageId}:`, error);
                setHasError(true);
                setErrorMessage(error instanceof Error ? error.message : 'Unknown audio error');
                setDuration(0);
                setPosition(0);
            } finally {
                if (isMountedRef.current) {
                    setIsLoading(false);
                }
            }
        };

        void loadSound();

        return () => {
            isMountedRef.current = false;
            const cleanupSound = soundRef.current;
            soundRef.current = null;
            setSound(null);
            void cleanupSound?.unloadAsync();
        };
    }, [audioUri, localUri, messageId, onPlaybackStatusUpdate]);

    const handlePlayPause = useCallback(async () => {
        if (!sound) return;

        const status = await sound.getStatusAsync();
        if (!status.isLoaded) return;

        if (status.isPlaying) {
            await sound.pauseAsync();
        } else {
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

    const timeLabel = useMemo(() => `${formatMillis(position)} / ${formatMillis(duration)}`, [position, duration]);

    return (
        <View style={[styles.container, isMe ? styles.containerMe : styles.containerThem]}>
            <View style={styles.row}>
                <TouchableOpacity style={styles.iconButton} onPress={handlePlayPause} disabled={!sound || isLoading}>
                    {isLoading ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                    ) : hasError ? (
                        <Ionicons name="alert-circle-outline" size={18} color="#ffffff" />
                    ) : (
                        <Ionicons name={isPlaying ? 'pause' : 'play'} size={18} color="#ffffff" />
                    )}
                </TouchableOpacity>

                <Slider
                    style={styles.slider}
                    minimumValue={0}
                    maximumValue={total}
                    value={Math.min(position, total)}
                    minimumTrackTintColor="#8B2CFF"
                    maximumTrackTintColor="#555"
                    thumbTintColor="#ffffff"
                    onSlidingComplete={handleSlidingComplete}
                    disabled={!sound || isLoading || hasError}
                />

                <TouchableOpacity style={styles.rateButton} onPress={handleToggleRate} disabled={!sound || isLoading || hasError}>
                    <Text style={styles.rateText}>{playbackRate}x</Text>
                </TouchableOpacity>
            </View>

            <Text style={styles.timeText}>{timeLabel}</Text>
            {hasError && errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        borderRadius: 12,
        paddingHorizontal: 10,
        paddingVertical: 8,
        minWidth: 220,
    },
    containerMe: {
        backgroundColor: 'rgba(0,0,0,0.2)',
    },
    containerThem: {
        backgroundColor: 'rgba(255,255,255,0.07)',
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    iconButton: {
        width: 30,
        height: 30,
        borderRadius: 15,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.3)',
    },
    slider: {
        flex: 1,
        height: 30,
    },
    rateButton: {
        minWidth: 42,
        height: 28,
        borderRadius: 8,
        backgroundColor: 'rgba(0,0,0,0.3)',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 6,
    },
    rateText: {
        color: '#fff',
        fontSize: 12,
        fontWeight: '700',
    },
    timeText: {
        color: '#d1d5db',
        fontSize: 11,
        marginTop: 4,
        alignSelf: 'flex-end',
    },
    errorText: {
        color: '#fca5a5',
        fontSize: 10,
        marginTop: 4,
    },
});
