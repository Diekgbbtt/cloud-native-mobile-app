import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, SafeAreaView, ScrollView, Alert } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/app/context/AuthContext';
import { authenticatedFetch } from '@/utils/apiClient';

const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    accent: '#0de9d3' // Branding highlight
};

export default function SubscriptionScreen() {
    const router = useRouter();
    const { user, updateUser } = useAuth();
    const params = useLocalSearchParams();
    const role = params.role as string;

    const handlePaymentAndSignUp = async () => {
        try {
            if (!user?.token || !user?.user_id) {
                throw new Error('User authentication data not available');
            }
            await authenticatedFetch(
                '/user/complete-registration',
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        user_id: params.user_id as string,
                        username: params.username as string,
                        account_type: params.account_type as string,
                        visibility: params.visibility as string,
                        location_lat: parseFloat(params.location_lat as string),
                        location_lon: parseFloat(params.location_lon as string),
                        ...(params.profile_picture_url ? { profile_picture_url: params.profile_picture_url as string } : {}),
                    }),
                }
            );
            updateUser({ is_new_user: false });
            router.replace('/(tabs)');
        } catch (error: any) {
            console.error('Registration from subscription failed:', error);
            Alert.alert('Registration Failed', error.message || 'Please try again.');
        }
    };

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView contentContainerStyle={styles.content}>
                <Ionicons name="megaphone" size={60} color={COLORS.purple} style={styles.icon} />
                
                <Text style={styles.title}>UPGRADE TO {role}</Text>
                <Text style={styles.subtitle}>
                    Acquire professional broadcasting tools and amplify your presence across the entire Bubble network.
                </Text>

                <View style={styles.priceCard}>
                    <Text style={styles.priceLabel}>MONTHLY ACCESS</Text>
                    <View style={styles.priceRow}>
                        <Text style={styles.currency}>CHF</Text>
                        <Text style={styles.amount}>5.00</Text>
                        <Text style={styles.period}>/mo</Text>
                    </View>
                    
                    <View style={styles.divider} />
                    
                    {/* ENRICHED BENEFITS */}
                    <View style={styles.benefitRow}>
                        <Ionicons name="radio-outline" size={20} color={COLORS.accent} />
                        <View style={styles.benefitTextContainer}>
                            <Text style={styles.benefitTitle}>NETWORK BROADCAST</Text>
                            <Text style={styles.benefitSub}>Your events are instantly broadcasted to all users in the area.</Text>
                        </View>
                    </View>

                    <View style={styles.benefitRow}>
                        <Ionicons name="trending-up" size={20} color={COLORS.accent} />
                        <View style={styles.benefitTextContainer}>
                            <Text style={styles.benefitTitle}>PRIORITY PROMOTION</Text>
                            <Text style={styles.benefitSub}>Appear at the top of discovery feeds with high-visibility placement.</Text>
                        </View>
                    </View>

                    <View style={styles.benefitRow}>
                        <Ionicons name="ribbon-outline" size={20} color={COLORS.purple} />
                        <View style={styles.benefitTextContainer}>
                            <Text style={styles.benefitTitle}>VERIFIED STATUS</Text>
                            <Text style={styles.benefitSub}>Official badge to distinguish your {role.toLowerCase()} brand.</Text>
                        </View>
                    </View>
                </View>

                <TouchableOpacity style={styles.payButton} onPress={handlePaymentAndSignUp}>
                    <Text style={styles.payButtonText}>ACTIVATE</Text>
                </TouchableOpacity>

                <TouchableOpacity onPress={() => router.back()}>
                    <Text style={styles.cancelText}>NOT NOW, CHANGE ROLE</Text>
                </TouchableOpacity>
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.background },
    content: { padding: 30, alignItems: 'center' },
    icon: { marginBottom: 20, marginTop: 20 },
    title: { color: COLORS.white, fontSize: 28, fontWeight: '900', letterSpacing: -1, textAlign: 'center' },
    subtitle: { color: COLORS.lightText, fontSize: 14, textAlign: 'center', marginTop: 10, lineHeight: 20, paddingHorizontal: 10 },
    priceCard: { 
        backgroundColor: COLORS.cardDark, 
        width: '100%', 
        borderRadius: 25, 
        padding: 25, 
        marginTop: 30, 
        borderWidth: 2, 
        borderColor: COLORS.borderColor 
    },
    priceLabel: { color: COLORS.purple, fontWeight: '900', fontSize: 10, letterSpacing: 2 },
    priceRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 10, marginBottom: 20 },
    currency: { color: COLORS.white, fontSize: 18, fontWeight: '700', marginRight: 4 },
    amount: { color: COLORS.white, fontSize: 48, fontWeight: '900' },
    period: { color: COLORS.lightText, fontSize: 16 },
    divider: { height: 1, backgroundColor: COLORS.borderColor, marginBottom: 20 },
    
    // Benefit Styling
    benefitRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 18 },
    benefitTextContainer: { flex: 1 },
    benefitTitle: { color: COLORS.white, fontSize: 18, fontWeight: '900', letterSpacing: 0.5 },
    benefitSub: { color: COLORS.lightText, fontSize: 15, marginTop: 2, lineHeight: 15 },
    
    payButton: { 
        backgroundColor: COLORS.purple, 
        width: '100%', 
        padding: 20, 
        borderRadius: 15, 
        marginTop: 40, 
        alignItems: 'center',
        shadowColor: COLORS.purple,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 5
    },
    payButtonText: { color: COLORS.white, fontWeight: '900', fontSize: 16, letterSpacing: 1 },
    cancelText: { color: COLORS.lightText, marginTop: 20, fontWeight: '700', fontSize: 12 },
});