import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { BubbleColors } from '@/constants/theme';

// ==========================================
// BUBBLE ELECTRIC BRAND PALETTE
// ==========================================
const COLORS = {
    background: BubbleColors.background || '#000000',
    cardDark: BubbleColors.surface || '#111111',
    purple: BubbleColors.primary || '#8B2CFF',
    white: BubbleColors.text || '#FFFFFF',
    greyText: BubbleColors.textSecondary || '#444444', 
    lightText: '#A0A0A0',
    borderColor: BubbleColors.border || '#333333',
    red: BubbleColors.danger || '#E53935'
};

export default function ProfileScreen() {
    const router = useRouter();
    const { user, signOut } = useAuth(); 

    const handleLogout = async () => {
        try {
            await signOut();
            router.replace('/login');
        } catch (error) {
            console.error("Error signing out: ", error);
        }
    };

    // Get user data from auth context
    const firstName = user?.first_name || 'BUBBLE';
    const lastName = user?.last_name || 'USER';
    const fullName = `${firstName} ${lastName}`.toUpperCase();
    const email = user?.email || 'USER@BUBBLE.COM';
    const userId = user?.user_id || 'UNKNOWN';
    const profilePictureUrl = user?.profile_picture_url || "https://i.pravatar.cc/150?img=11";

    return (
        <View style={styles.container}>
            <View style={styles.content}>

                {/* STACKED, LEFT-ALIGNED PROFILE HEADER */}
                <View style={styles.profileHeader}>
                    <Image
                        source={{ uri: profilePictureUrl }}
                        style={styles.avatar}
                    />
                    
                    <Text style={styles.name}>{fullName}</Text>
                    
                    <Text style={styles.email}>{email}</Text>
                    
                    {/* System Status Pill */}
                    <View style={styles.statusPill}>
                        <Text style={styles.statusText}>STATUS // ACTIVE</Text>
                    </View>
                </View>

                {/* Extra System Data Rows */}
                <View style={styles.dataSection}>
                    <View style={styles.dataRow}>
                        <Text style={styles.dataLabel}>USER ID</Text>
                        <Text style={styles.dataValue}>{userId.substring(0, 20)}</Text>
                    </View>
                    <View style={styles.dataRow}>
                        <Text style={styles.dataLabel}>AUTH PROVIDER</Text>
                        <Text style={styles.dataValue}>GOOGLE OAUTH</Text>
                    </View>
                    <View style={styles.dataRow}>
                        <Text style={styles.dataLabel}>ACCOUNT STATUS</Text>
                        <Text style={styles.dataValue}>VERIFIED</Text>
                    </View>
                </View>

                {/* Brutalist Logout Button */}
                <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
                    <Text style={styles.logoutText}>TERMINATE SESSION</Text>
                </TouchableOpacity>

            </View>
        </View>
    );
}

// ==========================================
// BOLD, FLAT & LEFT-ALIGNED STYLES
// ==========================================
const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background
    },
    content: {
        flex: 1,
        paddingHorizontal: 20,
        paddingTop: 40 
    },

    // -------------------------
    // PROFILE HEADER (STACKED)
    // -------------------------
    profileHeader: {
        flexDirection: 'column', // Changed from 'row' to 'column'
        alignItems: 'flex-start', // Forces everything to the left edge
        marginBottom: 40,
    },
    avatar: {
        width: 100, // Slightly larger now that it has its own line
        height: 100,
        borderRadius: 28, // Heavy Squircle
        borderWidth: 2, 
        borderColor: COLORS.purple,
        marginBottom: 20, // Pushes text down instead of right
        backgroundColor: COLORS.cardDark
    },
    name: {
        fontSize: 40, // Increased size for maximum brutalism
        fontWeight: '900',
        color: COLORS.white,
        marginBottom: 5,
        letterSpacing: -1.5,
        textTransform: 'uppercase'
    },
    email: {
        fontSize: 14,
        color: COLORS.lightText,
        fontWeight: '800',
        letterSpacing: 1.5,
        textTransform: 'uppercase',
        marginBottom: 16 // Spacing before the status pill
    },
    
    // Status Pill
    statusPill: {
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 16,
    },
    statusText: {
        color: COLORS.purple,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1.5,
    },

    // -------------------------
    // SYSTEM DATA ROWS
    // -------------------------
    dataSection: {
        borderTopWidth: 2,
        borderBottomWidth: 2,
        borderColor: COLORS.borderColor,
        paddingVertical: 20,
        marginBottom: 40,
    },
    dataRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 10,
    },
    dataLabel: {
        color: COLORS.lightText,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    dataValue: {
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '800',
        letterSpacing: 0.5,
    },

    // -------------------------
    // LOGOUT BUTTON
    // -------------------------
    logoutButton: {
        borderRadius: 30, 
        paddingVertical: 20,
        alignItems: 'center',
        borderWidth: 2, 
        borderColor: COLORS.red,
        backgroundColor: 'rgba(229, 57, 53, 0.1)', 
    },
    logoutText: {
        color: COLORS.red,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 2,
    }
});