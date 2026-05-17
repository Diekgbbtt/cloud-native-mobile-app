import { useState, useEffect } from 'react';
import {
    Modal,
    View,
    Text,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    Image,
    StyleSheet,
    TextInput,
    Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getApiBaseUrl } from '@/constants/apiUrl';
import { PlaceAutocomplete, SelectedPlace } from '@/app/components/PlaceAutocomplete';
import { openInMaps } from '@/app/components/MapLauncher';
import { formatPlace } from '@/app/utils/formatPlace';

const API_BASE_URL = getApiBaseUrl();

const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    red: '#E53935',
    green: '#22C55E',
};

export interface EventPlace {
    name: string;
    formatted_address: string;
    city: string | null;
    country: string | null;
    source: 'geoapify' | 'manual' | string;
}

export interface EventData {
    event_id: string;
    title: string;
    description?: string;
    place?: EventPlace;
    location_lat?: number;
    location_lon?: number;
    start_time: string;
    event_type: string;
    created_by: string;
    created_by_username?: string;
    created_at: string;
    participant_limit?: number;
    deleted_by_creator?: boolean;
    visibility?: string;
    chat_id?: string;
}

interface EventParticipant {
    user_id: string;
    username?: string;
    first_name?: string;
    last_name?: string;
    profile_picture_url?: string;
    isCreator?: boolean;
}

interface EventDetailModalProps {
    event: EventData | null;
    currentUserId: string | undefined;
    currentUsername?: string;
    token: string | undefined;
    isParticipating?: boolean;
    onClose: () => void;
    onDelete?: (eventId: string) => void;
    onLeave?: (eventId: string) => void;
    onAttend?: (eventId: string) => void;
    onDecline?: (eventId: string) => void;
    onParticipantPress: (userId: string) => void;
    onEventUpdated?: (updated: EventData) => void;
    onChatPress?: () => void;
    disableChat?: boolean;
}

