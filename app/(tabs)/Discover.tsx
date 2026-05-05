import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, RefreshControl, Image, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { useAuth } from '@/app/context/AuthContext';
import { useLocation } from '@/app/context/LocationContext';
import { BubbleColors, DesignSystem } from '@/constants/theme';
import { getApiBaseUrl } from '@/constants/apiUrl';
import EventDetailModal, { EventData } from '@/components/EventDetailModal';
import { addParticipatingEvent, getParticipatingEvents, removeParticipatingEvent } from '@/utils/participatingEventsStore';
import { clearCachedFeed, getCachedFeed, setCachedFeed } from '@/utils/feedCache';
import { normalizeDiscoverFeedItems } from '@/utils/discoverFeed';
import { PlaceAutocomplete, SelectedPlace } from '@/app/components/PlaceAutocomplete';

const COLORS = {
    background: BubbleColors.background,
    cardDark: BubbleColors.surface,
    purple: BubbleColors.primary,
    white: BubbleColors.text,
    greyText: BubbleColors.textSecondary,
    lightText: BubbleColors.textSecondary,
    borderColor: BubbleColors.border,
};

const API_BASE_URL = getApiBaseUrl();
const DEFAULT_EVENT_IMAGE = 'https://images.unsplash.com/photo-1511578314322-379afb476865?w=800&auto=format&fit=crop';

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

type DiscoverEvent = EventData & {
    distance_label?: string;
    radius_km?: number;
    radius_label?: string;
    cover_image_url?: string | null;
    created_by_username?: string;
    place?: EventData['place'];
};

// ==========================================
// EVENT CARD
// ==========================================
const EventCard = ({
    event,
    onPress,
}: {
    event: DiscoverEvent;
    onPress: () => void;
}) => (
    <TouchableOpacity activeOpacity={0.78} onPress={onPress} style={styles.eventCardWrapper}>
        <View style={styles.eventCard}>
            <Image
                source={{ uri: event.cover_image_url || DEFAULT_EVENT_IMAGE }}
                style={styles.eventImage}
            />
            <View style={styles.eventContent}>
                <View style={styles.eventHeaderRow}>
                    <Text style={styles.eventTitle} numberOfLines={2}>{event.title}</Text>
                    {!!event.distance_label && (
                        <View style={styles.distanceBadge}>
                            <Text style={styles.distanceText}>{event.distance_label}</Text>
                        </View>
                    )}
                </View>
                <View style={styles.eventDetailsRow}>
                    <View style={styles.detailPill}>
                        <Text style={styles.detailText}>
                            {new Date(event.start_time).toLocaleTimeString('en-US', {
                                hour: 'numeric',
                                minute: '2-digit',
                            })}
                        </Text>
                    </View>
                    <View style={styles.detailPill}>
                        <Text style={styles.detailText}>
                            {new Date(event.start_time).toLocaleDateString('en-US', {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric',
                            }).toUpperCase()}
                        </Text>
                    </View>
                </View>
                <Text style={styles.eventDescription}>
                    {event.description ||
                        `Hosted by ${event.created_by_username || 'a creator'}${event.place?.name ? ` at ${event.place.name}` : ''}`}
                </Text>
            </View>
        </View>
    </TouchableOpacity>
);

