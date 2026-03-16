import { useEffect, useRef } from 'react';
import { View, StyleSheet, Text, Animated } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';

import { AuthProvider, useAuth } from '@/app/context/AuthContext'; // Check your path!

// ==========================================
// 1. THE BOUNCER (Handles Navigation & Loading)
// ==========================================
function RootLayoutNav() {
    const { user, isLoading } = useAuth();
    const segments = useSegments();
    const router = useRouter();

    // Setup the pulsing animation value
    const pulseAnim = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        // Start the pulse animation if we are loading
        if (isLoading) {
            Animated.loop(
                Animated.sequence([
                    Animated.timing(pulseAnim, {
                        toValue: 0.4, // Fade out slightly
                        duration: 800,
                        useNativeDriver: true,
                    }),
                    Animated.timing(pulseAnim, {
                        toValue: 1, // Fade back in
                        duration: 800,
                        useNativeDriver: true,
                    })
                ])
            ).start();
            return; // Don't run routing logic while loading
        }

        const inAuthGroup = segments[0] === 'login';

        if (!user && !inAuthGroup) {
            router.replace('/login');
        } else if (user && inAuthGroup) {
            router.replace('/(tabs)');
        }
    }, [user, isLoading]);

    // ==========================================
    // BRANDED LOGO LOADING SCREEN
    // ==========================================
    if (isLoading) {
        return (
            <View style={styles.loadingContainer}>
                <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />

                {/* Animated Logo */}
                <Animated.View style={{ opacity: pulseAnim, alignItems: 'center' }}>
                    <Text style={styles.logoText}>Bubble</Text>
                    <Text style={styles.logoSubtext}>YOUR INNER CIRCLE</Text>
                </Animated.View>
            </View>
        );
    }

    return (
        <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="login" options={{ presentation: 'fullScreenModal' }} />
            <Stack.Screen name="create" options={{ presentation: 'modal' }} />
            <Stack.Screen name="profile" options={{ presentation: 'modal' }} />
        </Stack>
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
        backgroundColor: '#000'
    },
    // Logo Styles
    logoText: {
        fontFamily: 'serif', // Matches your newspaper/elegant aesthetic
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