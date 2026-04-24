import { useState, useEffect } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { getApiBaseUrl } from '@/constants/apiUrl';
import LocationGate from '@/components/LocationGate';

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
const MAX_EVENTS_PER_DAY = 5;
const MAX_TITLE_CHARS = 50;
const MAX_DESC_CHARS = 50;
const PLACE_OPTIONS = [
    'Sky Bar, Zurich',
    'Zürichhorn Park',
    'Ristorante Lucia, Zurich',
    'Blue Bottle Coffee, Hayes Valley',
    'Central Cafe, Zurich',
    'Lake Promenade, Zurich',
    'Letten Riverside, Zurich',
    'Kraftwerk Event Space, Zurich',
];

type Visibility = 'PRIVATE' | 'PUBLIC';
type EventType = 'SPONTANEOUS' | 'LONG_PLAN';

/** Returns today's date as YYYY-MM-DD in UTC */
function todayUTC(): string {
    return new Date().toISOString().slice(0, 10);
}

function tomorrowUTC(): string {
    const now = new Date();
    now.setUTCDate(now.getUTCDate() + 1);
    return now.toISOString().slice(0, 10);
}

export default function CreateEventScreen() {
    const router = useRouter();
    const { user } = useAuth();

    const [eventName, setEventName] = useState('');
    const [eventDescription, setEventDescription] = useState('');
    const [eventType, setEventType] = useState<EventType>('SPONTANEOUS');
    const [time, setTime] = useState('');
    const [eventDate, setEventDate] = useState('');
    const [locationQuery, setLocationQuery] = useState('');
    const [selectedLocation, setSelectedLocation] = useState('');
    const [locationPickerOpen, setLocationPickerOpen] = useState(false);
    const [participantLimit, setParticipantLimit] = useState('8');
    const [visibility, setVisibility] = useState<Visibility>('PRIVATE');
    const [submitting, setSubmitting] = useState(false);

    const [dailyUsed, setDailyUsed] = useState<number | null>(null);
    const [dailyLoading, setDailyLoading] = useState(true);

    const eventsUsedToday = dailyUsed ?? 0;
    const eventsRemainingToday = Math.max(0, MAX_EVENTS_PER_DAY - eventsUsedToday);
    const isLocked = eventsRemainingToday === 0;

    const normalizedQuery = locationQuery.trim().toLowerCase();
    const filteredPlaces = PLACE_OPTIONS.filter((place) => place.toLowerCase().includes(normalizedQuery));
    const participantLimitNumber = Number.parseInt(participantLimit, 10);
    const timeOk = /^\d{2}:\d{2}$/.test(time.trim());
    const selectedDate = eventDate.trim();
    const dateOk =
        eventType === 'SPONTANEOUS'
            ? [todayUTC(), tomorrowUTC()].includes(selectedDate)
            : /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) && selectedDate >= tomorrowUTC();
    const isReady =
        !isLocked &&
        !!eventName.trim() &&
        eventName.trim().length <= MAX_TITLE_CHARS &&
        eventDescription.trim().length <= MAX_DESC_CHARS &&
        timeOk &&
        dateOk &&
        !!selectedLocation.trim() &&
        Number.isInteger(participantLimitNumber) &&
        participantLimitNumber >= 1;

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

    function adjustParticipantLimit(delta: number) {
        const current = Number.isFinite(participantLimitNumber) ? participantLimitNumber : 1;
        const nextValue = Math.min(999, Math.max(1, current + delta));
        setParticipantLimit(String(nextValue));
    }

    function chooseLocation(place: string) {
        setSelectedLocation(place);
        setLocationQuery(place);
        setLocationPickerOpen(false);
    }

    function getStartTimeIso(): string {
        const dateValue = eventDate.trim();
        return new Date(`${dateValue}T${time.trim()}:00Z`).toISOString();
    }

    async function handleSubmit() {
        if (!isReady || !user?.user_id || !user?.token) return;
        setSubmitting(true);
        try {
            const startTime = getStartTimeIso();

            const res = await fetch(`${API_BASE_URL}/event/ping`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${user.token}`,
                },
                body: JSON.stringify({
                    user_id: user.user_id,
                    title: eventName.trim(),
                    description: eventDescription.trim() || null,
                    location: selectedLocation.trim(),
                    start_time: startTime,
                    event_type: eventType,
                    participant_limit: participantLimitNumber,
                    visibility,
                }),
            });

            if (!res.ok) {
                let detail = `HTTP ${res.status}`;
                try { const err = await res.json(); detail = err.detail ?? detail; } catch {}
                throw new Error(detail);
            }

            router.back();
        } catch (err: any) {
            Alert.alert('Error', err.message ?? 'Could not create event.');
        } finally {
            setSubmitting(false);
        }
    }

    const dotColor = (remaining: number) => {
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

                        {/* Event Name */}
                        <View style={styles.titleSection}>
                            <Text style={styles.title}>CREATE /</Text>
                            <Text style={styles.titleHighlight}>EVENT</Text>
                            <Text style={styles.subtitle}>SET THE DETAILS FOR YOUR GATHERING.</Text>
                        </View>

                        {/* Daily quota bar */}
                        {dailyLoading ? (
                            <ActivityIndicator color={COLORS.purple} style={{ marginBottom: 24 }} />
                        ) : (
                            <View style={[styles.quotaBar, isLocked && styles.quotaBarLocked]}>
                                <View style={[styles.quotaDot, { backgroundColor: dotColor(eventsRemainingToday) }]} />
                                <Text style={[styles.quotaText, isLocked && { color: COLORS.danger }]}>
                                    {isLocked
                                        ? `DAILY LIMIT REACHED — ${MAX_EVENTS_PER_DAY}/${MAX_EVENTS_PER_DAY} EVENTS USED`
                                        : `${eventsUsedToday} / ${MAX_EVENTS_PER_DAY} EVENTS CREATED TODAY`}
                                </Text>
                            </View>
                        )}

                        {/* Locked state */}
                        {isLocked && (
                            <View style={styles.lockedBox}>
                                <Ionicons name="lock-closed" size={36} color={COLORS.danger} style={{ marginBottom: 12 }} />
                                <Text style={styles.lockedTitle}>LIMIT REACHED</Text>
                                <Text style={styles.lockedSubtitle}>
                                    YOU'VE USED ALL {MAX_EVENTS_PER_DAY} EVENT SLOTS FOR TODAY.{'\n'}
                                    RESETS AT 8:30 AM UTC.
                                </Text>
                            </View>
                        )}

                        {/* Form */}
                        {!isLocked && (
                            <>
                                <View style={styles.formSection}>
                                    <View style={styles.fieldGroup}>
                                        <Text style={styles.label}>EVENT TYPE</Text>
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
                                        <View style={styles.infoBox}>
                                            <Ionicons name="time-outline" size={14} color={COLORS.purple} />
                                            <Text style={styles.infoText}>
                                                Spontaneous events stay visible for 24 hours from creation. Long plans are scheduled for a future day or next week.
                                            </Text>
                                        </View>
                                    </View>

                                    <View style={styles.fieldGroup}>
                                        <Text style={styles.label}>EVENT NAME</Text>
                                        <View style={styles.labelRow}>
                                            <Text style={styles.labelHint}>Keep it short and clear.</Text>
                                            <Text style={styles.charCount}>{eventName.length}/{MAX_TITLE_CHARS}</Text>
                                        </View>
                                        <TextInput
                                            style={styles.input}
                                            placeholder="E.G. DINNER, RUN, WORKSHOP"
                                            placeholderTextColor={COLORS.greyText}
                                            value={eventName}
                                            onChangeText={setEventName}
                                            autoCapitalize="words"
                                            maxLength={MAX_TITLE_CHARS}
                                        />
                                    </View>

                                    <View style={styles.fieldGroup}>
                                        <View style={styles.labelRow}>
                                            <Text style={styles.label}>EVENT DESCRIPTION</Text>
                                            <Text style={styles.charCount}>{eventDescription.length}/{MAX_DESC_CHARS}</Text>
                                        </View>
                                        <TextInput
                                            style={styles.textArea}
                                            placeholder="TELL PEOPLE WHAT TO EXPECT"
                                            placeholderTextColor={COLORS.greyText}
                                            value={eventDescription}
                                            onChangeText={setEventDescription}
                                            multiline
                                            numberOfLines={3}
                                            maxLength={MAX_DESC_CHARS}
                                            textAlignVertical="top"
                                        />
                                    </View>

                                    <View style={styles.fieldGroup}>
                                        <Text style={styles.label}>DATE</Text>
                                        {eventType === 'SPONTANEOUS' ? (
                                            <>
                                                <View style={styles.typeRow}>
                                                    <TouchableOpacity
                                                        style={[styles.typeBubble, eventDate === todayUTC() && styles.typeBubbleActive]}
                                                        onPress={() => setEventDate(todayUTC())}
                                                        activeOpacity={0.7}
                                                    >
                                                        <Text style={[styles.typeBubbleText, eventDate === todayUTC() && styles.typeBubbleTextActive]}>
                                                            TODAY
                                                        </Text>
                                                    </TouchableOpacity>

                                                    <TouchableOpacity
                                                        style={[styles.typeBubble, eventDate === tomorrowUTC() && styles.typeBubbleActive]}
                                                        onPress={() => setEventDate(tomorrowUTC())}
                                                        activeOpacity={0.7}
                                                    >
                                                        <Text style={[styles.typeBubbleText, eventDate === tomorrowUTC() && styles.typeBubbleTextActive]}>
                                                            TOMORROW
                                                        </Text>
                                                    </TouchableOpacity>
                                                </View>
                                                <Text style={{ color: COLORS.lightText, fontSize: 11, fontWeight: '600', marginBottom: 8 }}>
                                                    Spontaneous events can only be scheduled for today or tomorrow.
                                                </Text>
                                            </>
                                        ) : null}
                                        <TextInput
                                            style={styles.input}
                                            placeholder={eventType === 'SPONTANEOUS' ? 'YYYY-MM-DD (TODAY OR TOMORROW)' : 'YYYY-MM-DD'}
                                            placeholderTextColor={COLORS.greyText}
                                            value={eventDate}
                                            onChangeText={setEventDate}
                                            keyboardType="numbers-and-punctuation"
                                            maxLength={10}
                                        />
                                        <Text style={{ color: COLORS.lightText, fontSize: 11, fontWeight: '600', marginTop: 8 }}>
                                            {eventType === 'SPONTANEOUS'
                                                ? 'Choose today or tomorrow.'
                                                : 'Choose a future date for your long plan.'}
                                        </Text>
                                    </View>

                                    <View style={styles.fieldGroup}>
                                        <Text style={styles.label}>TIME</Text>
                                        <TextInput
                                            style={[styles.input, { width: 160 }]}
                                            placeholder="HH:MM UTC"
                                            placeholderTextColor={COLORS.greyText}
                                            value={time}
                                            onChangeText={setTime}
                                            keyboardType="numbers-and-punctuation"
                                            maxLength={5}
                                        />
                                    </View>

                                    <View style={styles.fieldGroup}>
                                        <Text style={styles.label}>LOCATION</Text>
                                        <TextInput
                                            style={styles.input}
                                            placeholder="SEARCH OR TYPE A PLACE"
                                            placeholderTextColor={COLORS.greyText}
                                            value={locationQuery}
                                            onChangeText={(text) => {
                                                setLocationQuery(text);
                                                setLocationPickerOpen(true);
                                            }}
                                            onFocus={() => setLocationPickerOpen(true)}
                                            onPressIn={() => setLocationPickerOpen(true)}
                                            autoCapitalize="words"
                                        />
                                        {locationPickerOpen && (
                                            <>
                                                <Text style={{ color: COLORS.lightText, fontSize: 11, fontWeight: '600', marginTop: 8, marginBottom: 12 }}>
                                                    Pick a place from the list below.
                                                </Text>
                                                {filteredPlaces.length > 0 ? (
                                                    <View style={{ gap: 8 }}>
                                                        {filteredPlaces.map((place) => (
                                                            <TouchableOpacity
                                                                key={place}
                                                                style={[
                                                                    styles.locationChip,
                                                                    selectedLocation === place && styles.locationChipActive,
                                                                ]}
                                                                onPress={() => chooseLocation(place)}
                                                            >
                                                                <Ionicons
                                                                    name="location-outline"
                                                                    size={14}
                                                                    color={selectedLocation === place ? COLORS.background : COLORS.white}
                                                                    style={{ marginRight: 8 }}
                                                                />
                                                                <Text style={[
                                                                    styles.locationChipText,
                                                                    selectedLocation === place && styles.locationChipTextActive,
                                                                ]}>
                                                                    {place}
                                                                </Text>
                                                            </TouchableOpacity>
                                                        ))}
                                                    </View>
                                                ) : (
                                                    <View style={styles.infoBox}>
                                                        <Ionicons name="search-outline" size={14} color={COLORS.purple} />
                                                        <Text style={styles.infoText}>No places matched your search.</Text>
                                                    </View>
                                                )}
                                            </>
                                        )}
                                    </View>

                                    <View style={styles.fieldGroup}>
                                        <View style={styles.labelRow}>
                                            <Text style={styles.label}>PARTICIPANT LIMIT</Text>
                                            <Text style={styles.charCount}>{participantLimitNumber || 0} PEOPLE</Text>
                                        </View>
                                        <View style={styles.stepperRow}>
                                            <TouchableOpacity style={styles.stepperButton} onPress={() => adjustParticipantLimit(-1)}>
                                                <Ionicons name="remove" size={18} color={COLORS.white} />
                                            </TouchableOpacity>
                                            <TextInput
                                                style={[styles.input, styles.stepperInput]}
                                                value={participantLimit}
                                                onChangeText={setParticipantLimit}
                                                keyboardType="number-pad"
                                                placeholder="8"
                                                placeholderTextColor={COLORS.greyText}
                                            />
                                            <TouchableOpacity style={styles.stepperButton} onPress={() => adjustParticipantLimit(1)}>
                                                <Ionicons name="add" size={18} color={COLORS.white} />
                                            </TouchableOpacity>
                                        </View>
                                    </View>

                                    <View style={styles.fieldGroup}>
                                        <View style={styles.labelRow}>
                                            <Text style={styles.label}>VISIBILITY</Text>
                                        </View>
                                        <View style={styles.visibilityRow}>
                                            <TouchableOpacity
                                                style={[styles.visibilityButton, visibility === 'PRIVATE' && styles.visibilityButtonActive]}
                                                onPress={() => setVisibility('PRIVATE')}
                                            >
                                                <Text style={[styles.visibilityButtonText, visibility === 'PRIVATE' && styles.visibilityButtonTextActive]}>
                                                    PRIVATE
                                                </Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                style={[styles.visibilityButton, visibility === 'PUBLIC' && styles.visibilityButtonActive]}
                                                onPress={() => setVisibility('PUBLIC')}
                                            >
                                                <Text style={[styles.visibilityButtonText, visibility === 'PUBLIC' && styles.visibilityButtonTextActive]}>
                                                    PUBLIC
                                                </Text>
                                            </TouchableOpacity>
                                        </View>
                                        <View style={styles.infoBox}>
                                            <Ionicons name="people-outline" size={14} color={COLORS.purple} />
                                            <Text style={styles.infoText}>
                                                Private is for friends only. Public is for everyone.
                                            </Text>
                                        </View>
                                    </View>
                                </View>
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
                                    <ActivityIndicator color={COLORS.background} />
                                ) : (
                                    <>
                                        <Ionicons name="flash" size={18} color={COLORS.background} style={{ marginRight: 8 }} />
                                        <Text style={styles.submitButtonText}>
                                            CREATE EVENT
                                        </Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        </View>
                    )}

                </KeyboardAvoidingView>
            </View>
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
    labelHint: {
        fontSize: 11,
        fontWeight: '600',
        color: COLORS.lightText,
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

    locationChip: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        borderRadius: 14,
        paddingHorizontal: 14,
        paddingVertical: 12,
        backgroundColor: COLORS.cardDark,
    },
    locationChipActive: {
        backgroundColor: COLORS.purple,
        borderColor: COLORS.purple,
    },
    locationChipText: {
        flex: 1,
        color: COLORS.white,
        fontSize: 13,
        fontWeight: '700',
    },
    locationChipTextActive: {
        color: COLORS.background,
    },

    stepperRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    stepperButton: {
        width: 44,
        height: 44,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: COLORS.purple,
    },
    stepperInput: {
        flex: 1,
        textAlign: 'center',
    },

    visibilityRow: {
        flexDirection: 'row',
        gap: 12,
        marginBottom: 12,
    },
    visibilityButton: {
        flex: 1,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 16,
        paddingVertical: 14,
        alignItems: 'center',
        backgroundColor: COLORS.cardDark,
    },
    visibilityButtonActive: {
        borderColor: COLORS.purple,
        backgroundColor: COLORS.purple,
    },
    visibilityButtonText: {
        color: COLORS.lightText,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1,
    },
    visibilityButtonTextActive: {
        color: COLORS.white,
    },

    // GLOBAL BUBBLE STYLES
    globalBubbleCard: {
        borderWidth: 2, borderColor: COLORS.purple, borderRadius: 16,
        padding: 16, marginBottom: 24, backgroundColor: 'rgba(139, 44, 255, 0.1)',
    },
    globalBubbleHeader: {
        flexDirection: 'row', alignItems: 'center', marginBottom: 8,
    },
    globalBubbleTitle: {
        fontSize: 12, fontWeight: '900', color: COLORS.white, letterSpacing: 1.5,
    },
    globalBubbleSubtitle: {
        fontSize: 12, fontWeight: '500', color: COLORS.lightText, marginBottom: 12, lineHeight: 18,
    },
    globalBubbleToggle: {
        flexDirection: 'row', alignItems: 'center', gap: 10,
        paddingHorizontal: 14, paddingVertical: 10,
        borderRadius: 12, borderWidth: 1, borderColor: COLORS.borderColor,
        backgroundColor: COLORS.cardDark,
    },
    globalBubbleToggleActive: {
        borderColor: COLORS.purple, backgroundColor: 'rgba(139, 44, 255, 0.15)',
    },
    toggleCircle: {
        width: 20, height: 20, borderRadius: 10,
        borderWidth: 2, borderColor: COLORS.lightText, backgroundColor: 'transparent',
    },
    toggleCircleActive: {
        borderColor: COLORS.purple, backgroundColor: COLORS.purple,
    },
    toggleText: {
        fontSize: 12, fontWeight: '900', color: COLORS.white, letterSpacing: 1,
    },

    // GLOBAL BUBBLE LOCKED STYLES
    globalBubbleLockedCard: {
        borderWidth: 2, borderColor: COLORS.danger, borderRadius: 16,
        padding: 16, marginBottom: 24, backgroundColor: 'rgba(229, 57, 53, 0.08)',
    },
    lockedHeader: {
        flexDirection: 'row', alignItems: 'center', marginBottom: 10,
    },
    lockedHeaderText: {
        fontSize: 12, fontWeight: '900', color: COLORS.danger, letterSpacing: 1.5,
    },
    lockedMessage: {
        fontSize: 12, fontWeight: '500', color: COLORS.lightText, lineHeight: 18, marginBottom: 14,
    },
    upgradeButton: {
        borderWidth: 1, borderColor: COLORS.danger, borderRadius: 12,
        paddingHorizontal: 14, paddingVertical: 10,
        alignItems: 'center', backgroundColor: 'rgba(229, 57, 53, 0.1)',
    },
    upgradeButtonText: {
        fontSize: 11, fontWeight: '900', color: COLORS.danger, letterSpacing: 1.5,
    },

    formSection: { gap: 0 },
    fieldGroup: { marginBottom: 22 },
    input: {
        borderWidth: 2, borderColor: COLORS.borderColor, borderRadius: 16,
        paddingHorizontal: 16, paddingVertical: 14,
        fontSize: 14, fontWeight: '700', color: COLORS.white,
        backgroundColor: COLORS.cardDark,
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
    submitButtonDisabled: { backgroundColor: COLORS.cardDark, opacity: 0.6 },
    submitButtonText: { fontSize: 15, fontWeight: '900', color: COLORS.background, letterSpacing: 2 },
});
