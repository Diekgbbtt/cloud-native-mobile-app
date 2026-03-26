import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, SafeAreaView } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

// ==========================================
// BUBBLE ELECTRIC BRAND PALETTE
// ==========================================
const COLORS = {
    background: '#000000',
    cardDark: '#111111',       
    purple: '#8B2CFF',         
    white: '#FFFFFF',
    greyText: '#444444', 
    lightText: '#A0A0A0',
    borderColor: '#333333', 
};

export default function WelcomeScreen() {
    const router = useRouter();

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.content}>
                
                {/* LOUD, LEFT-ALIGNED HERO SECTION */}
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

                {/* HEAVY BRUTALIST CTA BUTTONS */}
                <View style={styles.buttonGroup}>
                    <TouchableOpacity
                        style={styles.buttonPrimary}
                        onPress={() => router.push('/signup')}
                    >
                        <Text style={styles.buttonPrimaryText}>CREATE ACCOUNT</Text>
                        <Ionicons name="arrow-forward" size={20} color={COLORS.background} style={{ marginLeft: 8 }} />
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={styles.buttonSecondary}
                        onPress={() => router.push('/login')}
                    >
                        <Text style={styles.buttonSecondaryText}>LOG IN</Text>
                    </TouchableOpacity>
                </View>

            </View>
        </SafeAreaView>
    );
}

// ==========================================
// BOLD, ROUNDED & LEFT-ALIGNED STYLES
// ==========================================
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
    
    // Hero Section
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
    
    // Core Values Subtitle Block
    subtitleContainer: {
        borderLeftWidth: 2,
        borderLeftColor: COLORS.purple,
        paddingLeft: 12,
        marginTop: 10,
        gap: 6, // Adds a little breathing room between the rules
    },
    subtitle: {
        fontSize: 13,
        color: COLORS.lightText,
        fontWeight: '900',
        letterSpacing: 1.5,
        lineHeight: 22,
    },

    // Bottom Button Group
    buttonGroup: {
        gap: 16,
    },

    // Primary Button (Purple)
    buttonPrimary: {
        backgroundColor: COLORS.purple,
        borderRadius: 30,
        paddingVertical: 20,
        paddingHorizontal: 32,
        alignItems: 'center',
        flexDirection: 'row',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: COLORS.purple,
    },
    buttonPrimaryText: {
        fontSize: 14,
        fontWeight: '900',
        color: COLORS.background,
        letterSpacing: 1.5,
    },

    // Secondary Button (Dark outline)
    buttonSecondary: {
        backgroundColor: COLORS.cardDark,
        borderRadius: 30,
        paddingVertical: 20,
        paddingHorizontal: 32,
        alignItems: 'center',
        flexDirection: 'row',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    buttonSecondaryText: {
        fontSize: 14,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 1.5,
    }
});

