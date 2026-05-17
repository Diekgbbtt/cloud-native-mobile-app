import { useCallback, useEffect, useState } from 'react';
import {
    View, Text, FlatList, RefreshControl, Image, StyleSheet,
    TouchableOpacity, ActivityIndicator, useWindowDimensions, Linking, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { useAuth } from '@/app/context/AuthContext';
import { useLocation } from '@/app/context/LocationContext';
import { BubbleColors, DesignSystem } from '@/constants/theme';
import { authenticatedFetch } from '@/utils/apiClient';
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
    const { width: screenWidth } = useWindowDimensions();
    const tabFontSize = screenWidth < 380 ? 30 : screenWidth < 410 ? 34 : 38;

    const [activeTab, setActiveTab] = useState<'local' | 'global'>('local');
    const [localEvents, setLocalEvents] = useState<DiscoverEvent[]>([]);
    const [globalEvents, setGlobalEvents] = useState<DiscoverEvent[]>([]);
    const [loading, setLoading] = useState(true);
    const [locationGranted, setLocationGranted] = useState<boolean | null>(null);
    const [selectedEvent, setSelectedEvent] = useState<DiscoverEvent | null>(null);
    const [accountType, setAccountType] = useState<string | null>(null);
    const [discoveryRadius, setDiscoveryRadius] = useState(20);

    // Search state
    const [searchPlace, setSearchPlace] = useState<SelectedPlace | null>(null);
    const [searchLocalEvents, setSearchLocalEvents] = useState<DiscoverEvent[]>([]);
    const [searchGlobalEvents, setSearchGlobalEvents] = useState<DiscoverEvent[]>([]);
    const [searchLoading, setSearchLoading] = useState(false);
    const [searchExpanded, setSearchExpanded] = useState(false);

    // Pagination state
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
        authenticatedFetch(`/user/profile?user_id=${user.user_id}`, user.token)
            .then((data) => {
                setAccountType(data.account_type ?? 'NORMAL');
                setDiscoveryRadius(Number(data.event_discovery_radius_km) || 20);
            })
            .catch(() => {});
    }, [user?.user_id]);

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

                const data = await authenticatedFetch(
                    `/feed/${type}?user_id=${encodeURIComponent(user.user_id)}&lat=${lat}&lon=${lon}&offset=${offset}&limit=${limit}`,
                    user.token,
                );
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

            return () => {
                setSearchPlace(null);
                setSearchLocalEvents([]);
                setSearchGlobalEvents([]);
                setSearchExpanded(false);
            };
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
            await authenticatedFetch('/event/rsvp', user.token, {
                method: 'POST',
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
            await authenticatedFetch('/event/rsvp', user.token, {
                method: 'POST',
                body: JSON.stringify({ user_id: currentUserId, event_id: eventId, response: 'DECLINE' }),
            });
        } catch {}
    };

    const handleOpenChat = () => {
        const chatId = selectedEvent?.chat_id;
        if (!chatId) {
            console.warn('Missing chat_id! Cannot route to chat.');
            Alert.alert('Error', 'Chat is still initializing. Please try again in a moment.');
            return;
        }
        setSelectedEvent(null);
        router.push(`/chat/${chatId}` as any);
    };

    const handlePlaceSelect = async (place: SelectedPlace) => {
        if (!user?.user_id || !user?.token) return;
        setSearchPlace(place);
        setSearchLoading(true);
        try {
            const participatingEventIds = currentUserId
                ? getParticipatingEvents(currentUserId).map((e) => e.event_id)
                : [];

            // Only fetch /feed/around at the searched location.
            // /feed/beyond returns events OUTSIDE the area — merging it would show
            // everything globally, not just the searched place.
            const data = await authenticatedFetch(
                `/feed/around?user_id=${encodeURIComponent(user.user_id)}&lat=${place.lat}&lon=${place.lon}&offset=0&limit=${limit}`,
                user.token,
            );
            let areaEvents = normalizeDiscoverFeedItems(data, participatingEventIds) as DiscoverEvent[];

            // Recalculate distances from the USER's actual position, not the searched location.
            // The backend distance was computed from place.lat/lon — we override it here.
            if (coords) {
                const userLat = coords.lat;
                const userLon = coords.lon;
                areaEvents = areaEvents.map((e) => {
                    const rawLat = (e as any).location_lat;
                    const rawLon = (e as any).location_lon;
                    const eLat = typeof rawLat === 'number' ? rawLat : parseFloat(String(rawLat));
                    const eLon = typeof rawLon === 'number' ? rawLon : parseFloat(String(rawLon));
                    if (!isNaN(eLat) && !isNaN(eLon)) {
                        const userDist = haversineKm(userLat, userLon, eLat, eLon);
                        return { ...e, distance_km: userDist, distance_label: `${userDist.toFixed(1)} km` };
                    }
                    return e;
                });
            }

            // Route to the correct tab: AROUND if the searched place is within the
            // user's local radius, BEYOND if it's farther.
            if (coords) {
                const distToPlace = haversineKm(coords.lat, coords.lon, place.lat, place.lon);
                if (distToPlace <= discoveryRadius) {
                    setSearchLocalEvents(areaEvents);
                    setSearchGlobalEvents([]);
                    setActiveTab('local');
                } else {
                    setSearchLocalEvents([]);
                    setSearchGlobalEvents(areaEvents);
                    setActiveTab('global');
                }
            } else {
                setSearchLocalEvents(areaEvents);
                setSearchGlobalEvents([]);
                setActiveTab('local');
            }
            setHasMoreSearchLocal(false);
            setHasMoreSearchGlobal(false);
        } catch (err) {
            console.error('[DISCOVER SEARCH]', err);
            setSearchLocalEvents([]);
            setSearchGlobalEvents([]);
        } finally {
            setSearchLoading(false);
            setSearchExpanded(false);
        }
    };

    const handleClearSearch = () => {
        setSearchPlace(null);
        setSearchLocalEvents([]);
        setSearchGlobalEvents([]);
        setSearchLocalOffset(0);
        setSearchGlobalOffset(0);
        setHasMoreSearchLocal(true);
        setHasMoreSearchGlobal(true);
        setSearchExpanded(false);
    };

    const handleRefresh = async () => {
        if (!user?.user_id || !user?.token || !locationGranted) return;
        setRefreshing(true);
        try {
            if (searchPlace) {
                // Refresh search results using the same logic as handlePlaceSelect:
                // only /feed/around at the searched location, distances from the user.
                const participatingEventIds = currentUserId
                    ? getParticipatingEvents(currentUserId).map((e) => e.event_id)
                    : [];
                const data = await authenticatedFetch(
                    `/feed/around?user_id=${encodeURIComponent(user.user_id)}&lat=${searchPlace.lat}&lon=${searchPlace.lon}&offset=0&limit=${limit}`,
                    user.token,
                );
                let areaEvents = normalizeDiscoverFeedItems(data, participatingEventIds) as DiscoverEvent[];
                if (coords) {
                    const userLat = coords.lat;
                    const userLon = coords.lon;
                    areaEvents = areaEvents.map((e) => {
                        const rawLat = (e as any).location_lat;
                        const rawLon = (e as any).location_lon;
                        const eLat = typeof rawLat === 'number' ? rawLat : parseFloat(String(rawLat));
                        const eLon = typeof rawLon === 'number' ? rawLon : parseFloat(String(rawLon));
                        if (!isNaN(eLat) && !isNaN(eLon)) {
                            const userDist = haversineKm(userLat, userLon, eLat, eLon);
                            return { ...e, distance_km: userDist, distance_label: `${userDist.toFixed(1)} km` };
                        }
                        return e;
                    });
                }
                // Update whichever tab currently holds the search results
                if (activeTab === 'local') {
                    setSearchLocalEvents(areaEvents);
                } else {
                    setSearchGlobalEvents(areaEvents);
                }
                setHasMoreSearchLocal(false);
                setHasMoreSearchGlobal(false);
            } else {
                // Normal refresh: clear cache and re-fetch base events from user's location
                if (!coords) return;
                await Promise.all([
                    clearCachedFeed('around', coords.lat, coords.lon),
                    clearCachedFeed('beyond', coords.lat, coords.lon),
                ]);
                const { local, global } = await fetchFeeds(coords.lat, coords.lon, 0, false, true);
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
        const hasMore = isSearch
            ? (isLocal ? hasMoreSearchLocal : hasMoreSearchGlobal)
            : (isLocal ? hasMoreLocal : hasMoreGlobal);
        if (!hasMore) return;

        const fetchLat = searchPlace ? searchPlace.lat : coords?.lat;
        const fetchLon = searchPlace ? searchPlace.lon : coords?.lon;

        if (!user?.user_id || !user?.token || !fetchLat || !fetchLon) return;

        setLoadingMore(true);
        try {
            const type = isLocal ? 'around' : 'beyond';
            const offset = isSearch
                ? (isLocal ? searchLocalOffset : searchGlobalOffset)
                : (isLocal ? localOffset : globalOffset);

            const data = await authenticatedFetch(
                `/feed/${type}?user_id=${encodeURIComponent(user.user_id)}&lat=${fetchLat}&lon=${fetchLon}&offset=${offset}&limit=${limit}`,
                user.token,
            );

            {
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

            {/* HEADER + SEARCH BUBBLE */}
            <View style={styles.loudHeader}>
                <TouchableOpacity
                    onPress={() => setActiveTab('local')}
                    disabled={searchPlace !== null && activeTab !== 'local'}
                    style={searchPlace !== null && activeTab !== 'local' ? styles.tabDisabled : undefined}
                >
                    <Text style={[styles.massiveTab, activeTab === 'local' && styles.massiveTabActive, { fontSize: tabFontSize }]}>
                        AROUND
                    </Text>
                </TouchableOpacity>

                <Text style={[styles.slash, { fontSize: tabFontSize }]}>/</Text>

                <TouchableOpacity
                    onPress={() => setActiveTab('global')}
                    disabled={searchPlace !== null && activeTab !== 'global'}
                    style={searchPlace !== null && activeTab !== 'global' ? styles.tabDisabled : undefined}
                >
                    <Text style={[styles.massiveTab, activeTab === 'global' && styles.massiveTabActive, { fontSize: tabFontSize }]}>
                        BEYOND
                    </Text>
                </TouchableOpacity>

                <View style={{ flex: 1 }} />

                {!searchExpanded && (
                    <TouchableOpacity
                        onPress={searchPlace !== null ? handleClearSearch : () => setSearchExpanded(true)}
                        style={[styles.searchBubble, searchPlace !== null && styles.searchBubbleActive]}
                        activeOpacity={0.7}
                    >
                        <Ionicons
                            name={searchPlace !== null ? 'close' : 'search'}
                            size={18}
                            color={COLORS.white}
                        />
                    </TouchableOpacity>
                )}
            </View>

            {/* Search bar — shown only when expanded */}
            {searchExpanded && (
                <View style={styles.searchBarWrapper}>
                    <PlaceAutocomplete onSelect={handlePlaceSelect} onClear={handleClearSearch} />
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
                                <TouchableOpacity
                                    style={{ marginTop: 20, backgroundColor: COLORS.purple, borderRadius: 30, paddingVertical: 14, paddingHorizontal: 30 }}
                                    onPress={async () => {
                                        const { status } = await Location.requestForegroundPermissionsAsync();
                                        if (status === 'granted') {
                                            setLocationGranted(true);
                                        } else {
                                            Linking.openSettings();
                                        }
                                    }}
                                >
                                    <Text style={{ color: COLORS.white, fontWeight: '900', letterSpacing: 1.5, fontSize: 13 }}>ENABLE LOCATION</Text>
                                </TouchableOpacity>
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
                            <EventCard
                                event={item}
                                onPress={async () => {
                                    setSearchExpanded(false);
                                    if (!user?.token) {
                                        setSelectedEvent(item);
                                        return;
                                    }
                                    try {
                                        const eventData = await authenticatedFetch(
                                            `/event/details?event_id=${encodeURIComponent(item.event_id)}`,
                                            user.token,
                                        );
                                        setSelectedEvent({
                                            ...item,
                                            ...eventData,
                                            // Preserve original names and UI fields that may not be in the backend response
                                            created_by_username: eventData?.created_by_username || item.created_by_username,
                                            distance_label: item.distance_label,
                                            radius_label: item.radius_label,
                                        });
                                    } catch {
                                        setSelectedEvent(item);
                                    }
                                }}
                            />
                        )}
                        onScrollBeginDrag={() => setSearchExpanded(false)}
                        onEndReached={handleLoadMore}
                        onEndReachedThreshold={0.5}
                        ListEmptyComponent={() => {
                            const isLocal = activeTab === 'local';
                            if (searchPlace !== null) {
                                return (
                                    <View style={styles.blockWrapper}>
                                        <View style={styles.infoCardCentered}>
                                            <Ionicons name="search-outline" size={36} color={COLORS.purple} style={styles.emptyIcon} />
                                            <Text style={styles.emptyTitle}>NO EVENTS FOUND</Text>
                                            <Text style={styles.emptySubtitle}>
                                                No events found near this location.
                                            </Text>
                                        </View>
                                    </View>
                                );
                            }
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
                onChatPress={handleOpenChat}
                onParticipantPress={(uid) => { setSelectedEvent(null); router.push(`/user/${uid}`); }}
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
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 8,
        marginBottom: 8,
    },
    tabDisabled: {
        opacity: 0.25,
    },
    infoCardCentered: {
        borderRadius: 24,
        backgroundColor: COLORS.cardDark,
        overflow: 'hidden',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        padding: 28,
        alignItems: 'center',
    },
    emptyIcon: {
        marginBottom: 12,
    },
    massiveTab: {
        fontSize: 38,
        fontWeight: '900',
        color: COLORS.greyText,
        letterSpacing: -1,
    },
    massiveTabActive: {
        color: COLORS.white,
    },
    slash: {
        fontSize: 38,
        fontWeight: '900',
        color: COLORS.purple,
        marginHorizontal: 10,
        letterSpacing: -1.5,
    },
    searchBubble: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: COLORS.cardDark,
        borderWidth: 1.5,
        borderColor: COLORS.borderColor,
        alignItems: 'center',
        justifyContent: 'center',
    },
    searchBubbleActive: {
        backgroundColor: COLORS.purple,
        borderColor: COLORS.purple,
    },
    searchBarWrapper: {
        paddingHorizontal: 16,
        marginBottom: 12,
    },

    // BLOCK WRAPPER
    blockWrapper: {
        marginBottom: 30,
    },

    // INFO / EMPTY-STATE CARD
    infoCard: {
        borderRadius: 24,
        backgroundColor: COLORS.cardDark,
        overflow: 'hidden',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },

    // EMPTY STATE TEXT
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

    // CREATE BUTTON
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
