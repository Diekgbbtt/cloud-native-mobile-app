import { useState, useEffect } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator, Alert, Image, Modal,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '@/app/context/AuthContext';
import { getApiBaseUrl } from '@/constants/apiUrl';
import LocationGate from '@/components/LocationGate';
import { PlaceAutocomplete } from '@/app/components/PlaceAutocomplete';


const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    purpleDim: '#2A1045',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    danger: '#E53935',
    green: '#22C55E',
};

const API_BASE_URL = getApiBaseUrl();
const DEFAULT_MAX_EVENTS = 5;
const MAX_TITLE_CHARS = 50;
const MAX_DESC_WORDS = 50;
const MIN_PARTICIPANT_LIMIT = 1;
const MAX_PARTICIPANT_LIMIT = 999;
const DEFAULT_PARTICIPANT_LIMIT = 5;

type EventType = 'SPONTANEOUS' | 'LONG_PLAN';

function wordCount(text: string): number {
    return text.trim() ? text.trim().split(/\s+/).length : 0;
}

/**
 * For SPONTANEOUS events: if the chosen UTC time has already passed today,
 * schedule for tomorrow. Returns the resolved YYYY-MM-DD string.
 */
function resolveSpotaneousDate(timeStr: string): string {
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const candidate = new Date(`${todayStr}T${timeStr}:00Z`);
    if (candidate.getTime() <= now.getTime()) {
        const tomorrow = new Date(now);
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
        return tomorrow.toISOString().slice(0, 10);
    }
    return todayStr;
}

