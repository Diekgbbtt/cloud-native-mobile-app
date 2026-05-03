import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Image, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { BubbleColors, DesignSystem } from '@/constants/theme';
import { getApiBaseUrl } from '@/constants/apiUrl';
import EventDetailModal, { EventData } from '@/components/EventDetailModal';
import { addParticipatingEvent, getParticipatingEvents, removeParticipatingEvent } from '@/utils/participatingEventsStore';

// ==========================================
// BUBBLE ELECTRIC BRAND PALETTE
// ==========================================
const COLORS = {
    background: BubbleColors.background,
    cardDark: BubbleColors.surface,
    purple: BubbleColors.primary,
    white: BubbleColors.text,
    greyText: BubbleColors.textSecondary,
    lightText: BubbleColors.textSecondary,
    borderColor: BubbleColors.border
};

const API_BASE_URL = getApiBaseUrl();
const DEFAULT_EVENT_IMAGE = 'https://images.unsplash.com/photo-1511578314322-379afb476865?w=800&auto=format&fit=crop';

type DiscoverEvent = EventData & {
    distance_label?: string;
    radius_km?: number;
    radius_label?: string;
    cover_image_url?: string | null;
    created_by_username?: string;
    place?: EventData['place'];
};

// ==========================================
// TEMPLATE PLACEHOLDERS
// ==========================================
const MapPlaceholderTemplate = ({ data }: { data: any }) => (
    <View style={styles.mapContainer}>
        <View style={styles.mapBackground}>
            <View style={styles.mapBadge}>
                <Text style={styles.mapBadgeText}>{data.badge}</Text>
            </View>
            {Array.from({ length: data.markers }).map((_, i) => (
                <View
                    key={i}
                    style={[
                        styles.mapMarker,
                        { top: 80 + (i * 30), left: 100 + (i * 60) }
                    ]}
                >
                    <View style={styles.markerInner} />
                </View>
            ))}
        </View>
    </View>
);

const EventTemplate = ({ data }: { data: any }) => (
    <View style={styles.eventCard}>
        <Image source={{ uri: data.image || DEFAULT_EVENT_IMAGE }} style={styles.eventImage} />
        <View style={styles.eventContent}>
            <View style={styles.eventHeaderRow}>
                <Text style={styles.eventTitle} numberOfLines={2}>{data.title}</Text>
                <View style={styles.distanceBadge}>
                    <Text style={styles.distanceText}>{data.distance}</Text>
                </View>
            </View>

            <View style={styles.eventDetailsRow}>
                <View style={styles.detailPill}>
                    <Text style={styles.detailText}>{data.time}</Text>
                </View>
                <View style={styles.detailPill}>
                    <Text style={styles.detailText}>{data.date}</Text>
                </View>
            </View>

            <Text style={styles.eventDescription}>{data.description}</Text>
        </View>
    </View>
);

// ==========================================
// EMPTY STATE COMPONENT
// ==========================================

const EmptyState = ({ title, message }: { title: string; message: string }) => (
    <View style={styles.emptyStateContainer}>
        <Ionicons name="map" size={64} color={COLORS.purple} />
        <Text style={styles.emptyStateTitle}>{title}</Text>
        <Text style={styles.emptyStateText}>{message}</Text>
    </View>
);

