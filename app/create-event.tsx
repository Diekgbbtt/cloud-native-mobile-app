import { useState, useEffect } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator, Alert,
    Modal, FlatList, Image, useWindowDimensions,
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
const MAX_DESC_WORDS = 50;
const MIN_PARTICIPANT_LIMIT = 1;
const MAX_PARTICIPANT_LIMIT = 999;
const MIN_RADIUS = 1;
const MAX_RADIUS = 100;
const DEFAULT_PARTICIPANT_LIMIT = 5;
const DEFAULT_RADIUS = 20;

const PLACE_SUGGESTIONS = [
    'Central Park',
    'City Mall',
    'Downtown Cafe',
    'Riverside Walk',
    'Main Library',
    'Community Center',
    'Sports Complex',
    'Harbor Point',
    'Sunset Beach',
    'Old Town Square',
    'Metro Station',
    'University Campus',
];

type EventType = 'SPONTANEOUS' | 'LONG_PLAN';

interface FriendItem {
    friend_id: string;
    username: string;
    display_name: string;
    profile_picture_url?: string;
}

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
        .map((w) => w[0])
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

function wordCount(text: string): number {
    return text.trim() ? text.trim().split(/\s+/).length : 0;
}

/** Returns today's date as YYYY-MM-DD in UTC */
function todayUTC(): string {
    return new Date().toISOString().slice(0, 10);
}