export default function CreateEventScreen() {
    const router = useRouter();
    const { user } = useAuth();

    const [eventType, setEventType] = useState<EventType | null>(null);
    const [eventVisibility, setEventVisibility] = useState<'FRIEND_CIRCLE' | 'CLOSE_CIRCLE' | 'GLOBAL_BUBBLE' | null>(null);
    const [globalTapped, setGlobalTapped] = useState(false);
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [selectedPlace, setSelectedPlace] = useState<import('./components/PlaceAutocomplete').SelectedPlace | null>(null);
    const [date, setDate] = useState('');
    const [time, setTime] = useState('');
    const [showTimePicker, setShowTimePicker] = useState(false);
    const [pickerHour, setPickerHour] = useState<number | null>(null);
    const [pickerMinute, setPickerMinute] = useState<number | null>(null);
    const [pickerStep, setPickerStep] = useState<'hour' | 'minute'>('hour');
    const [participantLimit, setParticipantLimit] = useState(DEFAULT_PARTICIPANT_LIMIT);
    const [coverImageUri, setCoverImageUri] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const [dailyUsed, setDailyUsed] = useState<number | null>(null);
    const [dailyLoading, setDailyLoading] = useState(true);

    const [accountType, setAccountType] = useState<string | null>(null);
    const [accountTypeLoading, setAccountTypeLoading] = useState(true);

    const maxEvents = accountType === 'BUSINESS' || accountType === 'INFLUENCER' ? 10 : DEFAULT_MAX_EVENTS;
    const pingRemaining = dailyUsed === null ? null : Math.max(0, maxEvents - dailyUsed);
    const isLocked = pingRemaining === 0;
    
    // Check if user can post to Global Bubble
    const canPostGlobal = accountType === 'BUSINESS' || accountType === 'INFLUENCER';

    useEffect(() => {
        async function fetchCount() {
            if (!user?.user_id || !user?.token) {
                setDailyLoading(false);
                return;
            }
            try {
                const res = await fetch(`${API_BASE_URL}/event/daily-count?user_id=${user.user_id}`, {
                    headers: { Authorization: `Bearer ${user.token}` },
                });
                if (res.ok) {
                    const data = await res.json();
                    setDailyUsed(data.used ?? 0);
                }
            } catch {}
            finally {
                setDailyLoading(false);
            }
        }
        fetchCount();
    }, [user?.user_id]);

    // Fetch user's account type for Global Bubble eligibility
    useEffect(() => {
        async function fetchAccountType() {
            if (!user?.user_id || !user?.token) {
                setAccountTypeLoading(false);
                return;
            }
            try {
                const res = await fetch(`${API_BASE_URL}/user/profile?user_id=${user.user_id}`, {
                    headers: { Authorization: `Bearer ${user.token}` },
                });
                if (res.ok) {
                    const data = await res.json();
                    setAccountType(data.account_type ?? 'NORMAL');
                }
            } catch (err) {
                console.log('[CREATE_EVENT] Failed to fetch account type:', err);
            }
            finally {
                setAccountTypeLoading(false);
            }
        }
        fetchAccountType();
    }, [user?.user_id]);

    // Clear cover image when switching away from Global Bubble
    useEffect(() => {
        if (eventVisibility !== 'GLOBAL_BUBBLE') setCoverImageUri(null);
    }, [eventVisibility]);

    async function pickImage() {
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.85,
            allowsEditing: true,
            aspect: [16, 9],
        });
        if (!result.canceled && result.assets[0]) {
            setCoverImageUri(result.assets[0].uri);
        }
    }

    async function uploadCoverImage(eventId: string): Promise<void> {
        if (!coverImageUri || !user?.token) return;
        const ext = coverImageUri.split('.').pop()?.split('?')[0]?.toLowerCase() ?? 'jpg';
        const contentType = `image/${ext === 'jpg' ? 'jpeg' : ext}`;
        const fileName = `cover_${Date.now()}.${ext}`;
        const urlRes = await fetch(`${API_BASE_URL}/event/media/upload-url`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
            body: JSON.stringify({ event_id: eventId, file_name: fileName, content_type: contentType }),
        });
        if (!urlRes.ok) throw new Error('Failed to get upload URL');
        const { upload_url } = await urlRes.json();
        const blob = await fetch(coverImageUri).then(r => r.blob());
        await fetch(upload_url, { method: 'PUT', body: blob, headers: { 'Content-Type': contentType } });
    }

    const descWords = wordCount(description);
    const titleOk = title.trim().length > 0 && title.length <= MAX_TITLE_CHARS;
    const descOk = descWords <= MAX_DESC_WORDS;
    const dateOk = eventType === 'SPONTANEOUS' || (date.trim().length === 10);
    const timeOk = /^\d{2}:\d{2}$/.test(time.trim());

    // For LONG_PLAN: reject if the date+time combo is in the past or is today with an already-passed time
    const longPlanFutureOk = (() => {
        if (eventType !== 'LONG_PLAN') return true;
        if (date.trim().length !== 10 || !/^\d{2}:\d{2}$/.test(time.trim())) return true; // other validators cover this
        return new Date(`${date.trim()}T${time.trim()}:00Z`).getTime() > Date.now();
    })();

    const displayPingRemaining = pingRemaining ?? 0;

    const isReady = !isLocked && !!eventType && !!eventVisibility && titleOk && descOk && !!selectedPlace && dateOk && timeOk && longPlanFutureOk;

    async function createEvent() {
        if (!isReady || !user?.user_id || !user?.token) return;
        try {
            const dateStr = eventType === 'SPONTANEOUS' ? resolveSpotaneousDate(time.trim()) : date.trim();
            const startTime = new Date(`${dateStr}T${time.trim()}:00Z`).toISOString();

            const endpoint = eventVisibility === 'GLOBAL_BUBBLE' ? '/event/global' : '/event/ping';
            if (!selectedPlace) return;
            const payload = {
                user_id: user.user_id,
                title: title.trim(),
                description: description.trim() || null,
                place: {
                    name: selectedPlace.name,
                    formatted_address: selectedPlace.formatted_address,
                    city: selectedPlace.city,
                    country: selectedPlace.country,
                    source: selectedPlace.source,
                },
                location_lat: selectedPlace.lat,
                location_lon: selectedPlace.lon,
                start_time: startTime,
                event_type: eventType,
                participant_limit: participantLimit,
                visibility: eventVisibility,
            };

            const res = await fetch(`${API_BASE_URL}${endpoint}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${user.token}`,
                },
                body: JSON.stringify(payload),
            });

            if (!res.ok) {
                if (res.status === 403) {
                    Alert.alert(
                        'Access Restricted',
                        'Global Bubble events are only available for Business and Influencer accounts.',
                    );
                    return;
                }
                let detail = `HTTP ${res.status}`;
                try {
                    const raw = await res.text();
                    if (raw) {
                        try {
                            const parsed = JSON.parse(raw);
                            if (typeof parsed?.detail === 'string') detail = parsed.detail;
                            else detail = JSON.stringify(parsed);
                        } catch {
                            detail = raw;
                        }
                    }
                } catch {}
                throw new Error(`Create event failed (${endpoint}): ${detail}`);
            }

            // Upload cover image for Global Bubble events (non-fatal if it fails)
            if (eventVisibility === 'GLOBAL_BUBBLE' && coverImageUri) {
                try {
                    const created = await res.json();
                    await uploadCoverImage(created.event_id);
                } catch {
                    // Event created successfully; image upload failure is silent
                }
            }

            router.back();
        } catch (err: any) {
            Alert.alert('Error', err.message ?? 'Could not create event.');
        }
    }

    async function handleSubmit() {
        if (!isReady || !user?.user_id || !user?.token) return;
        setSubmitting(true);
        try {
            await createEvent();
        } finally {
            setSubmitting(false);
        }
    }

    const dotColor = (remaining: number | null) => {
        if (remaining === null) return COLORS.lightText;
        if (remaining === 0) return COLORS.danger;
        if (remaining <= 2) return '#F59E0B';
        return COLORS.green;
    };

    return (
        <LocationGate>
            <View style={styles.container}>
                <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>

                    {/* Header */}
                    <View style={styles.header}>
                        <TouchableOpacity onPress={() => router.back()} style={styles.closeButton}>
                            <Ionicons name="close" size={32} color={COLORS.white} />
                        </TouchableOpacity>
                    </View>

                    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

                        {/* Title */}
                        <View style={styles.titleSection}>
                            <Text style={styles.title}>CREATE</Text>
                            <Text style={styles.titleHighlight}>EVENT</Text>
                            <Text style={styles.subtitle}>SET THE DETAILS FOR YOUR GATHERING.</Text>
                        </View>

                        {/* Daily quota bar */}
                        {dailyLoading ? (
                            <ActivityIndicator color={COLORS.purple} style={{ marginBottom: 24 }} />
                        ) : (
                            <View style={[styles.quotaBar, isLocked && styles.quotaBarLocked]}>
                                <View style={[styles.quotaDot, { backgroundColor: dotColor(pingRemaining) }]} />
                                <Text style={[styles.quotaText, isLocked && { color: COLORS.danger }]}>
                                    {isLocked
                                        ? `DAILY LIMIT REACHED — ${maxEvents}/${maxEvents} EVENTS USED`
                                        : `${displayPingRemaining} / ${maxEvents} EVENTS REMAINING TODAY`}
                                </Text>
                            </View>
                        )}

                        {/* Locked state */}
                        {isLocked && (
                            <View style={styles.lockedBox}>
                                <Ionicons name="lock-closed" size={36} color={COLORS.danger} style={{ marginBottom: 12 }} />
                                <Text style={styles.lockedTitle}>LIMIT REACHED</Text>
                                <Text style={styles.lockedSubtitle}>
                                    {"YOU'VE USED ALL "}{maxEvents}{" EVENT SLOTS FOR TODAY.\nRESETS AT 8:30 AM UTC."}

                                </Text>
                            </View>
                        )}

                        {/* Type selector — hidden when locked */}
                        {!isLocked && (
                            <>
                                <Text style={styles.label}>TYPE</Text>
                                <View style={styles.typeRow}>
                                    <TouchableOpacity
                                        style={[styles.typeBubble, eventType === 'SPONTANEOUS' && styles.typeBubbleActive]}
                                        onPress={() => setEventType('SPONTANEOUS')}
                                        activeOpacity={0.7}
                                    >
                                        <Ionicons
                                            name="flash"
                                            size={16}
                                            color={eventType === 'SPONTANEOUS' ? COLORS.white : COLORS.lightText}
                                            style={{ marginRight: 6 }}
                                        />
                                        <Text style={[styles.typeBubbleText, eventType === 'SPONTANEOUS' && styles.typeBubbleTextActive]}>
                                            SPONTANEOUS
                                        </Text>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={[styles.typeBubble, eventType === 'LONG_PLAN' && styles.typeBubbleActive]}
                                        onPress={() => setEventType('LONG_PLAN')}
                                        activeOpacity={0.7}
                                    >
                                        <Ionicons
                                            name="calendar"
                                            size={16}
                                            color={eventType === 'LONG_PLAN' ? COLORS.white : COLORS.lightText}
                                            style={{ marginRight: 6 }}
                                        />
                                        <Text style={[styles.typeBubbleText, eventType === 'LONG_PLAN' && styles.typeBubbleTextActive]}>
                                            LONG PLAN
                                        </Text>
                                    </TouchableOpacity>
                                </View>

                                {eventType === 'SPONTANEOUS' && (
                                    <View style={styles.infoBox}>
                                        <Ionicons name="flash" size={14} color={COLORS.purple} />
                                        <Text style={styles.infoText}>
                                            Spontaneous pings notify your circle immediately and are for today only.
                                        </Text>
                                    </View>
                                )}
                                {eventType === 'LONG_PLAN' && (
                                    <View style={styles.infoBox}>
                                        <Ionicons name="calendar-outline" size={14} color={COLORS.purple} />
                                        <Text style={styles.infoText}>
                                            Long plans are sent out to your circle immediately without push notifications.
                                        </Text>
                                    </View>
                                )}

                                {/* VISIBILITY SELECTOR */}
                                {eventType && (
                                    <>
                                        <Text style={styles.label}>VISIBILITY</Text>

                                        {/* Row 1: CLOSE CIRCLE + FRIEND CIRCLE */}
                                        <View style={styles.typeRow}>
                                            <TouchableOpacity
                                                style={[styles.typeBubble, eventVisibility === 'CLOSE_CIRCLE' && styles.typeBubbleActive]}
                                                onPress={() => { setEventVisibility('CLOSE_CIRCLE'); setGlobalTapped(false); }}
                                                activeOpacity={0.7}
                                            >
                                                <Ionicons
                                                    name="heart"
                                                    size={15}
                                                    color={eventVisibility === 'CLOSE_CIRCLE' ? COLORS.white : COLORS.lightText}
                                                    style={{ marginRight: 6 }}
                                                />
                                                <Text style={[styles.typeBubbleText, eventVisibility === 'CLOSE_CIRCLE' && styles.typeBubbleTextActive]}>
                                                    CLOSE CIRCLE
                                                </Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                style={[styles.typeBubble, eventVisibility === 'FRIEND_CIRCLE' && styles.typeBubbleActive]}
                                                onPress={() => { setEventVisibility('FRIEND_CIRCLE'); setGlobalTapped(false); }}
                                                activeOpacity={0.7}
                                            >
                                                <Ionicons
                                                    name="people"
                                                    size={15}
                                                    color={eventVisibility === 'FRIEND_CIRCLE' ? COLORS.white : COLORS.lightText}
                                                    style={{ marginRight: 6 }}
                                                />
                                                <Text style={[styles.typeBubbleText, eventVisibility === 'FRIEND_CIRCLE' && styles.typeBubbleTextActive]}>
                                                    FRIEND CIRCLE
                                                </Text>
                                            </TouchableOpacity>
                                        </View>

                                        {/* Row 2: GLOBAL BUBBLE — full width, always tappable */}
                                        <TouchableOpacity
                                            style={[
                                                styles.globalBubbleBtn,
                                                eventVisibility === 'GLOBAL_BUBBLE' && styles.typeBubbleActive,
                                            ]}
                                            onPress={() => {
                                                if (accountTypeLoading) return;
                                                if (canPostGlobal) {
                                                    setEventVisibility('GLOBAL_BUBBLE');
                                                    setGlobalTapped(false);
                                                } else {
                                                    setGlobalTapped(true);
                                                    setEventVisibility(null);
                                                }
                                            }}
                                            activeOpacity={0.7}
                                        >
                                            <Ionicons
                                                name={canPostGlobal ? 'globe' : 'lock-closed'}
                                                size={15}
                                                color={eventVisibility === 'GLOBAL_BUBBLE' ? COLORS.white : COLORS.lightText}
                                                style={{ marginRight: 8 }}
                                            />
                                            <Text style={[styles.typeBubbleText, eventVisibility === 'GLOBAL_BUBBLE' && styles.typeBubbleTextActive]}>
                                                GLOBAL BUBBLE
                                            </Text>
                                        </TouchableOpacity>

                                        {/* Description — shown after selecting a circle option */}
                                        {(eventVisibility === 'CLOSE_CIRCLE' || eventVisibility === 'FRIEND_CIRCLE' || eventVisibility === 'GLOBAL_BUBBLE') && (
                                            <View style={styles.infoBox}>
                                                <Ionicons
                                                    name={
                                                        eventVisibility === 'CLOSE_CIRCLE' ? 'heart' :
                                                        eventVisibility === 'FRIEND_CIRCLE' ? 'people' : 'globe'
                                                    }
                                                    size={14}
                                                    color={COLORS.purple}
                                                />
                                                <Text style={styles.infoText}>
                                                    {eventVisibility === 'CLOSE_CIRCLE'
                                                        ? "Sent only to friends you've personally marked as close friends."
                                                        : eventVisibility === 'FRIEND_CIRCLE'
                                                        ? 'Sent to all of your friends.'
                                                        : 'Sent to all your friends and featured on the Discovery tab for nearby users.'}
                                                </Text>
                                            </View>
                                        )}

                                        {/* Locked card — shown when non-eligible user taps Global Bubble */}
                                        {globalTapped && !canPostGlobal && (
                                            <View style={styles.globalLockedBox}>
                                                <Ionicons name="lock-closed" size={24} color={COLORS.lightText} style={{ marginBottom: 10 }} />
                                                <Text style={styles.globalLockedTitle}>GLOBAL BUBBLE LOCKED</Text>
                                                <Text style={styles.globalLockedSubtitle}>
                                                    This feature is only available for Business and Influencer accounts.
                                                </Text>
                                                <TouchableOpacity
                                                    style={styles.upgradeButton}
                                                    onPress={() => Alert.alert('Upgrade Required', 'Upgrade to a Business or Influencer account to unlock Global Bubble.')}
                                                >
                                                    <Text style={styles.upgradeButtonText}>UPGRADE ACCOUNT</Text>
                                                </TouchableOpacity>
                                            </View>
                                        )}
                                    </>
                                )}

                                {/* Fields — only shown after a valid visibility is chosen */}
                                {eventType && eventVisibility && (
                                    <View style={styles.formSection}>

                                        {/* Title */}
                                        <View style={styles.fieldGroup}>
                                            <View style={styles.labelRow}>
                                                <Text style={styles.label}>Event Name</Text>
                                                <Text style={[
                                                    styles.charCount,
                                                    title.length > MAX_TITLE_CHARS && styles.charCountOver,
                                                ]}>
                                                    {title.length}/{MAX_TITLE_CHARS} words
                                                </Text>
                                            </View>
                                            <TextInput
                                                style={[styles.input, title.length > MAX_TITLE_CHARS && styles.inputError]}
                                                placeholder="e.g. Coffee, Drinks, Run"
                                                placeholderTextColor={COLORS.greyText}
                                                value={title}
                                                onChangeText={setTitle}
                                                maxLength={MAX_TITLE_CHARS + 5}
                                                autoCapitalize="words"
                                            />
                                        </View>

                                        {/* Description */}
                                        <View style={styles.fieldGroup}>
                                            <View style={styles.labelRow}>
                                                <Text style={styles.label}>Event Description</Text>
                                                <Text style={[
                                                    styles.charCount,
                                                    descWords > MAX_DESC_WORDS && styles.charCountOver,
                                                ]}>
                                                    {descWords}/{MAX_DESC_WORDS} words
                                                </Text>
                                            </View>
                                            <TextInput
                                                style={[styles.textArea, !descOk && styles.inputError]}
                                                placeholder="DESCRIBE WHAT'S HAPPENING..."
                                                placeholderTextColor={COLORS.greyText}
                                                value={description}
                                                onChangeText={setDescription}
                                                multiline
                                                numberOfLines={3}
                                                textAlignVertical="top"
                                            />
                                        </View>

                                        {/* Cover Image — Global Bubble only */}
                                        {eventVisibility === 'GLOBAL_BUBBLE' && (
                                            <View style={styles.fieldGroup}>
                                                <Text style={styles.label}>EVENT COVER IMAGE</Text>
                                                {coverImageUri ? (
                                                    <View style={styles.imagePreviewWrapper}>
                                                        <Image
                                                            source={{ uri: coverImageUri }}
                                                            style={styles.imagePreview}
                                                            resizeMode="cover"
                                                        />
                                                        <TouchableOpacity
                                                            style={styles.imageRemoveBtn}
                                                            onPress={() => setCoverImageUri(null)}
                                                            activeOpacity={0.8}
                                                        >
                                                            <Ionicons name="close-circle" size={28} color={COLORS.white} />
                                                        </TouchableOpacity>
                                                    </View>
                                                ) : (
                                                    <TouchableOpacity
                                                        style={styles.imagePlaceholder}
                                                        onPress={pickImage}
                                                        activeOpacity={0.7}
                                                    >
                                                        <Ionicons name="camera-outline" size={32} color={COLORS.lightText} />
                                                        <Text style={styles.imagePlaceholderText}>ADD COVER IMAGE</Text>
                                                        <Text style={styles.imagePlaceholderHint}>OPTIONAL · RECOMMENDED 16:9</Text>
                                                    </TouchableOpacity>
                                                )}
                                            </View>
                                        )}

                                        {/* Location */}
                                        <View style={styles.fieldGroup}>
                                            <Text style={styles.label}>LOCATION</Text>
                                            <PlaceAutocomplete onSelect={(p) => setSelectedPlace(p)} />
                                        </View>

                                        {/* Date — long-plan only */}
                                        {eventType === 'LONG_PLAN' && (
                                            <View style={styles.fieldGroup}>
                                                <Text style={styles.label}>DATE (YYYY-MM-DD)</Text>
                                                <TextInput
                                                    style={[styles.input, (dateOk && timeOk && !longPlanFutureOk) && styles.inputError]}
                                                    placeholder="E.G. 2026-05-20"
                                                    placeholderTextColor={COLORS.greyText}
                                                    value={date}
                                                    onChangeText={setDate}
                                                    keyboardType="numbers-and-punctuation"
                                                    maxLength={10}
                                                />
                                                {dateOk && timeOk && !longPlanFutureOk && (
                                                    <Text style={styles.fieldErrorHint}>
                                                        DATE &amp; TIME MUST BE IN THE FUTURE.
                                                    </Text>
                                                )}
                                            </View>
                                        )}

                                        {/* Time */}
                                        <View style={styles.fieldGroup}>
                                            <Text style={styles.label}>Event Time (UTC)</Text>
                                            <TouchableOpacity
                                                style={[styles.input, styles.timePickerButton]}
                                                onPress={() => {
                                                    if (time && /^\d{2}:\d{2}$/.test(time)) {
                                                        const [h, m] = time.split(':').map(Number);
                                                        setPickerHour(h);
                                                        setPickerMinute(m);
                                                    }
                                                    setPickerStep('hour');
                                                    setShowTimePicker(true);
                                                }}
                                                activeOpacity={0.7}
                                            >
                                                <Ionicons name="time-outline" size={18} color={time ? COLORS.white : COLORS.greyText} style={{ marginRight: 10 }} />
                                                <Text style={[styles.timePickerButtonText, !time && { color: COLORS.greyText }]}>
                                                    {time || 'SELECT TIME'}
                                                </Text>
                                            </TouchableOpacity>
                                            {eventType === 'SPONTANEOUS' && /^\d{2}:\d{2}$/.test(time.trim()) && (() => {
                                                const label = resolveSpotaneousDate(time.trim()) !== new Date().toISOString().slice(0, 10) ? 'TOMORROW' : 'TODAY';
                                                return (
                                                    <Text style={styles.dateLabelHint}>
                                                        BOOKED FOR: {label}
                                                    </Text>
                                                );
                                            })()}
                                        </View>

                                        {/* Participant Limit */}
                                        <View style={styles.fieldGroup}>
                                            <Text style={styles.label}>Participant Limit</Text>
                                            <View style={styles.stepperRow}>
                                                <TouchableOpacity
                                                    style={[styles.stepperButton, participantLimit <= MIN_PARTICIPANT_LIMIT && styles.stepperButtonDisabled]}
                                                    onPress={() => setParticipantLimit((current) => Math.max(MIN_PARTICIPANT_LIMIT, current - 1))}
                                                    disabled={participantLimit <= MIN_PARTICIPANT_LIMIT}
                                                >
                                                    <Ionicons name="remove" size={20} color={COLORS.white} />
                                                </TouchableOpacity>

                                                <View style={styles.stepperValueBox}>
                                                    <Text style={styles.stepperValue}>{participantLimit}</Text>
                                                </View>

                                                <TouchableOpacity
                                                    style={[styles.stepperButton, participantLimit >= MAX_PARTICIPANT_LIMIT && styles.stepperButtonDisabled]}
                                                    onPress={() => setParticipantLimit((current) => Math.min(MAX_PARTICIPANT_LIMIT, current + 1))}
                                                    disabled={participantLimit >= MAX_PARTICIPANT_LIMIT}
                                                >
                                                    <Ionicons name="add" size={20} color={COLORS.white} />
                                                </TouchableOpacity>
                                            </View>
                                        </View>

                                    </View>
                                )}
                            </>
                        )}

                    </ScrollView>

                    {/* Footer */}
                    {!isLocked && (
                        <View style={styles.footer}>
                            <TouchableOpacity
                                style={[styles.submitButton, (!isReady || submitting) && styles.submitButtonDisabled]}
                                onPress={handleSubmit}
                                disabled={!isReady || submitting}
                            >
                                {submitting ? (
                                    <>
                                        <ActivityIndicator color={COLORS.white} size="small" style={{ marginRight: 10 }} />
                                        <Text style={[styles.submitButtonText, { color: COLORS.white }]}>
                                            {eventType === 'SPONTANEOUS' ? 'SENDING...' : 'SCHEDULING...'}
                                        </Text>
                                    </>
                                ) : (
                                    <>
                                        <Ionicons name="flash" size={18} color={COLORS.background} style={{ marginRight: 8 }} />
                                        <Text style={styles.submitButtonText}>
                                            {eventType === 'SPONTANEOUS' ? 'SEND PING' : 'SCHEDULE EVENT'}
                                        </Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        </View>
                    )}

                </KeyboardAvoidingView>
            </View>

            {/* Time Picker Modal */}
            <Modal
                visible={showTimePicker}
                transparent
                animationType="slide"
                onRequestClose={() => setShowTimePicker(false)}
            >
                <View style={styles.timePickerOverlay}>
                    <View style={styles.timePickerSheet}>
                        <Text style={styles.timePickerTitle}>
                            {pickerStep === 'hour' ? 'SELECT HOUR (UTC)' : 'SELECT MINUTE'}
                        </Text>
                        <Text style={styles.timePickerStepText}>
                            STEP {pickerStep === 'hour' ? '1' : '2'} OF 2
                        </Text>
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            style={styles.timePickerScroll}
                            contentContainerStyle={styles.timePickerGrid}
                        >
                            {pickerStep === 'hour'
                                ? Array.from({ length: 24 }, (_, i) => i).map((h) => (
                                    <TouchableOpacity
                                        key={h}
                                        style={[styles.timePickerCell, pickerHour === h && styles.timePickerCellActive]}
                                        onPress={() => { setPickerHour(h); setPickerStep('minute'); }}
                                    >
                                        <Text style={[styles.timePickerCellText, pickerHour === h && styles.timePickerCellTextActive]}>
                                            {String(h).padStart(2, '0')}
                                        </Text>
                                    </TouchableOpacity>
                                ))
                                : [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((m) => (
                                    <TouchableOpacity
                                        key={m}
                                        style={[styles.timePickerCell, pickerMinute === m && styles.timePickerCellActive]}
                                        onPress={() => {
                                            setPickerMinute(m);
                                            const h = pickerHour ?? 0;
                                            setTime(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
                                            setShowTimePicker(false);
                                        }}
                                    >
                                        <Text style={[styles.timePickerCellText, pickerMinute === m && styles.timePickerCellTextActive]}>
                                            {String(m).padStart(2, '0')}
                                        </Text>
                                    </TouchableOpacity>
                                ))
                            }
                        </ScrollView>
                        <View style={styles.timePickerFooter}>
                            {pickerStep === 'minute' && (
                                <TouchableOpacity
                                    style={styles.timePickerBackBtn}
                                    onPress={() => setPickerStep('hour')}
                                >
                                    <Ionicons name="arrow-back" size={16} color={COLORS.purple} style={{ marginRight: 6 }} />
                                    <Text style={styles.timePickerBackText}>BACK TO HOUR</Text>
                                </TouchableOpacity>
                            )}
                            <TouchableOpacity
                                style={styles.timePickerCancelBtn}
                                onPress={() => setShowTimePicker(false)}
                            >
                                <Text style={styles.timePickerCancelText}>CANCEL</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>
        </LocationGate>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.background },
    header: {
        paddingHorizontal: 20,
        paddingTop: Platform.OS === 'ios' ? 60 : 40,
        paddingBottom: 16,
    },
    closeButton: { padding: 4, marginLeft: -4 },
    scrollContent: { paddingHorizontal: 20, paddingBottom: 40 },

    titleSection: { marginBottom: 20 },
    title: { fontSize: 52, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: { fontSize: 52, fontWeight: '900', color: COLORS.purple, letterSpacing: -2, marginTop: -10 },
    subtitle: {
        fontSize: 12, color: COLORS.lightText, fontWeight: '900', letterSpacing: 2,
        marginTop: 12, borderLeftWidth: 2, borderLeftColor: COLORS.purple, paddingLeft: 10,
    },

    quotaBar: {
        flexDirection: 'row', alignItems: 'center', gap: 10,
        borderWidth: 1, borderColor: COLORS.borderColor, borderRadius: 12,
        paddingHorizontal: 14, paddingVertical: 10, marginBottom: 24,
        backgroundColor: COLORS.cardDark,
    },
    quotaBarLocked: { borderColor: COLORS.danger },
    quotaDot: { width: 8, height: 8, borderRadius: 4 },
    quotaText: { fontSize: 11, fontWeight: '900', color: COLORS.lightText, letterSpacing: 1.5, flex: 1 },

    lockedBox: {
        borderWidth: 2, borderColor: COLORS.danger, borderRadius: 20,
        padding: 30, alignItems: 'center', marginBottom: 24,
        backgroundColor: COLORS.cardDark,
    },
    lockedTitle: { fontSize: 28, fontWeight: '900', color: COLORS.danger, letterSpacing: -1, marginBottom: 10 },
    lockedSubtitle: {
        fontSize: 12, fontWeight: '700', color: COLORS.lightText, letterSpacing: 1,
        textAlign: 'center', lineHeight: 20,
    },

    label: {
        fontSize: 11, fontWeight: '900', color: COLORS.white, letterSpacing: 2, marginBottom: 10,
    },
    labelRow: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10,
    },
    charCount: { fontSize: 11, fontWeight: '700', color: COLORS.lightText },
    charCountOver: { color: COLORS.danger },

    typeRow: {
        flexDirection: 'row', gap: 12, marginBottom: 16,
    },
    typeBubble: {
        flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        borderWidth: 2, borderColor: COLORS.borderColor, borderRadius: 30,
        paddingVertical: 14, paddingHorizontal: 16,
        backgroundColor: COLORS.cardDark,
    },
    typeBubbleActive: {
        backgroundColor: COLORS.purple, borderColor: COLORS.purple,
    },
    typeBubbleText: {
        fontSize: 12, fontWeight: '900', color: COLORS.lightText, letterSpacing: 1,
    },
    typeBubbleTextActive: { color: COLORS.white },

    infoBox: {
        flexDirection: 'row', alignItems: 'flex-start', gap: 8,
        borderWidth: 1, borderColor: COLORS.borderColor, borderRadius: 12,
        padding: 12, marginBottom: 24, backgroundColor: COLORS.cardDark,
    },
    infoText: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.lightText, lineHeight: 18 },

    formSection: { gap: 0 },
    fieldGroup: { marginBottom: 22 },
    input: {
        borderWidth: 2, borderColor: COLORS.borderColor, borderRadius: 16,
        paddingHorizontal: 16, paddingVertical: 14,
        fontSize: 14, fontWeight: '700', color: COLORS.white,
        backgroundColor: COLORS.cardDark,
    },
    suggestionsCard: {
        marginTop: 8,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        borderRadius: 12,
        backgroundColor: COLORS.cardDark,
        overflow: 'hidden',
    },
    suggestionItem: {
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
    },
    suggestionText: {
        color: COLORS.white,
        fontSize: 13,
        fontWeight: '600',
    },
    stepperRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    stepperButton: {
        width: 44,
        height: 44,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.cardDark,
        alignItems: 'center',
        justifyContent: 'center',
    },
    stepperButtonDisabled: {
        opacity: 0.4,
    },
    stepperValueBox: {
        flex: 1,
        minHeight: 44,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.cardDark,
        alignItems: 'center',
        justifyContent: 'center',
    },
    stepperValue: {
        fontSize: 16,
        fontWeight: '800',
        color: COLORS.white,
        letterSpacing: 1,
    },
    textArea: {
        borderWidth: 2, borderColor: COLORS.borderColor, borderRadius: 16,
        paddingHorizontal: 16, paddingVertical: 14,
        fontSize: 14, fontWeight: '700', color: COLORS.white,
        backgroundColor: COLORS.cardDark, minHeight: 90,
    },
    inputError: { borderColor: COLORS.danger },

    footer: {
        padding: 20, paddingBottom: Platform.OS === 'ios' ? 40 : 20,
        borderTopWidth: 2, borderTopColor: COLORS.borderColor,
        backgroundColor: COLORS.background,
    },
    submitButton: {
        backgroundColor: COLORS.purple, borderRadius: 30, paddingVertical: 20,
        flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
    },
    submitButtonDisabled: { backgroundColor: '#444444', opacity: 1 },
    submitButtonText: { fontSize: 15, fontWeight: '900', color: COLORS.background, letterSpacing: 2 },

    typeBubbleCompact: {
        paddingHorizontal: 8,
    },
    typeBubbleDisabled: {
        opacity: 0.4,
    },
    globalBubbleBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 30,
        paddingVertical: 14,
        paddingHorizontal: 16,
        backgroundColor: COLORS.cardDark,
        marginBottom: 16,
    },
    globalLockedBox: {
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        borderRadius: 16,
        padding: 20,
        marginBottom: 24,
        backgroundColor: COLORS.cardDark,
        alignItems: 'center',
    },
    globalLockedTitle: {
        fontSize: 13,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 1.5,
        marginBottom: 8,
    },
    globalLockedSubtitle: {
        fontSize: 12,
        fontWeight: '500',
        color: COLORS.lightText,
        lineHeight: 18,
        textAlign: 'center',
        marginBottom: 14,
    },
    upgradeButton: {
        borderWidth: 1,
        borderColor: COLORS.purple,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        alignItems: 'center',
        backgroundColor: 'rgba(139, 44, 255, 0.15)',
    },
    upgradeButtonText: {
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.purple,
        letterSpacing: 1.5,
    },
    dateLabelHint: {
        marginTop: 8,
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 1.5,
    },
    timePickerButton: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    timePickerButtonText: {
        fontSize: 14,
        fontWeight: '700',
        color: COLORS.white,
    },
    timePickerOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.85)',
        justifyContent: 'flex-end',
    },
    timePickerSheet: {
        backgroundColor: COLORS.cardDark,
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        padding: 28,
        paddingBottom: Platform.OS === 'ios' ? 48 : 28,
        maxHeight: '75%',
        borderTopWidth: 2,
        borderColor: COLORS.borderColor,
    },
    timePickerTitle: {
        fontSize: 16,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 1.5,
        marginBottom: 4,
    },
    timePickerStepText: {
        fontSize: 11,
        fontWeight: '700',
        color: COLORS.lightText,
        letterSpacing: 1.5,
        marginBottom: 20,
    },
    timePickerScroll: {
        maxHeight: 320,
    },
    timePickerGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    timePickerCell: {
        width: '22%',
        paddingVertical: 14,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.background,
        alignItems: 'center',
    },
    timePickerCellActive: {
        backgroundColor: COLORS.purple,
        borderColor: COLORS.purple,
    },
    timePickerCellText: {
        fontSize: 15,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 1,
    },
    timePickerCellTextActive: {
        color: COLORS.white,
    },
    timePickerFooter: {
        marginTop: 16,
        gap: 8,
    },
    timePickerBackBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 16,
        borderWidth: 2,
        borderColor: COLORS.purple,
        backgroundColor: 'rgba(139, 44, 255, 0.1)',
    },
    timePickerBackText: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.purple,
        letterSpacing: 1.5,
    },
    timePickerCancelBtn: {
        alignItems: 'center',
        paddingVertical: 12,
    },
    timePickerCancelText: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 1.5,
    },
    fieldErrorHint: {
        marginTop: 8,
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.danger,
        letterSpacing: 1.5,
    },
    imagePreviewWrapper: {
        borderRadius: 16,
        overflow: 'hidden',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    imagePreview: {
        width: '100%',
        height: 180,
    },
    imageRemoveBtn: {
        position: 'absolute',
        top: 10,
        right: 10,
        backgroundColor: 'rgba(0,0,0,0.55)',
        borderRadius: 14,
    },
    imagePlaceholder: {
        height: 180,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderStyle: 'dashed',
        borderRadius: 16,
        backgroundColor: COLORS.cardDark,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    imagePlaceholderText: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 1.5,
    },
    imagePlaceholderHint: {
        fontSize: 10,
        fontWeight: '700',
        color: COLORS.greyText,
        letterSpacing: 1,
    },
});
