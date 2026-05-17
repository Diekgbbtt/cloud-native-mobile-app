import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { withLayoutContext, useRouter, usePathname } from "expo-router";
import { createMaterialTopTabNavigator, MaterialTopTabBarProps } from "@react-navigation/material-top-tabs";
import { Ionicons } from "@expo/vector-icons";
import { BubbleColors, DesignSystem } from '@/constants/theme';
import { useNotifications } from '@/app/context/NotificationContext';
import { useToast } from '@/app/context/ToastContext';
import formatNotificationMessage from '@/app/notifications/notificationTypes';
import {
  clearNewsletterSnapshotCache,
  setPersistentNewsletterId,
} from '@/app/_hooks/useNewsletterSnapshots';
import EventDetailModal, { EventData } from '@/components/EventDetailModal';
import { useAuth } from '@/app/context/AuthContext';
import { authenticatedFetch } from '@/utils/apiClient';
import { getApiBaseUrl } from '@/constants/apiUrl';

const { Navigator } = createMaterialTopTabNavigator();
export const MaterialTopTabs = withLayoutContext(Navigator);

class EventModalErrorBoundary extends React.Component<
    { children: React.ReactNode; onReset: () => void },
    { hasError: boolean }
> {
    state = { hasError: false };

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch() {
        this.props.onReset();
        this.setState({ hasError: false });
    }

    render() {
        if (this.state.hasError) return null;
        return this.props.children;
    }
}

function NotificationBridge({ onEventSelect }: { onEventSelect: (event: EventData) => void }) {
    const { latestWsMessage, clearLatestMessage, latestNotification, clearLatestNotification } = useNotifications();
    const { showToast } = useToast();
    const router = useRouter();
    const pathname = usePathname();
    const { user } = useAuth();

    const authToken: string | null = (user as any)?.token ?? (user as any)?.accessToken ?? null;

    const buildOnPress = useCallback(
        (type: string, referenceId: string): (() => void) | undefined => {
            if (type === 'NEWSLETTER') {
                return () => router.navigate({
                    pathname: '/(tabs)/Newsletter',
                    params: { newsletterId: referenceId, refreshNonce: Date.now() },
                } as any);
            }
            if ((type === 'EVENT_PING' || type === 'EVENT_UPDATED' || type === 'EVENT_RSVP') && referenceId && authToken) {
                return () => {
                    void (async () => {
                        try {
                            const event: EventData = await authenticatedFetch(
                                `/event/details?event_id=${encodeURIComponent(referenceId)}`,
                                authToken,
                            );
                            onEventSelect(event);
                        } catch {
                            showToast('Could not load event details', 'error');
                        }
                    })();
                };
            }
            if (type === 'FRIEND_REQUEST') {
                return () => router.navigate('/notifications' as any);
            }
            if (type === 'CHAT_MESSAGE' && referenceId) {
                return () => router.push(`/chat/${referenceId}` as any);
            }
            return undefined;
        },
        [authToken, onEventSelect, router, showToast],
    );

    useEffect(() => {
        if (!latestWsMessage) return;
        const referenceId = typeof latestWsMessage.reference_id === 'string'
            ? latestWsMessage.reference_id.trim() : '';
        // Suppress chat toast when user is already viewing that specific chat
        if (latestWsMessage.type === 'CHAT_MESSAGE' && pathname === `/chat/${referenceId}`) {
            clearLatestMessage();
            return;
        }
        const onPress = buildOnPress(latestWsMessage.type, referenceId);
        showToast(formatNotificationMessage(latestWsMessage.type), 'notification', undefined, onPress);
        if (latestWsMessage.type === 'NEWSLETTER') {
            clearNewsletterSnapshotCache();
            if (referenceId) void setPersistentNewsletterId(referenceId);
        }
        clearLatestMessage();
    }, [latestWsMessage, showToast, clearLatestMessage, buildOnPress, pathname]);

    useEffect(() => {
        if (!latestNotification) return;
        const referenceId = typeof latestNotification.reference_id === 'string'
            ? latestNotification.reference_id.trim() : '';
        // Suppress chat toast when user is already viewing that specific chat
        if (latestNotification.type === 'CHAT_MESSAGE' && pathname === `/chat/${referenceId}`) {
            clearLatestNotification();
            return;
        }
        const onPress = buildOnPress(latestNotification.type ?? '', referenceId);
        showToast(formatNotificationMessage(latestNotification.type ?? ''), 'notification', undefined, onPress);
        if (latestNotification.type === 'NEWSLETTER') {
            clearNewsletterSnapshotCache();
            if (referenceId) void setPersistentNewsletterId(referenceId);
        }
        clearLatestNotification();
    }, [latestNotification, showToast, clearLatestNotification, buildOnPress, pathname]);

    return null;
}