export default function CreateEventScreen() {
    const router = useRouter();
    const { user } = useAuth();
    const { height: screenHeight } = useWindowDimensions();

    const [eventType, setEventType] = useState<EventType | null>(null);
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [location, setLocation] = useState('');
    const [date, setDate] = useState('');   // YYYY-MM-DD, long-plan only
    const [time, setTime] = useState('');   // HH:MM
    const [participantLimit, setParticipantLimit] = useState(DEFAULT_PARTICIPANT_LIMIT);
    const [radius, setRadius] = useState(DEFAULT_RADIUS);
    const [showLocationSuggestions, setShowLocationSuggestions] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [postToGlobal, setPostToGlobal] = useState(false);
    const [showShareModal, setShowShareModal] = useState(false);
    const [friends, setFriends] = useState<FriendItem[]>([]);
    const [selectedFriends, setSelectedFriends] = useState<Set<string>>(new Set());
    const [loadingFriends, setLoadingFriends] = useState(false);
    const [sharing, setSharing] = useState(false);

    const [dailyUsed, setDailyUsed] = useState<number | null>(null);
    const [dailyLoading, setDailyLoading] = useState(true);

    // Global Bubble subscription status
    const [accountType, setAccountType] = useState<string | null>(null);
    const [accountTypeLoading, setAccountTypeLoading] = useState(true);
    const [lockedCardExpanded, setLockedCardExpanded] = useState(false);

    const pingRemaining = dailyUsed === null ? null : Math.max(0, MAX_EVENTS_PER_DAY - dailyUsed);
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

    const descWords = wordCount(description);
    const filteredPlaces = PLACE_SUGGESTIONS.filter((place) =>
        place.toLowerCase().includes(location.trim().toLowerCase())
    );
    const titleOk = title.trim().length > 0 && title.length <= MAX_TITLE_CHARS;
    const descOk = descWords <= MAX_DESC_WORDS;
    const dateOk = eventType === 'SPONTANEOUS' || (date.trim().length === 10);
    const timeOk = /^\d{2}:\d{2}$/.test(time.trim());
    const displayPingRemaining = pingRemaining ?? 0;
    const selectedCount = selectedFriends.size;
    const allSelected = friends.length > 0 && friends.every(f => selectedFriends.has(f.friend_id));

    function toggleSelectAll() {
        if (allSelected) {
            setSelectedFriends(new Set());
        } else {
            setSelectedFriends(new Set(friends.map(f => f.friend_id)));
        }
    }

    const isReady = !isLocked && !!eventType && titleOk && descOk && location.trim() && dateOk && timeOk;

    function toggleFriend(id: string) {
        setSelectedFriends((prev: Set<string>) => {
            const next = new Set<string>(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    }

    async function loadFriends() {
        if (!user?.user_id || !user?.token) return;
        setLoadingFriends(true);
        try {
            const res = await fetch(`${API_BASE_URL}/social/friends?user_id=${user.user_id}`, {
                headers: { Authorization: `Bearer ${user.token}` },
            });
            if (!res.ok) {
                setFriends([]);
                return;
            }
            const data = await res.json();
            const friendList: { friend_id: string }[] = data.friends ?? [];

            const profileResults = await Promise.allSettled(
                friendList.map((f: { friend_id: string }) =>
                    fetch(`${API_BASE_URL}/user/profile?user_id=${f.friend_id}`, {
                        headers: { Authorization: `Bearer ${user.token}` },
                    }).then((r) => (r.ok ? r.json() : null))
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

    async function createEvent(invitedFriendIds: string[] = []) {
        if (!isReady || !user?.user_id || !user?.token) return;
        try {
            const dateStr = eventType === 'SPONTANEOUS' ? todayUTC() : date.trim();
            const startTime = new Date(`${dateStr}T${time.trim()}:00Z`).toISOString();

            // Choose endpoint based on whether posting to Global Bubble
            const endpoint = postToGlobal ? '/event/global' : '/event/ping';
            const payload = {
                user_id: user.user_id,
                title: title.trim(),
                description: description.trim() || null,
                location: location.trim(),
                start_time: startTime,
                event_type: eventType,
                participant_limit: participantLimit,
                radius: radius,
                invited_friend_ids: invitedFriendIds,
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

            setShowShareModal(false);
            router.back();
        } catch (err: any) {
            Alert.alert('Error', err.message ?? 'Could not create event.');
        }
    }

    async function handleSubmit() {
        if (!isReady || !user?.user_id || !user?.token) return;
        setSubmitting(true);
        try {
            if (eventType === 'SPONTANEOUS') {
                setSelectedFriends(new Set());
                await loadFriends();
                setShowShareModal(true);
                return;
            }
            await createEvent([]);
        } finally {
            setSubmitting(false);
        }
    }

    async function sendShareInvites() {
        setSharing(true);
        try {
            await createEvent(Array.from(selectedFriends));
        } finally {
            setSharing(false);
        }
    }

    function cancelShare() {
        setShowShareModal(false);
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
                                        ? `DAILY LIMIT REACHED — ${MAX_EVENTS_PER_DAY}/${MAX_EVENTS_PER_DAY} EVENTS USED`
                                        : `${displayPingRemaining} / ${MAX_EVENTS_PER_DAY} EVENTS REMAINING TODAY`}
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
                                            Long plans become visible to your friends at 8:30 AM on the event day and stay up until the event starts.
                                        </Text>
                                    </View>
                                )}

                                {/* GLOBAL BUBBLE SECTION — Only for BUSINESS/INFLUENCER */}
                                {accountTypeLoading ? (
                                    <ActivityIndicator color={COLORS.purple} style={{ marginVertical: 20 }} />
                                ) : canPostGlobal ? (
                                    <View style={styles.globalBubbleCard}>
                                        <View style={styles.globalBubbleHeader}>
                                            <Ionicons name="globe" size={18} color={COLORS.white} style={{ marginRight: 8 }} />
                                            <Text style={styles.globalBubbleTitle}>POST TO GLOBAL BUBBLE</Text>
                                        </View>
                                        <Text style={styles.globalBubbleSubtitle}>
                                            Broadcast to all users in your area. Requires Business or Influencer account.
                                        </Text>
                                        <TouchableOpacity
                                            style={[styles.globalBubbleToggle, postToGlobal && styles.globalBubbleToggleActive]}
                                            onPress={() => setPostToGlobal(!postToGlobal)}
                                        >
                                            <View style={[styles.toggleCircle, postToGlobal && styles.toggleCircleActive]} />
                                            <Text style={styles.toggleText}>{postToGlobal ? 'ENABLED' : 'DISABLED'}</Text>
                                        </TouchableOpacity>
                                    </View>
                                ) : (
                                    <TouchableOpacity
                                        style={styles.globalBubbleLockedCard}
                                        onPress={() => setLockedCardExpanded(prev => !prev)}
                                        activeOpacity={0.8}
                                    >
                                        <View style={styles.lockedHeader}>
                                            <Ionicons name="lock-closed" size={18} color={COLORS.lightText} style={{ marginRight: 8 }} />
                                            <Text style={styles.lockedHeaderText}>GLOBAL BUBBLE — LOCKED</Text>
                                            <Ionicons
                                                name={lockedCardExpanded ? 'chevron-up' : 'chevron-down'}
                                                size={16}
                                                color={COLORS.lightText}
                                                style={{ marginLeft: 'auto' }}
                                            />
                                        </View>
                                        {lockedCardExpanded && (
                                            <>
                                                <Text style={styles.lockedMessage}>
                                                    Upgrade to a Business or Influencer account to post events to the Global Bubble and reach all users in your area.
                                                </Text>
                                                <TouchableOpacity
                                                    style={styles.upgradeButton}
                                                    onPress={(e) => {
                                                        e.stopPropagation();
                                                        Alert.alert(
                                                            'Upgrade Account',
                                                            'Visit your profile settings to upgrade your account type.',
                                                            [{ text: 'OK' }]
                                                        );
                                                    }}
                                                >
                                                    <Text style={styles.upgradeButtonText}>UPGRADE ACCOUNT</Text>
                                                </TouchableOpacity>
                                            </>
                                        )}
                                    </TouchableOpacity>
                                )}

                                {/* Fields */}
                                {eventType && (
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

                                        {/* Location */}
                                        <View style={styles.fieldGroup}>
                                            <Text style={styles.label}>LOCATION</Text>
                                            <TextInput
                                                style={styles.input}
                                                placeholder="Search location"
                                                placeholderTextColor={COLORS.greyText}
                                                value={location}
                                                onChangeText={(value) => {
                                                    setLocation(value);
                                                    setShowLocationSuggestions(true);
                                                }}
                                                onFocus={() => setShowLocationSuggestions(true)}
                                            />
                                            {showLocationSuggestions && filteredPlaces.length > 0 && (
                                                <View style={styles.suggestionsCard}>
                                                    {filteredPlaces.slice(0, 6).map((place) => (
                                                        <TouchableOpacity
                                                            key={place}
                                                            style={styles.suggestionItem}
                                                            onPress={() => {
                                                                setLocation(place);
                                                                setShowLocationSuggestions(false);
                                                            }}
                                                        >
                                                            <Text style={styles.suggestionText}>{place}</Text>
                                                        </TouchableOpacity>
                                                    ))}
                                                </View>
                                            )}
                                        </View>

                                        {/* Date — long-plan only */}
                                        {eventType === 'LONG_PLAN' && (
                                            <View style={styles.fieldGroup}>
                                                <Text style={styles.label}>DATE (YYYY-MM-DD)</Text>
                                                <TextInput
                                                    style={styles.input}
                                                    placeholder="E.G. 2026-05-20"
                                                    placeholderTextColor={COLORS.greyText}
                                                    value={date}
                                                    onChangeText={setDate}
                                                    keyboardType="numbers-and-punctuation"
                                                    maxLength={10}
                                                />
                                            </View>
                                        )}

                                        {/* Time */}
                                        <View style={styles.fieldGroup}>
                                            <Text style={styles.label}>Event Time (HH:MM UTC)</Text>
                                            <TextInput
                                                style={styles.input}
                                                placeholder="E.G. 14:30"
                                                placeholderTextColor={COLORS.greyText}
                                                value={time}
                                                onChangeText={setTime}
                                                keyboardType="numbers-and-punctuation"
                                                maxLength={5}
                                            />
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

                                        {/* Radius */}
                                        <View style={styles.fieldGroup}>
                                            <Text style={styles.label}>Event Radius (KM)</Text>
                                            <View style={styles.stepperRow}>
                                                <TouchableOpacity
                                                    style={[styles.stepperButton, radius <= MIN_RADIUS && styles.stepperButtonDisabled]}
                                                    onPress={() => setRadius((current) => Math.max(MIN_RADIUS, current - 1))}
                                                    disabled={radius <= MIN_RADIUS}
                                                >
                                                    <Ionicons name="remove" size={20} color={COLORS.white} />
                                                </TouchableOpacity>

                                                <View style={styles.stepperValueBox}>
                                                    <Text style={styles.stepperValue}>{radius}</Text>
                                                </View>

                                                <TouchableOpacity
                                                    style={[styles.stepperButton, radius >= MAX_RADIUS && styles.stepperButtonDisabled]}
                                                    onPress={() => setRadius((current) => Math.min(MAX_RADIUS, current + 1))}
                                                    disabled={radius >= MAX_RADIUS}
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
                                    <ActivityIndicator color={COLORS.background} />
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

                <Modal
                    visible={showShareModal}
                    transparent
                    animationType="fade"
                    onRequestClose={cancelShare}
                    statusBarTranslucent
                >
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { maxHeight: screenHeight * 0.72 }]}>
                            <View style={styles.modalHeader}>
                                <View style={styles.modalTitleRow}>
                                    <Ionicons name="flash" size={18} color={COLORS.purple} />
                                    <Text style={styles.modalTitle}>WHO TO ASK TO JOIN?</Text>
                                </View>
                                <Text style={styles.modalSubtitle}>
                                    Choose which friends to invite to this spontaneous event.
                                </Text>

                                <View style={styles.counterRow}>
                                    <View style={styles.counterPill}>
                                        <Text style={styles.counterText}>
                                            {selectedCount} SELECTED
                                        </Text>
                                    </View>
                                </View>
                            </View>

                            <View style={styles.modalDivider} />

                            {loadingFriends ? (
                                <View style={styles.modalLoading}>
                                    <ActivityIndicator size="large" color={COLORS.purple} />
                                    <Text style={styles.modalLoadingText}>LOADING FRIENDS...</Text>
                                </View>
                            ) : friends.length === 0 ? (
                                <View style={styles.modalEmpty}>
                                    <Ionicons name="people-outline" size={40} color={COLORS.greyText} />
                                    <Text style={styles.modalEmptyText}>
                                        Seems like you have not added any friends yet :(
                                    </Text>
                                    <Text style={styles.modalEmptySubtext}>
                                        Search for other users{' '}
                                        <Text
                                            style={styles.modalEmptyLink}
                                            onPress={() => { cancelShare(); router.push('/(tabs)/search'); }}
                                        >here</Text>
                                    </Text>
                                </View>
                            ) : (
                                <FlatList<FriendItem>
                                    data={friends}
                                    keyExtractor={(item: FriendItem) => item.friend_id}
                                    ListHeaderComponent={
                                        <TouchableOpacity
                                            style={styles.selectAllRow}
                                            onPress={toggleSelectAll}
                                            activeOpacity={0.7}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={styles.selectAllText}>SELECT ALL</Text>
                                                <Text style={styles.selectAllSubtext}>{friends.length} FRIENDS</Text>
                                            </View>
                                            <View style={[styles.checkbox, allSelected && styles.checkboxSelected]}>
                                                {allSelected && <Ionicons name="checkmark" size={14} color={COLORS.white} />}
                                            </View>
                                        </TouchableOpacity>
                                    }
                                    renderItem={({ item }: { item: FriendItem }) => (
                                        <FriendRow
                                            item={item}
                                            selected={selectedFriends.has(item.friend_id)}
                                            disabled={false}
                                            onToggle={() => toggleFriend(item.friend_id)}
                                        />
                                    )}
                                    style={styles.friendList}
                                    showsVerticalScrollIndicator={false}
                                    contentContainerStyle={{ paddingVertical: 8 }}
                                />
                            )}

                            <View style={styles.modalDivider} />

                            <View style={styles.modalFooter}>
                                <TouchableOpacity
                                    style={[styles.modalSendButton, sharing && styles.submitButtonDisabled]}
                                    onPress={sendShareInvites}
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
        borderWidth: 1, borderColor: COLORS.borderColor, borderRadius: 16,
        padding: 16, marginBottom: 24, backgroundColor: COLORS.cardDark,
    },
    lockedHeader: {
        flexDirection: 'row', alignItems: 'center',
    },
    lockedHeaderText: {
        fontSize: 12, fontWeight: '900', color: COLORS.lightText, letterSpacing: 1.5,
    },
    lockedMessage: {
        fontSize: 12, fontWeight: '500', color: COLORS.lightText, lineHeight: 18,
        marginTop: 12, marginBottom: 14,
    },
    upgradeButton: {
        borderWidth: 1, borderColor: COLORS.purple, borderRadius: 12,
        paddingHorizontal: 14, paddingVertical: 10,
        alignItems: 'center', backgroundColor: 'rgba(139, 44, 255, 0.15)',
    },
    upgradeButtonText: {
        fontSize: 11, fontWeight: '900', color: COLORS.purple, letterSpacing: 1.5,
    },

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
    submitButtonDisabled: { backgroundColor: COLORS.cardDark, opacity: 0.6 },
    submitButtonText: { fontSize: 15, fontWeight: '900', color: COLORS.background, letterSpacing: 2 },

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
    modalEmptyLink: {
        color: COLORS.purple,
        fontWeight: '700',
        textDecorationLine: 'underline',
    },
    selectAllRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 14,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
        gap: 14,
    },
    selectAllText: {
        fontSize: 13,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 1,
        marginBottom: 2,
    },
    selectAllSubtext: {
        fontSize: 11,
        fontWeight: '600',
        color: COLORS.lightText,
    },
});