// ==========================================
// MAIN DISCOVER SCREEN
// ==========================================
export default function Discover() {
    const { user } = useAuth();
    const [activeTab, setActiveTab] = useState<'aroundYou' | 'beyondYou'>('aroundYou');
    const [aroundEvents, setAroundEvents] = useState<DiscoverEvent[]>([]);
    const [beyondEvents, setBeyondEvents] = useState<DiscoverEvent[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedEvent, setSelectedEvent] = useState<DiscoverEvent | null>(null);

    const loadDiscoverEvents = useCallback(async () => {
        const userId = user?.user_id;
        const token = user?.token;

        if (!userId || !token) {
            setAroundEvents([]);
            setBeyondEvents([]);
            setLoading(false);
            return;
        }

        setLoading(true);
        try {
            console.log('[DISCOVER] Fetching from:', `${API_BASE_URL}/event/discover?user_id=${userId}`);
            const response = await fetch(`${API_BASE_URL}/event/discover?user_id=${encodeURIComponent(userId)}`, {
                headers: { Authorization: `Bearer ${token}` },
            });

            console.log('[DISCOVER] Response status:', response.status);
            if (!response.ok) {
                const errorText = await response.text();
                console.error('[DISCOVER] Error response:', errorText);
                throw new Error(`HTTP ${response.status}: ${errorText}`);
            }

            const data = await response.json();
            console.log('[DISCOVER] Data received:', { around: data.around?.length, beyond: data.beyond?.length });
            setAroundEvents((data.around ?? []) as DiscoverEvent[]);
            setBeyondEvents((data.beyond ?? []) as DiscoverEvent[]);
        } catch (error) {
            console.error('[DISCOVER] Failed to load events:', error);
            setAroundEvents([]);
            setBeyondEvents([]);
        } finally {
            setLoading(false);
        }
    }, [user?.token, user?.user_id]);

    const currentUserId = user?.user_id;

    const isSelectedParticipating = !!selectedEvent && !!currentUserId
        ? getParticipatingEvents(currentUserId).some((item) => item.event_id === selectedEvent.event_id)
        : false;

    const handleAttend = async (eventId: string) => {
        if (!currentUserId || !user?.token) return;
        const event = aroundEvents.find((item) => item.event_id === eventId) ?? beyondEvents.find((item) => item.event_id === eventId) ?? selectedEvent;
        if (!event) return;
        setSelectedEvent(null);
        addParticipatingEvent(currentUserId, {
            event_id: event.event_id,
            title: event.title,
            description: event.description ?? undefined,
            location: event.place?.name ?? '',
            start_time: event.start_time,
            event_type: event.event_type,
            created_by: event.created_by,
            created_by_username: event.created_by_username,
            created_at: event.created_at,
            participant_limit: event.participant_limit,
            radius: event.radius_km,
            viewer_rsvp: 'ATTEND',
        });
        try {
            await fetch(`${API_BASE_URL}/event/rsvp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
                body: JSON.stringify({ user_id: currentUserId, event_id: eventId, response: 'ATTEND' }),
            });
        } catch {}
    };

    const handleDecline = async (eventId: string) => {
        if (!currentUserId || !user?.token) return;
        setSelectedEvent(null);
        setAroundEvents((prev) => prev.filter((item) => item.event_id !== eventId));
        setBeyondEvents((prev) => prev.filter((item) => item.event_id !== eventId));
        removeParticipatingEvent(currentUserId, eventId);
        try {
            await fetch(`${API_BASE_URL}/event/rsvp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
                body: JSON.stringify({ user_id: currentUserId, event_id: eventId, response: 'DECLINE' }),
            });
        } catch {}
    };

    useFocusEffect(
        useCallback(() => {
            void loadDiscoverEvents();
        }, [loadDiscoverEvents])
    );

    const currentEvents = activeTab === 'aroundYou' ? aroundEvents : beyondEvents;
    const currentBadge = activeTab === 'aroundYou'
        ? `${aroundEvents.length} global events nearby`
        : `${beyondEvents.length} global events farther out`;
    const currentEmptyState = activeTab === 'aroundYou'
        ? {
            title: 'No events nearby yet',
            message: 'Check back later for nearby Global Bubble events from people you do not follow.',
        }
        : {
            title: 'No farther-out events yet',
            message: 'There are no additional Global Bubble events outside your current discovery radius right now.',
        };

    const currentData = currentEvents.length === 0
        ? []
        : [
            {
                type: 'mapPlaceholder',
                data: {
                    badge: currentBadge,
                    markers: Math.max(1, Math.min(currentEvents.length, 4)),
                },
            },
            ...currentEvents.map((event, index) => ({
                type: 'event',
                data: {
                    id: event.event_id,
                    image: event.cover_image_url || DEFAULT_EVENT_IMAGE,
                    title: event.title,
                    distance: event.distance_label || '',
                    time: new Date(event.start_time).toLocaleTimeString('en-US', {
                        hour: 'numeric',
                        minute: '2-digit',
                    }),
                    date: new Date(event.start_time).toLocaleDateString('en-US', {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                    }).toUpperCase(),
                    description: event.description || `Hosted by ${event.created_by_username || 'a creator'}${event.place?.name ? ` at ${event.place.name}` : ''}`,
                },
                key: `${event.event_id}-${index}`,
                event,
            })),
        ];

    const renderBlock = (block: any, index: number) => {
        switch (block.type) {
            case 'mapPlaceholder': return <MapPlaceholderTemplate key={index} data={block.data} />;
            case 'event':
                return (
                    <TouchableOpacity key={index} activeOpacity={0.78} onPress={() => setSelectedEvent(block.event)}>
                        <EventTemplate data={block.data} />
                    </TouchableOpacity>
                );
            default: return null;
        }
    };

    return (
        <View style={styles.container}>

            {/* LOUD TYPOGRAPHIC HEADER */}
            <View style={styles.loudHeader}>
                <TouchableOpacity onPress={() => setActiveTab('aroundYou')}>
                    <Text style={[styles.massiveTab, activeTab === 'aroundYou' && styles.massiveTabActive]}>
                        AROUND
                    </Text>
                </TouchableOpacity>

                <Text style={styles.slash}>/</Text>

                <TouchableOpacity onPress={() => setActiveTab('beyondYou')}>
                    <Text style={[styles.massiveTab, activeTab === 'beyondYou' && styles.massiveTabActive]}>
                        BEYOND
                    </Text>
                </TouchableOpacity>
            </View>

            {/* Brutalist Rounded Ticker */}
            <View style={styles.tickerBanner}>
                <Text style={styles.tickerText}>Check out the events for you and your community</Text>
            </View>

            {loading ? (
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color={COLORS.purple} />
                </View>
            ) : (
                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                    {currentData.length === 0 ? (
                        <EmptyState title={currentEmptyState.title} message={currentEmptyState.message} />
                    ) : (
                        currentData.map((block, index) => renderBlock(block, index))
                    )}
                </ScrollView>
            )}

            <EventDetailModal
                event={selectedEvent}
                currentUserId={currentUserId}
                currentUsername={user?.username}
                token={user?.token}
                isParticipating={isSelectedParticipating}
                onClose={() => setSelectedEvent(null)}
                onAttend={handleAttend}
                onDecline={handleDecline}
                onParticipantPress={() => setSelectedEvent(null)}
            />
        </View>
    );
}