const COLORS = {
    background: BubbleColors.background,
    purple: BubbleColors.primary,
    white: BubbleColors.text,
    inactiveText: BubbleColors.textGrey,
    borderColor: BubbleColors.border,
    surface: BubbleColors.surface,
};

function CustomPillTabBar({ state, descriptors, navigation }: MaterialTopTabBarProps) {
    const router = useRouter();
    const { unreadCount } = useNotifications();

    return (
        <View style={styles.tabBarContainer}>
            {/* APP HEADER: Logo + Icons */}
            <View style={styles.headerRow}>
                <Text style={styles.logoText}>bubble</Text>
                <View style={styles.headerIcons}>
                    <TouchableOpacity onPress={() => router.push('/notifications')} style={styles.iconButton}>
                        <Ionicons name="notifications" size={20} color={COLORS.white} />
                        {unreadCount > 0 && (
                            <View style={styles.badge}>
                                <Text style={styles.badgeText}>
                                    {unreadCount > 99 ? '99+' : unreadCount}
                                </Text>
                            </View>
                        )}
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => router.push('/Chats')} style={styles.iconButton}>
                        <Ionicons name="chatbubbles" size={20} color={COLORS.white} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => router.push('/profile')} style={styles.iconButton}>
                        <Ionicons name="person" size={20} color={COLORS.white} />
                    </TouchableOpacity>
                </View>
            </View>

            {/* SCROLLABLE PILL TABS */}
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.scrollContent}
            >
                {state.routes.map((route, routeIndex) => {
                    const { options } = descriptors[route.key];
                    const label = options.title !== undefined ? options.title : route.name;
                    const isFocused = state.index === routeIndex;

                    const onPress = () => {
                        const event = navigation.emit({
                            type: 'tabPress',
                            target: route.key,
                            canPreventDefault: true,
                        });
                        if (!isFocused && !event.defaultPrevented) {
                            navigation.navigate(route.name);
                        }
                    };

                    return (
                        <TouchableOpacity
                            key={route.key}
                            onPress={onPress}
                            style={[
                                styles.pillTab,
                                isFocused ? styles.pillTabActive : styles.pillTabInactive
                            ]}
                        >
                            <Text style={[
                                styles.pillTabText,
                                isFocused ? styles.pillTextActive : styles.pillTextInactive
                            ]}>
                                {label as string}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>
        </View>
    );
}

export default function TabLayout() {
    const [selectedEvent, setSelectedEvent] = useState<EventData | null>(null);
    const { user } = useAuth();
    const router = useRouter();
    const { showToast } = useToast();

    const currentUserId: string = (user as any)?.user_id ?? (user as any)?.userId ?? (user as any)?.sub ?? '';
    const currentUsername: string = (user as any)?.username ?? (user as any)?.preferred_username ?? '';
    const authToken: string | null = (user as any)?.token ?? (user as any)?.accessToken ?? null;

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }}>
            <NotificationBridge onEventSelect={setSelectedEvent} />
            <MaterialTopTabs
                tabBar={(props) => <CustomPillTabBar {...props} />}
                screenOptions={{ swipeEnabled: true }}
            >
                <MaterialTopTabs.Screen name="index" options={{ title: "Feed" }} />
                <MaterialTopTabs.Screen name="Discover" options={{ title: "Discover" }} />
                <MaterialTopTabs.Screen name="Newsletter" options={{ title: "Newsletter" }} />
                <MaterialTopTabs.Screen name="search" options={{ title: "Search" }} />
            </MaterialTopTabs>
            <EventModalErrorBoundary onReset={() => setSelectedEvent(null)}>
                <EventDetailModal
                    event={selectedEvent}
                    currentUserId={currentUserId}
                    currentUsername={currentUsername}
                    token={authToken ?? undefined}
                    isParticipating={false}
                    onClose={() => setSelectedEvent(null)}
                    onParticipantPress={(userId) => {
                        setSelectedEvent(null);
                        router.push(`/user/${userId}` as any);
                    }}
                    onAttend={async (eventId) => {
                        setSelectedEvent(null);
                        if (!authToken || !currentUserId) return;
                        try {
                            await authenticatedFetch('/event/rsvp', authToken, {
                                method: 'POST',
                                body: JSON.stringify({ user_id: currentUserId, event_id: eventId, response: 'ATTEND' }),
                            });
                            setTimeout(async () => {
                                try {
                                    const chatRes = await fetch(`${getApiBaseUrl()}/chat/group/${eventId}`, {
                                        headers: { Authorization: `Bearer ${authToken}` },
                                    });
                                    if (chatRes.ok) {
                                        const { chat_id } = await chatRes.json();
                                        showToast("You're in! Group chat is ready", 'success', 5000, () =>
                                            router.push(`/chat/${chat_id}` as any)
                                        );
                                    }
                                } catch {}
                            }, 1500);
                        } catch {}
                    }}
                    onDecline={async (eventId) => {
                        setSelectedEvent(null);
                        if (!authToken || !currentUserId) return;
                        try {
                            await authenticatedFetch('/event/rsvp', authToken, {
                                method: 'POST',
                                body: JSON.stringify({ user_id: currentUserId, event_id: eventId, response: 'DECLINE' }),
                            });
                        } catch {}
                    }}
                    onChatPress={async () => {
                        if (!selectedEvent?.event_id || !authToken) return;
                        try {
                            const chatRes = await fetch(`${getApiBaseUrl()}/chat/group/${selectedEvent.event_id}`, {
                                headers: { Authorization: `Bearer ${authToken}` },
                            });
                            if (chatRes.ok) {
                                const { chat_id } = await chatRes.json();
                                setSelectedEvent(null);
                                router.push(`/chat/${chat_id}` as any);
                            }
                        } catch {}
                    }}
                />
            </EventModalErrorBoundary>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    tabBarContainer: {
        backgroundColor: COLORS.background,
        paddingTop: Platform.OS === 'android' ? 40 : 10,
        paddingBottom: 16,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
    },
    headerRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 16,
        marginBottom: 16,
    },
    logoText: {
        color: COLORS.white,
        fontSize: 24,
        fontWeight: '900',
        letterSpacing: 1,
        fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace'
    },
    headerIcons: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    iconButton: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: COLORS.surface,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
    },
    badge: {
        position: 'absolute',
        top: -4,
        right: -4,
        minWidth: 16,
        height: 16,
        borderRadius: 8,
        backgroundColor: '#EF4444',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 3,
    },
    badgeText: {
        color: '#FFFFFF',
        fontSize: 9,
        fontWeight: '700',
        lineHeight: 12,
    },
    scrollContent: {
        paddingHorizontal: 16,
        gap: 12,
    },
    pillTab: {
        paddingVertical: 10,
        paddingHorizontal: 20,
        borderRadius: DesignSystem.borderRadius.xl,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1.5,
    },
    pillTabActive: {
        backgroundColor: COLORS.purple,
        borderColor: COLORS.purple,
        ...DesignSystem.shadow.md,
    },
    pillTabInactive: {
        backgroundColor: COLORS.surface,
        borderColor: COLORS.borderColor,
    },
    pillTabText: {
        fontSize: 14,
        fontWeight: '700',
        letterSpacing: 0.3,
    },
    pillTextActive: {
        color: COLORS.white,
    },
    pillTextInactive: {
        color: COLORS.inactiveText,
    }
});
