import React, { useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { withLayoutContext, useRouter } from "expo-router";
import { createMaterialTopTabNavigator, MaterialTopTabBarProps } from "@react-navigation/material-top-tabs";
import { Ionicons } from "@expo/vector-icons";
import { BubbleColors, DesignSystem } from '@/constants/theme';
import { useNotifications } from '@/app/context/NotificationContext';
import { useToast } from '@/app/context/ToastContext';
import formatNotificationMessage from '@/app/notifications/notificationTypes';
import {
  clearNewsletterSnapshotCache,
  setPersistentNewsletterId,
} from '@/app/hooks/useNewsletterSnapshots';

const { Navigator } = createMaterialTopTabNavigator();
export const MaterialTopTabs = withLayoutContext(Navigator);

function NotificationBridge() {
    const { latestWsMessage, clearLatestMessage, latestNotification, clearLatestNotification } = useNotifications();
    const { showToast } = useToast();

    useEffect(() => {
        if (!latestWsMessage) return;

        showToast(formatNotificationMessage(latestWsMessage.type), 'notification');
        if (latestWsMessage.type === 'NEWSLETTER') {
            const referenceId = typeof latestWsMessage.reference_id === 'string'
                ? latestWsMessage.reference_id.trim()
                : '';
            clearNewsletterSnapshotCache();
            if (referenceId) {
                void setPersistentNewsletterId(referenceId);
            }
        }
        clearLatestMessage();
    }, [latestWsMessage, showToast, clearLatestMessage]);

    useEffect(() => {
        if (!latestNotification) return;

        showToast(formatNotificationMessage(latestNotification.type ?? ''), 'notification');
        if (latestNotification.type === 'NEWSLETTER') {
            const referenceId = typeof latestNotification.reference_id === 'string'
                ? latestNotification.reference_id.trim()
                : '';
            clearNewsletterSnapshotCache();
            if (referenceId) {
                void setPersistentNewsletterId(referenceId);
            }
        }
        clearLatestNotification();
    }, [latestNotification, showToast, clearLatestNotification]);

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

    return (
        <View style={styles.tabBarContainer}>
            {/* APP HEADER: Logo + Icons */}
            <View style={styles.headerRow}>
                <Text style={styles.logoText}>bubble</Text>
                <View style={styles.headerIcons}>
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
    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }}>
            <NotificationBridge />
            <MaterialTopTabs
                tabBar={(props) => <CustomPillTabBar {...props} />}
                screenOptions={{ swipeEnabled: true }}
            >
                {/* These map to the files inside your app/(tabs) folder */}
                <MaterialTopTabs.Screen name="index" options={{ title: "Feed" }} />
                <MaterialTopTabs.Screen name="Discover" options={{ title: "Discover" }} />
                <MaterialTopTabs.Screen name="Newsletter" options={{ title: "Newsletter" }} />
                <MaterialTopTabs.Screen name="search" options={{ title: "Search" }} />
            </MaterialTopTabs>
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
        padding: 8,
        borderRadius: DesignSystem.borderRadius.medium,
        backgroundColor: COLORS.surface,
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