export default function EventDetailModal({
    event,
    currentUserId,
    currentUsername,
    token,
    isParticipating = false,
    onClose,
    onDelete,
    onLeave,
    onAttend,
    onDecline,
    onParticipantPress,
    onEventUpdated,
    onChatPress,
    disableChat = false,
}: EventDetailModalProps) {
    const [participants, setParticipants] = useState<EventParticipant[]>([]);
    const [participantsLoading, setParticipantsLoading] = useState(false);
    const [creatorPicUrl, setCreatorPicUrl] = useState<string | null>(null);

    // Edit mode
    const [editMode, setEditMode] = useState(false);
    const [editTitle, setEditTitle] = useState('');
    const [editDescription, setEditDescription] = useState('');
    const [editPlace, setEditPlace] = useState<SelectedPlace | null>(null);
    const [editDate, setEditDate] = useState('');
    const [editTime, setEditTime] = useState('');
    const [editParticipantLimit, setEditParticipantLimit] = useState('');
    const [saving, setSaving] = useState(false);
    const [editVisibility, setEditVisibility] = useState<string>('FRIEND_CIRCLE');

    const isCreator = !!event && !!currentUserId && event.created_by === currentUserId;

    useEffect(() => {
        setCreatorPicUrl(null);
        if (event?.event_id && token && currentUserId) {
            fetchParticipants(event.event_id);
        } else {
            setParticipants([]);
        }
    }, [event?.event_id, isParticipating]);

    async function fetchParticipants(eventId: string) {
        if (!token || !currentUserId || !event) return;
        setParticipantsLoading(true);

        // Creator entry — use event.created_by_username if available, fall back to
        // currentUsername when the creator happens to be the viewer themselves
        const resolvedCreatorUsername =
            event.created_by_username ||
            (event.created_by === currentUserId ? currentUsername : undefined);

        const creatorEntry: EventParticipant = {
            user_id: event.created_by,
            username: resolvedCreatorUsername,
            isCreator: true,
        };

        // Fetch creator's profile picture and name info for the header and participant list
        try {
            const profileRes = await fetch(
                `${API_BASE_URL}/user/profile?user_id=${encodeURIComponent(event.created_by)}`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            if (profileRes.ok) {
                const profile = await profileRes.json();
                creatorEntry.profile_picture_url = profile.profile_picture_url ?? undefined;
                creatorEntry.first_name = profile.first_name ?? undefined;
                creatorEntry.last_name = profile.last_name ?? undefined;
                setCreatorPicUrl(profile.profile_picture_url ?? null);
            }
        } catch {}

        // If the viewer is attending and is NOT the creator, always show them too
        let selfEntry: EventParticipant | null = null;
        if (isParticipating && currentUserId !== event.created_by) {
            selfEntry = {
                user_id: currentUserId,
                username: currentUsername,
            };

            // Fetch current user's full profile to show complete information
            try {
                const selfProfileRes = await fetch(
                    `${API_BASE_URL}/user/profile?user_id=${encodeURIComponent(currentUserId)}`,
                    { headers: { Authorization: `Bearer ${token}` } }
                );
                if (selfProfileRes.ok) {
                    const selfProfile = await selfProfileRes.json();
                    selfEntry.first_name = selfProfile.first_name ?? undefined;
                    selfEntry.last_name = selfProfile.last_name ?? undefined;
                    selfEntry.profile_picture_url = selfProfile.profile_picture_url ?? undefined;
                }
            } catch {}
        }

        try {
            const res = await fetch(
                `${API_BASE_URL}/event/participants?event_id=${encodeURIComponent(eventId)}&viewer_id=${encodeURIComponent(currentUserId)}`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            const apiParticipants: EventParticipant[] = res.ok
                ? ((await res.json()).items || [])
                : [];

            // Deduplicate API results against creator and self entries
            const excludeIds = new Set(
                [event.created_by, selfEntry ? currentUserId : undefined].filter(Boolean) as string[]
            );
            const others = apiParticipants.filter(p => !excludeIds.has(p.user_id));

            setParticipants([creatorEntry, ...(selfEntry ? [selfEntry] : []), ...others]);
        } catch {
            setParticipants([creatorEntry, ...(selfEntry ? [selfEntry] : [])]);
        } finally {
            setParticipantsLoading(false);
        }
    }

    function openEditMode() {
        if (!event) return;
        const dt = new Date(event.start_time);
        setEditTitle(event.title);
        setEditDescription(event.description ?? '');
        setEditPlace(event.place && event.location_lat != null && event.location_lon != null ? {
            name: event.place.name,
            formatted_address: event.place.formatted_address,
            city: event.place.city,
            country: event.place.country,
            lat: event.location_lat,
            lon: event.location_lon,
            source: (event.place.source === 'manual' ? 'manual' : 'geoapify'),
        } : null);
        setEditDate(dt.toISOString().slice(0, 10));
        setEditTime(dt.toISOString().slice(11, 16));
        setEditParticipantLimit(event.participant_limit != null ? String(event.participant_limit) : '');
        setEditVisibility(event.visibility ?? 'FRIEND_CIRCLE');
        setEditMode(true);
    }

    async function openEventLocationInMaps() {
        if (!event?.place || event.location_lat == null || event.location_lon == null) {
            Alert.alert('Location unavailable', 'No coordinates are available for this event.');
            return;
        }
        try {
            await openInMaps({
                name: event.place.name,
                lat: event.location_lat,
                lon: event.location_lon,
            });
        } catch {
            Alert.alert('Unable to open maps', 'Could not open a maps application for this location.');
        }
    }

    async function saveEdit() {
        if (!event || !currentUserId || !token) return;
        const titleTrimmed = editTitle.trim();
        const timeTrimmed = editTime.trim();
        if (!titleTrimmed || !editPlace || !/^\d{2}:\d{2}$/.test(timeTrimmed)) {
            Alert.alert('Missing fields', 'Title, place, and a valid time (HH:MM) are required.');
            return;
        }
        const dateStr = event.event_type === 'SPONTANEOUS'
            ? new Date().toISOString().slice(0, 10)
            : editDate.trim();
        if (event.event_type === 'LONG_PLAN' && dateStr.length !== 10) {
            Alert.alert('Missing fields', 'A date (YYYY-MM-DD) is required for long plans.');
            return;
        }
        const startTime = new Date(`${dateStr}T${timeTrimmed}:00Z`).toISOString();
        setSaving(true);
        try {
            const res = await fetch(`${API_BASE_URL}/event/update`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({
                    user_id: currentUserId,
                    event_id: event.event_id,
                    title: titleTrimmed,
                    description: editDescription.trim() || null,
                    place: {
                        name: editPlace.name,
                        formatted_address: editPlace.formatted_address,
                        city: editPlace.city,
                        country: editPlace.country,
                        source: editPlace.source,
                    },
                    location_lat: editPlace.lat,
                    location_lon: editPlace.lon,
                    start_time: startTime,
                    participant_limit: editParticipantLimit ? parseInt(editParticipantLimit) : null,
                    visibility: editVisibility,
                }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.detail ?? `HTTP ${res.status}`);
            }
            const updated: EventData = {
                ...event,
                title: titleTrimmed,
                description: editDescription.trim() || undefined,
                place: {
                    name: editPlace.name,
                    formatted_address: editPlace.formatted_address,
                    city: editPlace.city,
                    country: editPlace.country,
                    source: editPlace.source,
                },
                location_lat: editPlace.lat,
                location_lon: editPlace.lon,
                start_time: startTime,
                participant_limit: editParticipantLimit ? parseInt(editParticipantLimit) : undefined,
                visibility: editVisibility,
            };
            setEditMode(false);
            onEventUpdated?.(updated);
        } catch (err: any) {
            Alert.alert('Error', err.message ?? 'Could not save changes.');
        } finally {
            setSaving(false);
        }
    }

    if (!event) return null;

    const isFull =
        !isCreator &&
        !isParticipating &&
        !!event.participant_limit &&
        event.participant_limit > 0 &&
        participants.length >= event.participant_limit;

    const msUntilStart = new Date(event.start_time).getTime() - Date.now();
    // Block leaving only in the 1-hour window before the event starts.
    // Past events (msUntilStart < 0) are always leaveable — the lock shouldn't trap stale participants.
    const canLeave = msUntilStart < 0 || msUntilStart > 60 * 60 * 1000;

    return (
        <Modal visible animationType="fade" transparent onRequestClose={editMode ? () => setEditMode(false) : onClose}>
            <View style={styles.overlay}>
                <View style={styles.container}>
                    <TouchableOpacity style={styles.closeButton} onPress={editMode ? () => setEditMode(false) : onClose}>
                        <Ionicons name="close" size={32} color={COLORS.white} />
                    </TouchableOpacity>

                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>

                        {editMode ? (
                            /* ── EDIT FORM ── */
                            <>
                                <Text style={styles.editModeTitle}>EDIT EVENT</Text>

                                <View style={styles.editField}>
                                    <Text style={styles.editLabel}>EVENT NAME</Text>
                                    <TextInput
                                        style={styles.editInput}
                                        value={editTitle}
                                        onChangeText={setEditTitle}
                                        placeholder="Event name"
                                        placeholderTextColor={COLORS.lightText}
                                        maxLength={55}
                                        autoCapitalize="words"
                                    />
                                </View>

                                <View style={styles.editField}>
                                    <Text style={styles.editLabel}>DESCRIPTION</Text>
                                    <TextInput
                                        style={[styles.editInput, styles.editTextArea]}
                                        value={editDescription}
                                        onChangeText={setEditDescription}
                                        placeholder="Description (optional)"
                                        placeholderTextColor={COLORS.lightText}
                                        multiline
                                        numberOfLines={3}
                                        textAlignVertical="top"
                                    />
                                </View>

                                <View style={styles.editField}>
                                    <Text style={styles.editLabel}>LOCATION</Text>
                                    {editPlace ? (
                                        <Text style={[styles.editInput, { paddingVertical: 12 }]}>
                                            {formatPlace(editPlace)}
                                        </Text>
                                    ) : null}
                                    <PlaceAutocomplete onSelect={(p) => setEditPlace(p)} />
                                </View>

                                {event.event_type === 'LONG_PLAN' && (
                                    <View style={styles.editField}>
                                        <Text style={styles.editLabel}>DATE (YYYY-MM-DD)</Text>
                                        <TextInput
                                            style={styles.editInput}
                                            value={editDate}
                                            onChangeText={setEditDate}
                                            placeholder="E.G. 2026-05-20"
                                            placeholderTextColor={COLORS.lightText}
                                            keyboardType="numbers-and-punctuation"
                                            maxLength={10}
                                        />
                                    </View>
                                )}

                                <View style={styles.editField}>
                                    <Text style={styles.editLabel}>TIME (HH:MM UTC)</Text>
                                    <TextInput
                                        style={styles.editInput}
                                        value={editTime}
                                        onChangeText={setEditTime}
                                        placeholder="E.G. 14:30"
                                        placeholderTextColor={COLORS.lightText}
                                        keyboardType="numbers-and-punctuation"
                                        maxLength={5}
                                    />
                                </View>

                                <View style={styles.editField}>
                                    <Text style={styles.editLabel}>PARTICIPANT LIMIT</Text>
                                    <TextInput
                                        style={styles.editInput}
                                        value={editParticipantLimit}
                                        onChangeText={setEditParticipantLimit}
                                        placeholder="Leave blank for unlimited"
                                        placeholderTextColor={COLORS.lightText}
                                        keyboardType="number-pad"
                                    />
                                </View>

                                {/* VISIBILITY TOGGLE */}
                                <View style={styles.editField}>
                                    <Text style={styles.editLabel}>VISIBILITY</Text>
                                    <View style={styles.editVisibilityRow}>
                                        <TouchableOpacity
                                            style={[styles.editVisibilityBtn, editVisibility === 'FRIEND_CIRCLE' && styles.editVisibilityBtnActive]}
                                            onPress={() => setEditVisibility('FRIEND_CIRCLE')}
                                            activeOpacity={0.7}
                                        >
                                            <Text style={[styles.editVisibilityText, editVisibility === 'FRIEND_CIRCLE' && styles.editVisibilityTextActive]}>
                                                FRIEND CIRCLE
                                            </Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            style={[styles.editVisibilityBtn, editVisibility === 'CLOSE_CIRCLE' && styles.editVisibilityBtnActive]}
                                            onPress={() => setEditVisibility('CLOSE_CIRCLE')}
                                            activeOpacity={0.7}
                                        >
                                            <Text style={[styles.editVisibilityText, editVisibility === 'CLOSE_CIRCLE' && styles.editVisibilityTextActive]}>
                                                CLOSE CIRCLE
                                            </Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>

                                <TouchableOpacity
                                    style={[styles.confirmEditButton, saving && { opacity: 0.6 }]}
                                    onPress={saveEdit}
                                    disabled={saving}
                                >
                                    {saving
                                        ? <ActivityIndicator color={COLORS.white} />
                                        : <Text style={styles.confirmEditText}>CONFIRM EDIT CHANGES</Text>
                                    }
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={styles.cancelEditButton}
                                    onPress={() => setEditMode(false)}
                                    disabled={saving}
                                >
                                    <Text style={styles.cancelEditText}>CANCEL EDIT</Text>
                                </TouchableOpacity>
                            </>
                        ) : (
                            /* ── NORMAL DETAIL VIEW ── */
                            <>
                                <View style={styles.header}>
                                    <View style={styles.headerTopRow}>
                                        <Text style={styles.typeText}>
                                            {event.event_type === 'SPONTANEOUS' ? 'LIVE PING' : 'LONG PLAN'}
                                        </Text>
                                        {!disableChat && (
                                            <TouchableOpacity
                                                style={[styles.chatButton, (!isParticipating && !isCreator) && styles.chatButtonDim]}
                                                onPress={(isParticipating || isCreator) ? onChatPress : undefined}
                                                activeOpacity={0.7}
                                                disabled={!isParticipating && !isCreator}
                                            >
                                                <Ionicons name="chatbubble-ellipses" size={16} color={COLORS.purple} style={{ marginRight: 7 }} />
                                                <Text style={styles.chatButtonText}>CHAT</Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                    <Text style={styles.titleText}>{event.title.toUpperCase()}</Text>
                                    {isCreator ? (
                                        <View style={styles.byRow}>
                                            {creatorPicUrl ? (
                                                <Image source={{ uri: creatorPicUrl }} style={styles.byAvatar} />
                                            ) : (
                                                <View style={[styles.byAvatar, styles.byAvatarPlaceholder]}>
                                                    <Ionicons name="person" size={14} color={COLORS.purple} />
                                                </View>
                                            )}
                                            <Text style={styles.byText}>YOU</Text>
                                        </View>
                                    ) : event.created_by_username ? (
                                        <View style={styles.byRow}>
                                            {creatorPicUrl ? (
                                                <Image source={{ uri: creatorPicUrl }} style={styles.byAvatar} />
                                            ) : (
                                                <View style={[styles.byAvatar, styles.byAvatarPlaceholder]}>
                                                    <Ionicons name="person" size={14} color={COLORS.purple} />
                                                </View>
                                            )}
                                            <Text style={styles.byText}>@{event.created_by_username.toLowerCase()}</Text>
                                        </View>
                                    ) : null}
                                </View>

                                <View style={styles.detailsCard}>
                                    {event.description ? (
                                        <View style={styles.field}>
                                            <Text style={styles.fieldLabel}>DESCRIPTION</Text>
                                            <Text style={styles.fieldValue}>{event.description}</Text>
                                        </View>
                                    ) : null}

                                    <View style={styles.field}>
                                        <Text style={styles.fieldLabel}>LOCATION</Text>
                                        <TouchableOpacity
                                            style={styles.metaRow}
                                            activeOpacity={0.7}
                                            onPress={openEventLocationInMaps}
                                            disabled={!event.place || event.location_lat == null || event.location_lon == null}
                                        >
                                            <Ionicons name="location" size={16} color={COLORS.purple} />
                                            <Text style={styles.fieldValue}>{event.place ? formatPlace(event.place) : ''}</Text>
                                        </TouchableOpacity>
                                    </View>

                                    <View style={styles.field}>
                                        <Text style={styles.fieldLabel}>TIME</Text>
                                        <Text style={styles.fieldValue}>
                                            {new Date(event.start_time).toLocaleTimeString('en-US', {
                                                hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
                                            })} UTC
                                            {event.event_type === 'LONG_PLAN'
                                                ? ` · ${new Date(event.start_time).toLocaleDateString('en-US', {
                                                    month: 'short', day: 'numeric', timeZone: 'UTC',
                                                }).toUpperCase()}`
                                                : (() => {
                                                    const d = new Date();
                                                    d.setUTCDate(d.getUTCDate() + 1);
                                                    return new Date(event.start_time).toISOString().slice(0, 10) === d.toISOString().slice(0, 10) ? ' · TOMORROW' : '';
                                                })()
                                            }
                                        </Text>
                                    </View>

                                    {event.participant_limit !== undefined && event.participant_limit > 0 ? (
                                        <View style={styles.field}>
                                            <Text style={styles.fieldLabel}>PARTICIPANT LIMIT</Text>
                                            <Text style={styles.fieldValue}>{event.participant_limit}</Text>
                                        </View>
                                    ) : null}

                                </View>

                                {/* Participants Section */}
                                <View style={styles.participantsSection}>
                                    <View style={styles.participantsSectionHeader}>
                                        <Ionicons name="people-outline" size={14} color={COLORS.lightText} />
                                        <Text style={styles.participantsSectionTitle}>
                                            PARTICIPANTS{participants.length > 0 ? ` (${participants.length})` : ''}
                                        </Text>
                                    </View>

                                    {participantsLoading ? (
                                        <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 16 }} />
                                    ) : participants.length === 0 ? (
                                        <Text style={styles.noParticipantsText}>NO PARTICIPANTS YET</Text>
                                    ) : (
                                        participants.map((p) => {
                                            const rawUsername = p.username || '';
                                            const cleanUsername = rawUsername.includes('@')
                                                ? rawUsername.split('@')[0]
                                                : rawUsername;
                                            const fullName = `${p.first_name || ''} ${p.last_name || ''}`.trim();
                                            const primaryLabel = cleanUsername || fullName || p.user_id;
                                            const secondaryLabel = cleanUsername && fullName ? fullName : null;
                                            return (
                                                <TouchableOpacity
                                                    key={p.user_id}
                                                    style={[styles.participantRow, p.isCreator && styles.participantRowCreator]}
                                                    activeOpacity={0.7}
                                                    onPress={() => {
                                                        onClose();
                                                        onParticipantPress(p.user_id);
                                                    }}
                                                >
                                                    {p.profile_picture_url ? (
                                                        <Image source={{ uri: p.profile_picture_url }} style={styles.participantAvatar} />
                                                    ) : (
                                                        <View style={[styles.participantAvatar, styles.participantAvatarPlaceholder]}>
                                                            <Ionicons name="person" size={16} color={COLORS.lightText} />
                                                        </View>
                                                    )}
                                                    <View style={{ flex: 1 }}>
                                                        <View style={styles.participantNameRow}>
                                                            <Text style={styles.participantName}>
                                                                {primaryLabel.toUpperCase()}
                                                            </Text>
                                                            {p.isCreator ? (
                                                                <View style={styles.creatorBadge}>
                                                                    <Text style={styles.creatorBadgeText}>HOST</Text>
                                                                </View>
                                                            ) : null}
                                                        </View>
                                                        {secondaryLabel ? (
                                                            <Text style={styles.participantUsername}>{secondaryLabel}</Text>
                                                        ) : null}
                                                    </View>
                                                    <Ionicons name="chevron-forward" size={14} color={COLORS.purple} />
                                                </TouchableOpacity>
                                            );
                                        })
                                    )}
                                </View>

                                {/* Action Buttons */}
                                {isCreator ? (
                                    !event.deleted_by_creator ? (
                                        <>
                                            <TouchableOpacity
                                                style={styles.editButton}
                                                onPress={openEditMode}
                                            >
                                                <Text style={styles.editButtonText}>EDIT EVENT</Text>
                                            </TouchableOpacity>
                                            {onDelete ? (
                                                <TouchableOpacity
                                                    style={styles.deleteButton}
                                                    onPress={() => onDelete(event.event_id)}
                                                >
                                                    <Text style={styles.deleteButtonText}>DELETE EVENT</Text>
                                                </TouchableOpacity>
                                            ) : null}
                                        </>
                                    ) : null
                                ) : isParticipating ? (
                                    onLeave ? (
                                        <>
                                            <TouchableOpacity
                                                style={[styles.leaveButton, !canLeave && styles.leaveButtonDisabled]}
                                                onPress={canLeave ? () => onLeave(event.event_id) : undefined}
                                                disabled={!canLeave}
                                            >
                                                <Text style={[styles.leaveButtonText, !canLeave && styles.leaveButtonTextDisabled]}>
                                                    LEAVE EVENT
                                                </Text>
                                            </TouchableOpacity>
                                            {!canLeave && (
                                                <Text style={styles.leaveDisabledNote}>
                                                    Less than 1 hour until event begins
                                                </Text>
                                            )}
                                        </>
                                    ) : null
                                ) : isFull ? (
                                    <View style={styles.eventFullBanner}>
                                        <Ionicons name="people" size={16} color={COLORS.lightText} />
                                        <Text style={styles.eventFullText}>EVENT IS FULL</Text>
                                    </View>
                                ) : (
                                    <View style={styles.buttonGroup}>
                                        {onAttend ? (
                                            <TouchableOpacity
                                                style={styles.attendButton}
                                                onPress={() => onAttend(event.event_id)}
                                            >
                                                <Text style={styles.attendButtonText}>ATTEND</Text>
                                            </TouchableOpacity>
                                        ) : null}
                                        {onDecline ? (
                                            <TouchableOpacity
                                                style={styles.declineButton}
                                                onPress={() => onDecline(event.event_id)}
                                            >
                                                <Text style={styles.declineButtonText}>DECLINE</Text>
                                            </TouchableOpacity>
                                        ) : null}
                                    </View>
                                )}
                            </>
                        )}
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.95)',
        justifyContent: 'flex-end',
    },
    container: {
        backgroundColor: COLORS.background,
        maxHeight: '90%',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        borderTopWidth: 2,
        borderLeftWidth: 2,
        borderRightWidth: 2,
        borderColor: COLORS.borderColor,
        paddingTop: 20,
        paddingHorizontal: 20,
    },
    closeButton: {
        alignSelf: 'flex-start',
        padding: 4,
        marginBottom: 16,
    },
    scrollContent: {
        paddingBottom: 40,
    },
    header: {
        marginBottom: 28,
    },
    headerTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
    },
    typeText: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 2,
    },
    titleText: {
        fontSize: 36,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -1,
    },
    byRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 8,
    },
    byAvatar: {
        width: 26,
        height: 26,
        borderRadius: 13,
    },
    byAvatarPlaceholder: {
        backgroundColor: COLORS.borderColor,
        alignItems: 'center',
        justifyContent: 'center',
    },
    byText: {
        fontSize: 14,
        fontWeight: '700',
        color: COLORS.lightText,
    },
    detailsCard: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 20,
        padding: 24,
        marginBottom: 24,
    },
    field: {
        marginBottom: 20,
    },
    fieldLabel: {
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 2,
        marginBottom: 10,
    },
    fieldValue: {
        fontSize: 14,
        fontWeight: '700',
        color: COLORS.white,
        lineHeight: 20,
    },
    metaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    participantsSection: {
        marginBottom: 24,
    },
    participantsSectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 12,
    },
    participantsSectionTitle: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 2,
    },
    noParticipantsText: {
        color: COLORS.lightText,
        fontSize: 12,
        fontWeight: '700',
        letterSpacing: 1,
        paddingVertical: 8,
    },
    participantRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: COLORS.cardDark,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        borderRadius: 12,
        padding: 10,
        marginBottom: 8,
    },
    participantRowCreator: {
        borderColor: COLORS.purple,
        backgroundColor: 'rgba(139,44,255,0.08)',
    },
    participantNameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        flexWrap: 'wrap',
    },
    creatorBadge: {
        backgroundColor: COLORS.purple,
        borderRadius: 6,
        paddingHorizontal: 6,
        paddingVertical: 2,
    },
    creatorBadgeText: {
        color: COLORS.white,
        fontSize: 9,
        fontWeight: '900',
        letterSpacing: 1,
    },
    participantAvatar: {
        width: 38,
        height: 38,
        borderRadius: 19,
        marginRight: 10,
    },
    participantAvatarPlaceholder: {
        backgroundColor: COLORS.borderColor,
        alignItems: 'center',
        justifyContent: 'center',
    },
    participantName: {
        color: COLORS.white,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 0.3,
    },
    participantUsername: {
        color: COLORS.lightText,
        fontSize: 10,
        fontWeight: '700',
        marginTop: 2,
    },
    buttonGroup: {
        flexDirection: 'row',
        gap: 12,
        marginBottom: 20,
    },
    attendButton: {
        flex: 1,
        backgroundColor: COLORS.purple,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
    },
    attendButtonText: {
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    declineButton: {
        flex: 1,
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
    },
    declineButtonText: {
        color: COLORS.lightText,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    deleteButton: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
        marginBottom: 20,
    },
    deleteButtonText: {
        color: COLORS.lightText,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    leaveButton: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
        marginBottom: 20,
    },
    leaveButtonText: {
        color: COLORS.lightText,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },

    // Edit button (above delete)
    editButton: {
        backgroundColor: 'transparent',
        borderWidth: 2,
        borderColor: COLORS.purple,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
        marginBottom: 12,
    },
    editButtonText: {
        color: COLORS.purple,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },

    // Edit form
    editModeTitle: {
        fontSize: 28,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -1,
        marginBottom: 24,
    },
    editField: {
        marginBottom: 18,
    },
    editLabel: {
        fontSize: 11,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 2,
        marginBottom: 8,
    },
    editInput: {
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 14,
        paddingHorizontal: 14,
        paddingVertical: 12,
        fontSize: 14,
        fontWeight: '700',
        color: COLORS.white,
        backgroundColor: COLORS.cardDark,
    },
    editTextArea: {
        minHeight: 80,
        textAlignVertical: 'top',
    },
    confirmEditButton: {
        backgroundColor: COLORS.purple,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
        marginBottom: 12,
        marginTop: 8,
    },
    confirmEditText: {
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    cancelEditButton: {
        backgroundColor: 'transparent',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingVertical: 16,
        borderRadius: 20,
        alignItems: 'center',
        marginBottom: 20,
    },
    cancelEditText: {
        color: COLORS.lightText,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    leaveButtonDisabled: {
        borderColor: COLORS.borderColor,
        opacity: 0.4,
    },
    leaveButtonTextDisabled: {
        color: COLORS.lightText,
    },
    leaveDisabledNote: {
        textAlign: 'center',
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '600',
        marginTop: 8,
    },
    eventFullBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginTop: 20,
        paddingVertical: 14,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.cardDark,
    },
    eventFullText: {
        color: COLORS.lightText,
        fontSize: 13,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    chatButton: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 18,
        paddingVertical: 9,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.cardDark,
    },
    chatButtonDim: {
        opacity: 0.4,
    },
    chatButtonText: {
        fontSize: 13,
        fontWeight: '800',
        color: COLORS.white,
        letterSpacing: 1,
    },
    editVisibilityRow: {
        flexDirection: 'row',
        gap: 12,
    },
    editVisibilityBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 14,
        paddingVertical: 12,
        backgroundColor: COLORS.cardDark,
    },
    editVisibilityBtnActive: {
        backgroundColor: COLORS.purple,
        borderColor: COLORS.purple,
    },
    editVisibilityText: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.lightText,
        letterSpacing: 1,
    },
    editVisibilityTextActive: {
        color: COLORS.white,
    },
});