// ==========================================
// BOLD & ROUNDED STYLES
// ==========================================
const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingBottom: 120
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 48,
    },

    // LOUD HEADER
    loudHeader: {
        flexDirection: 'row',
        alignItems: 'baseline',
        paddingHorizontal: 16,
        paddingTop: 8,
        marginBottom: 16,
    },
    massiveTab: {
        fontSize: 40,
        fontWeight: '900',
        color: COLORS.greyText,
        letterSpacing: -1,
    },
    massiveTabActive: {
        color: COLORS.white,
    },
    slash: {
        fontSize: 40,
        fontWeight: '900',
        color: COLORS.purple,
        marginHorizontal: 10,
        letterSpacing: -1.5,
    },

    // MISSION TICKER (Now a floating pill)
    tickerBanner: {
        backgroundColor: COLORS.purple,
        paddingVertical: 12,
        paddingHorizontal: 18,
        marginHorizontal: 16,
        marginBottom: 24,
        borderRadius: DesignSystem.borderRadius.xl,
        alignItems: 'center',
        borderWidth: 1.5,
        borderColor: COLORS.purple,
        ...DesignSystem.shadow.sm,
    },
    tickerText: {
        color: COLORS.white,
        fontSize: 13,
        fontWeight: '600',
        letterSpacing: 0.3,
    },

    // Map Placeholder
    mapContainer: {
        marginBottom: 28,
        borderWidth: 1.5,
        borderColor: COLORS.borderColor,
        borderRadius: DesignSystem.borderRadius.large,
        overflow: 'hidden',
        ...DesignSystem.shadow.sm,
    },
    mapBackground: {
        height: 220,
        backgroundColor: COLORS.cardDark,
    },
    mapBadge: {
        position: 'absolute',
        top: 14,
        left: 14,
        backgroundColor: COLORS.white,
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: DesignSystem.borderRadius.medium,
        borderWidth: 1.5,
        borderColor: COLORS.white,
    },
    mapBadgeText: {
        color: COLORS.background,
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 1,
    },
    mapMarker: {
        position: 'absolute',
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: 'rgba(157, 78, 221, 0.2)',
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: COLORS.purple
    },
    markerInner: {
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: COLORS.purple
    },

    // Event Card
    eventCard: {
        marginBottom: 24,
        borderWidth: 1.5,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.cardDark,
        borderRadius: DesignSystem.borderRadius.large,
        overflow: 'hidden',
        ...DesignSystem.shadow.sm,
    },
    eventImage: {
        width: '100%',
        height: 200,
        borderBottomWidth: 1.5,
        borderBottomColor: COLORS.borderColor,
    },
    eventContent: {
        padding: 20
    },
    eventHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 16
    },
    eventTitle: {
        flex: 1,
        fontSize: 22,
        color: COLORS.white,
        fontWeight: '800',
        paddingRight: 10,
        lineHeight: 28,
        letterSpacing: -0.3,
    },
    distanceBadge: {
        backgroundColor: COLORS.purple,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: DesignSystem.borderRadius.medium,
        borderWidth: 1.5,
        borderColor: COLORS.purple,
        ...DesignSystem.shadow.sm,
    },
    distanceText: {
        color: COLORS.white,
        fontSize: 12,
        fontWeight: '700',
        letterSpacing: 0.5,
    },
    eventDetailsRow: {
        flexDirection: 'row',
        marginBottom: 16,
        gap: 10,
        flexWrap: 'wrap'
    },
    detailPill: {
        borderWidth: 1.5,
        borderColor: COLORS.borderColor,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: DesignSystem.borderRadius.medium,
    },
    detailText: {
        color: COLORS.lightText,
        fontSize: 12,
        fontWeight: '600',
        letterSpacing: 0.3,
    },
    eventDescription: {
        color: COLORS.lightText,
        fontSize: 15,
        lineHeight: 24,
        fontWeight: '500'
    },
    emptyStateContainer: {
        marginTop: 48,
        alignItems: 'center',
        paddingHorizontal: 24,
        paddingVertical: 36,
        backgroundColor: 'transparent'
    },
    emptyStateTitle: {
        marginTop: 18,
        fontSize: 20,
        color: COLORS.white,
        fontWeight: '800'
    },
    emptyStateText: {
        marginTop: 8,
        fontSize: 14,
        color: COLORS.lightText,
        textAlign: 'center',
        lineHeight: 20
    }
});