import { useEffect, useRef, useState } from 'react';
import { View, StyleSheet, Text, Animated } from 'react-native';
import { Stack, useRouter, useSegments, useRootNavigationState } from 'expo-router';

import { AuthProvider, useAuth } from '@/app/context/AuthContext';
import { ToastProvider } from '@/app/context/ToastContext';
import { NotificationProvider } from '@/app/context/NotificationContext';
import { LocationProvider } from '@/app/context/LocationContext';

// ==========================================
// BUBBLE ELECTRIC BRAND PALETTE
// ==========================================
const COLORS = {
    background: '#000000',
    purple: '#8B2CFF',         
    white: '#FFFFFF',
    greyText: '#444444', 
    lightText: '#A0A0A0',
};

// ==========================================
// 1. THE BOOTLOADER (Handles Navigation & Delay)
// ==========================================
function RootLayoutNav() {
    const { user, isLoading } = useAuth();
    const segments = useSegments();
    const router = useRouter();
    const navigationState = useRootNavigationState();

    // 1. ARTIFICIAL BOOT DELAY STATE
    const [isBooting, setIsBooting] = useState(true);
    const pulseAnim = useRef(new Animated.Value(1)).current;

    // 2. RUN THE SYSTEM BOOT SEQUENCE
    useEffect(() => {
        // Start the harsh, flashing terminal animation
        Animated.loop(
            Animated.sequence([
                Animated.timing(pulseAnim, {
                    toValue: 0.2, // Drops low for a harsh blink
                    duration: 400, // Faster, more mechanical blink
                    useNativeDriver: true,
                }),
                Animated.timing(pulseAnim, {
                    toValue: 1,
                    duration: 400,
                    useNativeDriver: true,
                })
            ])
        ).start();

        // Force the app to show the boot screen for 2.5 seconds
        const timer = setTimeout(() => {
            setIsBooting(false);
        }, 2500);

        return () => clearTimeout(timer);
    }, []);

    // 3. THE ROUTING GUARD
    useEffect(() => {
        // Wait until Auth is done checking AND our 2.5s artificial boot is finished
        if (isLoading || isBooting || !navigationState?.key) return;

            const inWelcome = segments[0] === 'welcome';
            const inLogin = segments[0] === 'login';
            const inSignup = segments[0] === 'signup';
            const inSubscription = segments[0] === 'subscription';
            const inForgotPassword = segments[0] === 'forgot-password';
            const inCompleteProfile = segments[0] === 'complete-profile';
            const inAuthGroup = inWelcome || inLogin || inSignup || inSubscription || inForgotPassword;
            const inOnboarding = inAuthGroup || inCompleteProfile;
            const inValidAppScreen = segments[0] === '(tabs)' || [
                'profile', 'edit-profile', 'create-post', 'create-event',
                'user', 'Chats', 'manage-global-events', 'chat',
            ].includes(segments[0]);

            setTimeout(() => {
                // ========================================
                // CASE 1: Not authenticated
                // ========================================
                if (!user && !inAuthGroup) {
                    console.log('[FRONTEND] Routing: Not authenticated and not on auth screen, going to welcome');
                    router.replace('/welcome');
                    return;
                }

                // ========================================
                // CASE 2: Authenticated user on LOGIN or SIGNUP screen
                // TRAP PREVENTION: Never allow authenticated users to stay on login/signup
                // ========================================
                if (user && (inLogin || inSignup)) {
                    console.warn('[FRONTEND] Routing: ⚠️ TRAP PREVENTION - Authenticated user on auth screen, redirecting');
                    if (user.is_new_user) {
                        console.log('[FRONTEND] Routing: User is new, going to complete-profile');
                        router.replace('/complete-profile');
                    } else {
                        console.log('[FRONTEND] Routing: User is returning, going to feed');
                        router.replace('/(tabs)');
                    }
                    return;
                }

                // ========================================
                // CASE 3: Authenticated user on SUBSCRIPTION screen
                // ALLOWED: This is part of the payment onboarding flow
                // ========================================
                if (user && inSubscription) {
                    console.log('[FRONTEND] Routing: User in subscription payment flow, allowing');
                    return;
                }

                // ========================================
                // CASE 4: Authenticated user on COMPLETE-PROFILE screen
                // ========================================
                if (user && inCompleteProfile) {
                    if (user.is_new_user) {
                        console.log('[FRONTEND] Routing: User on complete-profile and is_new_user, allowing');
                        return;
                    } else {
                        console.log('[FRONTEND] Routing: User on complete-profile but already completed, going to feed');
                        router.replace('/(tabs)');
                        return;
                    }
                }

                // ========================================
                // CASE 5: Authenticated user NOT on onboarding or any valid app screen
                // ========================================
                if (user && !inOnboarding && !inValidAppScreen) {
                    if (user.is_new_user) {
                        console.log('[FRONTEND] Routing: New user not on onboarding, going to complete-profile');
                        router.replace('/complete-profile');
                    } else {
                        console.log('[FRONTEND] Routing: Returning user, going to feed');
                        router.replace('/(tabs)');
                    }
                    return;
                }
            }, 0);

    }, [user, isLoading, isBooting, segments, navigationState?.key]);

    // ==========================================
    // RENDER: Stack + Terminal Boot Overlay
    // ==========================================
    const isAppReady = !isLoading && !isBooting;

    return (
        <View style={{ flex: 1, backgroundColor: COLORS.background }}>
            {/* ALWAYS render the Stack so Expo Router mounts it instantly! */}
            <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
                <Stack.Screen name="welcome" />
                <Stack.Screen name="login" />
                <Stack.Screen name="signup" />
                <Stack.Screen name="forgot-password" />
                <Stack.Screen name="complete-profile" />
                <Stack.Screen name="subscription" />
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="Chats" options={{ headerShown: false }} />
                <Stack.Screen name="chat/[chat_id]" options={{ headerShown: false }} />
                <Stack.Screen name="user/[id]" options={{ presentation: 'modal' }} />
            </Stack>

            {/* OVERLAY: BRUTALIST BOOT SCREEN */}
            {!isAppReady && (
                <View style={[styles.bootContainer, StyleSheet.absoluteFillObject]}>
                    <View style={styles.bootContent}>
                        <Text style={styles.logoText}>YOUR /</Text>
                        <Text style={styles.logoHighlight}>BUBBLE</Text>
                        
                        <Animated.View style={{ opacity: pulseAnim, marginTop: 40, flexDirection: 'row', alignItems: 'center' }}>
                            <View style={styles.blinkingBlock} />
                            <Text style={styles.systemText}>LOADING YOUR CIRCLE...</Text>
                        </Animated.View>
                    </View>
                </View>
            )}
        </View>
    );
}

// ==========================================
// 2. THE ROOT PROVIDER
// ==========================================
export default function RootLayout() {
    return (
        <AuthProvider>
            <LocationProvider>
                <NotificationProvider>
                    <ToastProvider>
                        <RootLayoutNav />
                    </ToastProvider>
                </NotificationProvider>
            </LocationProvider>
        </AuthProvider>
    );
}

// ==========================================
// BRUTALIST STYLES
// ==========================================
const styles = StyleSheet.create({
    bootContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: COLORS.background, // Pure Pitch Black
        zIndex: 999,
    },
    bootContent: {
        alignItems: 'flex-start', // Left aligned to match the rest of the app
    },
    logoText: {
        fontSize: 56,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -2,
    },
    logoHighlight: {
        fontSize: 56,
        fontWeight: '900',
        color: COLORS.purple,
        letterSpacing: -2,
        marginTop: -10,
    },
    blinkingBlock: {
        width: 14,
        height: 14,
        backgroundColor: COLORS.purple,
        marginRight: 10,
    },
    systemText: {
        color: COLORS.lightText,
        fontSize: 12,
        letterSpacing: 2,
        fontWeight: '900',
        textTransform: 'uppercase',
    }
});