// ==========================================
// MAIN DISCOVER SCREEN
// ==========================================
export default function Discover() {
    const router = useRouter();
    const { user } = useAuth();
    const { coords } = useLocation();

    const [activeTab, setActiveTab] = useState<'local' | 'global'>('local');
    const [localEvents, setLocalEvents] = useState<DiscoverEvent[]>([]);
    const [globalEvents, setGlobalEvents] = useState<DiscoverEvent[]>([]);
    const [loading, setLoading] = useState(true);
    // null = still checking, true/false = resolved
    const [locationGranted, setLocationGranted] = useState<boolean | null>(null);
    const [selectedEvent, setSelectedEvent] = useState<DiscoverEvent | null>(null);
    const [accountType, setAccountType] = useState<string | null>(null);
    const [discoveryRadius, setDiscoveryRadius] = useState(20);

    // Search state
    const [searchPlace, setSearchPlace] = useState<SelectedPlace | null>(null);
    const [searchLocalEvents, setSearchLocalEvents] = useState<DiscoverEvent[]>([]);
    const [searchGlobalEvents, setSearchGlobalEvents] = useState<DiscoverEvent[]>([]);
    const [searchLoading, setSearchLoading] = useState(false);
    const [searchKey, setSearchKey] = useState(0);
    const [localOffset, setLocalOffset] = useState(0);
    const [globalOffset, setGlobalOffset] = useState(0);
    const [hasMoreLocal, setHasMoreLocal] = useState(true);
    const [hasMoreGlobal, setHasMoreGlobal] = useState(true);

    const [searchLocalOffset, setSearchLocalOffset] = useState(0);
    const [searchGlobalOffset, setSearchGlobalOffset] = useState(0);
    const [hasMoreSearchLocal, setHasMoreSearchLocal] = useState(true);
    const [hasMoreSearchGlobal, setHasMoreSearchGlobal] = useState(true);

    const [refreshing, setRefreshing] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);

    const limit = 50;

    const canCreateEvent = accountType === 'BUSINESS' || accountType === 'INFLUENCER';
    const currentUserId = user?.user_id;

    // Fetch account type + discovery radius once
    useEffect(() => {
        if (!user?.user_id || !user?.token) return;
        fetch(`${API_BASE_URL}/user/profile?user_id=${user.user_id}`, {
            headers: { Authorization: `Bearer ${user.token}` },
        })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (data) {
                    setAccountType(data.account_type ?? 'NORMAL');
                    setDiscoveryRadius(Number(data.event_discovery_radius_km) || 20);
                }
            })
            .catch(() => {});
    }, [user?.user_id]);

    // On every focus: re-check location permission then load events
    
    const fetchFeeds = async (lat: number, lon: number, offset: number, isSearch: boolean, bypassCache: boolean) => {
        if (!user?.user_id || !user?.token) return { local: [], global: [] };

        const participatingEventIds = currentUserId
            ? getParticipatingEvents(currentUserId).map((event) => event.event_id)
            : [];

        try {
            const fetchType = async (type: 'around' | 'beyond') => {
                if (offset === 0 && !isSearch && !bypassCache) {
                    const cached = await getCachedFeed<DiscoverEvent[]>(type, lat, lon);
                    if (cached) return normalizeDiscoverFeedItems(cached, participatingEventIds) as DiscoverEvent[];
                }

                const res = await fetch(
                    `${API_BASE_URL}/feed/${type}?user_id=${encodeURIComponent(user.user_id)}&lat=${lat}&lon=${lon}&offset=${offset}&limit=${limit}`,
                    { headers: { Authorization: `Bearer ${user.token}` } }
                );
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                const items = normalizeDiscoverFeedItems(data, participatingEventIds) as DiscoverEvent[];
                if (offset === 0 && !isSearch) {
                    await setCachedFeed(type, lat, lon, items);
                }
                return items;
            };

            const [local, global] = await Promise.all([
                fetchType('around'),
                fetchType('beyond')
            ]);
            return { local, global };
        } catch (err) {
            console.error('[DISCOVER FEEDS ERROR]', err);
            return { local: [], global: [] };
        }
    };

    useFocusEffect(
        useCallback(() => {
            const checkLocationAndLoad = async () => {
                try {
                    const { status } = await Location.getForegroundPermissionsAsync();
                    const granted = status === 'granted';
                    setLocationGranted(granted);

                    if (!granted || !user?.user_id || !user?.token || !coords) {
                        setLoading(false);
                        return;
                    }

                    setLoading(true);
                    const { local, global } = await fetchFeeds(coords.lat, coords.lon, 0, false, false);
                    setLocalEvents(local);
                    setGlobalEvents(global);
                    setLocalOffset(local.length);
                    setGlobalOffset(global.length);
                    setHasMoreLocal(local.length === limit);
                    setHasMoreGlobal(global.length === limit);
                } catch (err) {
                    console.error('[DISCOVER]', err);
                } finally {
                    setLoading(false);
                }
            };
            void checkLocationAndLoad();
        }, [user?.user_id, user?.token, coords?.lat, coords?.lon, currentUserId])
    );


    const isSelectedParticipating =
        !!selectedEvent && !!currentUserId
            ? getParticipatingEvents(currentUserId).some((e) => e.event_id === selectedEvent.event_id)
            : false;

    const handleAttend = async (eventId: string) => {
        if (!currentUserId || !user?.token) return;
        const event =
            localEvents.find((e) => e.event_id === eventId) ??
            globalEvents.find((e) => e.event_id === eventId) ??
            searchLocalEvents.find((e) => e.event_id === eventId) ??
            searchGlobalEvents.find((e) => e.event_id === eventId) ??
            selectedEvent;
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
        setLocalEvents((prev) => prev.filter((e) => e.event_id !== eventId));
        setGlobalEvents((prev) => prev.filter((e) => e.event_id !== eventId));
        setSearchLocalEvents((prev) => prev.filter((e) => e.event_id !== eventId));
        setSearchGlobalEvents((prev) => prev.filter((e) => e.event_id !== eventId));
        removeParticipatingEvent(currentUserId, eventId);
        try {
            await fetch(`${API_BASE_URL}/event/rsvp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
                body: JSON.stringify({ user_id: currentUserId, event_id: eventId, response: 'DECLINE' }),
            });
        } catch {}
    };

    
    const handlePlaceSelect = async (place: SelectedPlace) => {
        if (!user?.user_id || !user?.token) return;
        setSearchPlace(place);
        setSearchLoading(true);
        try {
            const { local, global } = await fetchFeeds(place.lat, place.lon, 0, true, false);
            setSearchLocalEvents(local);
            setSearchGlobalEvents(global);
            setSearchLocalOffset(local.length);
            setSearchGlobalOffset(global.length);
            setHasMoreSearchLocal(local.length === limit);
            setHasMoreSearchGlobal(global.length === limit);

            if (coords) {
                const dist = haversineKm(coords.lat, coords.lon, place.lat, place.lon);
                setActiveTab(dist <= discoveryRadius ? 'local' : 'global');
            }
        } catch (err) {
            console.error('[DISCOVER SEARCH]', err);
            setSearchLocalEvents([]);
            setSearchGlobalEvents([]);
        } finally {
            setSearchLoading(false);
        }
    };


    
    const handleClearSearch = () => {
        setSearchPlace(null);
        setSearchLocalEvents([]);
        setSearchGlobalEvents([]);
        setSearchLocalOffset(0);
        setSearchGlobalOffset(0);
        setSearchKey((k) => k + 1);
    };



    const handleRefresh = async () => {
        if (!user?.user_id || !user?.token || !locationGranted) return;
        
        let fetchLat = searchPlace ? searchPlace.lat : coords?.lat;
        let fetchLon = searchPlace ? searchPlace.lon : coords?.lon;

        if (!fetchLat || !fetchLon) return;

        setRefreshing(true);
        try {
            if (!searchPlace) {
                await Promise.all([
                    clearCachedFeed('around', fetchLat, fetchLon),
                    clearCachedFeed('beyond', fetchLat, fetchLon),
                ]);
            }

            const { local, global } = await fetchFeeds(fetchLat, fetchLon, 0, !!searchPlace, true);
            if (searchPlace) {
                setSearchLocalEvents(local);
                setSearchGlobalEvents(global);
                setSearchLocalOffset(local.length);
                setSearchGlobalOffset(global.length);
                setHasMoreSearchLocal(local.length === limit);
                setHasMoreSearchGlobal(global.length === limit);
            } else {
                setLocalEvents(local);
                setGlobalEvents(global);
                setLocalOffset(local.length);
                setGlobalOffset(global.length);
                setHasMoreLocal(local.length === limit);
                setHasMoreGlobal(global.length === limit);
            }
        } catch (e) {
            console.error('[REFRESH ERROR]', e);
        } finally {
            setRefreshing(false);
        }
    };

    const handleLoadMore = async () => {
        if (loadingMore) return;
        
        const isSearch = !!searchPlace;
        const isLocal = activeTab === 'local';
        let hasMore = isSearch ? (isLocal ? hasMoreSearchLocal : hasMoreSearchGlobal) : (isLocal ? hasMoreLocal : hasMoreGlobal);
        if (!hasMore) return;
        
        let fetchLat = searchPlace ? searchPlace.lat : coords?.lat;
        let fetchLon = searchPlace ? searchPlace.lon : coords?.lon;

        if (!user?.user_id || !user?.token || !fetchLat || !fetchLon) return;

        setLoadingMore(true);
        try {
            const type = isLocal ? 'around' : 'beyond';
            const offset = isSearch ? (isLocal ? searchLocalOffset : searchGlobalOffset) : (isLocal ? localOffset : globalOffset);

            const res = await fetch(
                `${API_BASE_URL}/feed/${type}?user_id=${encodeURIComponent(user.user_id)}&lat=${fetchLat}&lon=${fetchLon}&offset=${offset}&limit=${limit}`,
                { headers: { Authorization: `Bearer ${user.token}` } }
            );

            if (res.ok) {
                const data = await res.json();
                const participatingEventIds = currentUserId
                    ? getParticipatingEvents(currentUserId).map((event) => event.event_id)
                    : [];
                const items = normalizeDiscoverFeedItems(data, participatingEventIds) as DiscoverEvent[];

                if (isSearch) {
                    if (isLocal) {
                        setSearchLocalEvents(prev => [...prev, ...items]);
                        setSearchLocalOffset(prev => prev + items.length);
                        setHasMoreSearchLocal(items.length === limit);
                    } else {
                        setSearchGlobalEvents(prev => [...prev, ...items]);
                        setSearchGlobalOffset(prev => prev + items.length);
                        setHasMoreSearchGlobal(items.length === limit);
                    }
                } else {
                    if (isLocal) {
                        setLocalEvents(prev => [...prev, ...items]);
                        setLocalOffset(prev => prev + items.length);
                        setHasMoreLocal(items.length === limit);
                    } else {
                        setGlobalEvents(prev => [...prev, ...items]);
                        setGlobalOffset(prev => prev + items.length);
                        setHasMoreGlobal(items.length === limit);
                    }
                }
            }
        } catch (e) {
            console.error('[LOAD MORE ERROR]', e);
        } finally {
            setLoadingMore(false);
        }
    };

    return (

        <View style={styles.container}>

            {/* LOUD TYPOGRAPHIC HEADER */}
            <View style={styles.loudHeader}>
                <TouchableOpacity onPress={() => setActiveTab('local')}>
                    <Text style={[styles.massiveTab, activeTab === 'local' && styles.massiveTabActive]}>
                        AROUND
                    </Text>
                </TouchableOpacity>

                <Text style={styles.slash}>/</Text>

                <TouchableOpacity onPress={() => setActiveTab('global')}>
                    <Text style={[styles.massiveTab, activeTab === 'global' && styles.massiveTabActive]}>
                        BEYOND
                    </Text>
                </TouchableOpacity>
            </View>

            {/* Search bar */}
            <View style={styles.searchBarWrapper}>
                <PlaceAutocomplete key={searchKey} onSelect={handlePlaceSelect} />
            </View>

            {/* Search-active banner */}
            {searchPlace && (
                <View style={[styles.tickerBanner, styles.searchActiveBanner]}>
                    <Text style={[styles.tickerText, { flex: 1 }]} numberOfLines={1}>
                        {searchPlace.name || searchPlace.formatted_address}
                    </Text>
                    <TouchableOpacity onPress={handleClearSearch} style={styles.clearSearchBtn}>
                        <Ionicons name="close-circle" size={18} color={COLORS.white} />
                    </TouchableOpacity>
                </View>
            )}

            
            {(() => {
                if (locationGranted === null || loading || searchLoading) {
                    return (
                        <View style={styles.loadingContainer}>
                            <ActivityIndicator size="large" color={COLORS.purple} />
                        </View>
                    );
                }
                if (!locationGranted) {
                    return (
                        <View style={styles.blockWrapper}>
                            <View style={[styles.infoCard, { padding: 28, alignItems: 'center' }]}>
                                <Ionicons name="location-outline" size={36} color={COLORS.purple} style={{ marginBottom: 12 }} />
                                <Text style={styles.emptyTitle}>LOCATION ACCESS REQUIRED</Text>
                                <Text style={styles.emptySubtitle}>ALLOW LOCATION ACCESS ON YOUR DEVICE TO DISCOVER EVENTS IN YOUR AREA.</Text>
                            </View>
                        </View>
                    );
                }

                const data = searchPlace !== null
                    ? (activeTab === 'local' ? searchLocalEvents : searchGlobalEvents)
                    : (activeTab === 'local' ? localEvents : globalEvents);

                return (
                    <FlatList
                        data={data}
                        keyExtractor={(item) => item.event_id}
                        contentContainerStyle={styles.scrollContent}
                        showsVerticalScrollIndicator={false}
                        renderItem={({ item }) => (
                            <EventCard event={item} onPress={() => setSelectedEvent(item)} />
                        )}
                        onEndReached={handleLoadMore}
                        onEndReachedThreshold={0.5}
                        ListEmptyComponent={() => {
                            const isLocal = activeTab === 'local';
                            return (
                                <View style={styles.blockWrapper}>
                                    <View style={[styles.infoCard, { padding: 28, alignItems: 'center' }]}>
                                        <Ionicons name="calendar-outline" size={36} color={COLORS.purple} style={{ marginBottom: 12 }} />
                                        <Text style={styles.emptyTitle}>
                                            {isLocal ? 'NO EVENTS IN YOUR LOCAL AREA' : 'NO EVENTS IN THE GLOBAL AREA'}
                                        </Text>
                                        <Text style={[styles.emptySubtitle, canCreateEvent ? { marginBottom: 20 } : {}]}>
                                            {isLocal
                                                ? 'No upcoming events near you right now. Check back later.'
                                                : 'No upcoming events outside your local area right now. Check back later.'}
                                        </Text>
                                        {canCreateEvent && (
                                            <TouchableOpacity style={styles.createButton} onPress={() => router.push('/create-event')}>
                                                <Text style={styles.createButtonText}>CREATE EVENT</Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                </View>
                            );
                        }}
                        ListFooterComponent={loadingMore ? <ActivityIndicator size="small" color={COLORS.purple} style={{ marginVertical: 20 }} /> : null}
                        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={COLORS.purple} />}
                    />
                );
            })()}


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
// STYLES
// ==========================================
const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingBottom: 120,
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

    // SEARCH BAR
    searchBarWrapper: {
        paddingHorizontal: 16,
        marginBottom: 12,
    },

    // TICKER PILL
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
        flexDirection: 'row',
        ...DesignSystem.shadow.sm,
    },
    searchActiveBanner: {
        backgroundColor: COLORS.cardDark,
        borderColor: COLORS.purple,
    },
    tickerText: {
        color: COLORS.white,
        fontSize: 13,
        fontWeight: '600',
        letterSpacing: 0.3,
        textAlign: 'center',
        flex: 1,
    },
    clearSearchBtn: {
        marginLeft: 8,
    },

    // BLOCK WRAPPER (mirrors Feed's blockWrapper)
    blockWrapper: {
        marginBottom: 30,
    },

    // INFO / EMPTY-STATE CARD (mirrors Feed's darkCard)
    infoCard: {
        borderRadius: 24,
        backgroundColor: COLORS.cardDark,
        overflow: 'hidden',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },

    // EMPTY STATE TEXT (mirrors Feed's inlineLockTitle / inlineLockSubtitle)
    emptyTitle: {
        fontSize: 24,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -0.5,
        textAlign: 'center',
    },
    emptySubtitle: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1,
        textAlign: 'center',
        lineHeight: 18,
        marginTop: 10,
    },

    // CREATE BUTTON (mirrors Feed's inlineUnlockButton / inlineUnlockText)
    createButton: {
        backgroundColor: COLORS.purple,
        paddingVertical: 14,
        paddingHorizontal: 20,
        borderRadius: 20,
        width: '100%',
        alignItems: 'center',
    },
    createButtonText: {
        color: COLORS.background,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
    },

    // EVENT CARD
    eventCardWrapper: {
        marginBottom: 24,
    },
    eventCard: {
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
        padding: 20,
    },
    eventHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 16,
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
        flexWrap: 'wrap',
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
        fontWeight: '500',
    },
});
