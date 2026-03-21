import { useEffect, useRef } from 'react';
import { View, StyleSheet, Text, Animated } from 'react-native';
// 1. IMPORT useRootNavigationState
import { Stack, useRouter, useSegments, useRootNavigationState } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';

import { AuthProvider, useAuth } from '@/app/context/AuthContext';

// ==========================================
// 1. THE BOUNCER (Handles Navigation & Loading)
// ==========================================
function RootLayoutNav() {
    const { user, isLoading } = useAuth();
    const segments = useSegments();
    const router = useRouter();

    // 2. INITIALIZE THE NAVIGATION STATE HOOK
    const navigationState = useRootNavigationState();

    const pulseAnim = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        if (isLoading) {
            Animated.loop(
                Animated.sequence([
                    Animated.timing(pulseAnim, {
                        toValue: 0.4,
                        duration: 800,
                        useNativeDriver: true,
                    }),
                    Animated.timing(pulseAnim, {
                        toValue: 1,
                        duration: 800,
                        useNativeDriver: true,
                    })
                ])
            ).start();
            return;
        }

        // 3. Stop right here if Expo Router isn't ready yet!
        if (!navigationState?.key) return;

        const inAuthGroup = segments[0] === 'login' || segments[0] === 'signup';

        // 4. THE FIX: Wrap the routing in a setTimeout.
        // This defers the navigation to the very next tick, guaranteeing
        // that the Stack has physically mounted on the screen before moving.
        setTimeout(() => {
            if (!user && !inAuthGroup) {
                router.replace('/login');
            } else if (user && inAuthGroup) {
                router.replace('/(tabs)');
            }
        }, 0); // 0 milliseconds = next available tick

    }, [user, isLoading, segments, navigationState?.key]);

    // ==========================================
    // RENDER: Stack + Conditional Loading Overlay
    // ==========================================
    return (
        <View style={{ flex: 1 }}>
            {/* ALWAYS render the Stack so Expo Router mounts it instantly! */}
            <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="login" options={{ presentation: 'fullScreenModal' }} />
                <Stack.Screen name="signup" options={{ presentation: 'fullScreenModal' }} />
                <Stack.Screen name="create" options={{ presentation: 'modal' }} />
                <Stack.Screen name="profile" options={{ presentation: 'modal' }} />
            </Stack>

            {/* Overlay the branded loading screen ON TOP of the Stack */}
            {isLoading && (
                <View style={[styles.loadingContainer, StyleSheet.absoluteFillObject]}>
                    <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />

                    <Animated.View style={{ opacity: pulseAnim, alignItems: 'center' }}>
                        <Text style={styles.logoText}>Bubble</Text>
                        <Text style={styles.logoSubtext}>YOUR INNER CIRCLE</Text>
                    </Animated.View>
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
            <RootLayoutNav />
        </AuthProvider>
    );
}

const styles = StyleSheet.create({
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: '#000',
        zIndex: 999,
    },
    logoText: {
        fontFamily: 'serif',
        fontSize: 48,
        fontWeight: 'bold',
        color: '#FFFFFF',
        letterSpacing: 2,
    },
    logoSubtext: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        letterSpacing: 4,
        marginTop: 8,
        textTransform: 'uppercase',
    }
});