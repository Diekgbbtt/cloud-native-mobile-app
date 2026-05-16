import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { BubbleColors } from '@/constants/theme';

const COLORS = {
    background: BubbleColors.background || '#000000',
    cardDark: BubbleColors.surface || '#111111',
    purple: BubbleColors.primary || '#8B2CFF',
    white: BubbleColors.text || '#FFFFFF',
    greyText: BubbleColors.textSecondary || '#444444',
    lightText: '#A0A0A0',
    borderColor: BubbleColors.border || '#333333',
};

interface PostLockOverlayProps {
    isLocked: boolean;
    children: React.ReactNode;
    intensity?: number;
}

export default function PostLockOverlay({ isLocked, children, intensity = 80 }: PostLockOverlayProps) {
    const router = useRouter();

    if (!isLocked) {
        return <>{children}</>;
    }

    return (
        <View style={styles.container}>
            {children}
            <BlurView intensity={intensity} style={styles.blurOverlay}>
                <View style={styles.contentBox}>
                    <Ionicons name="lock-closed" size={48} color={COLORS.purple} />
                    <Text style={styles.lockTitle}>POSTS LOCKED</Text>
                    <Text style={styles.lockMessage}>
                        Capture your day to see what your friends are up to.
                    </Text>
                    <TouchableOpacity
                        style={styles.primaryButton}
                        onPress={() => router.push('/create-post')}
                    >
                        <Ionicons name="camera" size={18} color={COLORS.white} />
                        <Text style={styles.buttonText}>SHARE YOUR DAY</Text>
                    </TouchableOpacity>
                </View>
            </BlurView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        position: 'relative',
        overflow: 'hidden',
        borderRadius: 8,
    },
    blurOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 10,
    },
    contentBox: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 24,
        paddingVertical: 40,
    },
    lockTitle: {
        fontSize: 24,
        fontWeight: '900',
        color: COLORS.white,
        marginTop: 16,
        marginBottom: 12,
        letterSpacing: -0.5,
        textAlign: 'center',
    },
    lockMessage: {
        fontSize: 14,
        fontWeight: '600',
        color: COLORS.lightText,
        marginBottom: 24,
        textAlign: 'center',
        lineHeight: 20,
        letterSpacing: 0.3,
    },
    primaryButton: {
        backgroundColor: COLORS.purple,
        paddingHorizontal: 24,
        paddingVertical: 14,
        borderRadius: 20,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginTop: 16,
    },
    buttonText: {
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1,
    },
});
