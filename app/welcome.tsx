import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, SafeAreaView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';

const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    lightText: '#A0A0A0',
    borderColor: '#333333',
};

export default function WelcomeScreen() {
    const { signInWithGoogle, isLoading } = useAuth();
    const router = useRouter();

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.content}>

                <View style={styles.hero}>
                    <View style={styles.iconBox}>
                        <Ionicons name="planet" size={42} color={COLORS.purple} />
                    </View>
                    <Text style={styles.title}>YOUR /</Text>
                    <Text style={styles.titleHighlight}>BUBBLE</Text>
                    <View style={styles.subtitleContainer}>
                        <Text style={styles.subtitle}>1. REAL FRIENDS ONLY.</Text>
                        <Text style={styles.subtitle}>2. ONE UPDATE A DAY.</Text>
                        <Text style={styles.subtitle}>3. NO INFINITE SCROLLING.</Text>
                    </View>
                </View>

                <View style={styles.buttonGroup}>
                    <TouchableOpacity
                        style={styles.googleButton}
                        onPress={signInWithGoogle}
                        disabled={isLoading}
                    >
                        {isLoading ? (
                            <ActivityIndicator color={COLORS.white} />
                        ) : (
                            <>
                                <Ionicons name="logo-google" size={20} color={COLORS.white} style={{ marginRight: 10 }} />
                                <Text style={styles.googleButtonText}>CONTINUE WITH GOOGLE</Text>
                            </>
                        )}
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.emailButton}
                        onPress={() => router.push('/login')}
                        disabled={isLoading}
                    >
                        <Ionicons name="mail-outline" size={20} color={COLORS.purple} style={{ marginRight: 10 }} />
                        <Text style={styles.emailButtonText}>CONTINUE WITH EMAIL</Text>
                    </TouchableOpacity>
                </View>

            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    content: {
        flex: 1,
        justifyContent: 'space-between',
        paddingHorizontal: 24,
        paddingTop: 60,
        paddingBottom: 40,
    },
    hero: {
        alignItems: 'flex-start',
        marginTop: 40,
    },
    iconBox: {
        width: 80,
        height: 80,
        borderRadius: 24,
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 40,
    },
    title: {
        fontSize: 64,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -2.5,
        lineHeight: 64,
    },
    titleHighlight: {
        fontSize: 64,
        fontWeight: '900',
        color: COLORS.purple,
        letterSpacing: -2.5,
        lineHeight: 64,
        marginBottom: 24,
    },
    subtitleContainer: {
        borderLeftWidth: 2,
        borderLeftColor: COLORS.purple,
        paddingLeft: 12,
        marginTop: 10,
        gap: 6,
    },
    subtitle: {
        fontSize: 13,
        color: COLORS.lightText,
        fontWeight: '900',
        letterSpacing: 1.5,
        lineHeight: 22,
    },
    buttonGroup: {
        gap: 16,
    },
    googleButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: COLORS.purple,
        borderRadius: 30,
        paddingVertical: 20,
        paddingHorizontal: 32,
        borderWidth: 2,
        borderColor: COLORS.purple,
        minHeight: 60,
    },
    googleButtonText: {
        fontSize: 14,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 1.5,
    },
    emailButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'transparent',
        borderRadius: 30,
        paddingVertical: 20,
        paddingHorizontal: 32,
        borderWidth: 2,
        borderColor: COLORS.purple,
        minHeight: 60,
    },
    emailButtonText: {
        fontSize: 14,
        fontWeight: '900',
        color: COLORS.purple,
        letterSpacing: 1.5,
    },
});
