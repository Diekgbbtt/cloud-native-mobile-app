import { useState, useEffect, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Alert,
    ActivityIndicator,
    Linking,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import * as Notifications from 'expo-notifications';
import { useAuth } from '@/app/context/AuthContext';
import { authenticatedFetch } from '@/utils/apiClient';

const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    danger: '#E53935',
    green: '#22C55E',
};

const BENEFITS: Record<string, { label: string; icon: string }[]> = {
    INFLUENCER: [
        { label: 'Verified profile badge', icon: 'checkmark-circle' },
        { label: 'Post up to 5 Global Events per day', icon: 'checkmark-circle' },
        { label: 'Public visibility to the full network', icon: 'checkmark-circle' },
        { label: 'Priority event discovery placement', icon: 'checkmark-circle' },
        { label: 'Advanced analytics dashboard', icon: 'checkmark-circle' },
    ],
    BUSINESS: [
        { label: 'Everything in INFLUENCER', icon: 'checkmark-circle' },
        { label: 'Business profile with branding', icon: 'checkmark-circle' },
        { label: 'Unlimited Global Events', icon: 'checkmark-circle' },
        { label: 'Team management features', icon: 'checkmark-circle' },
        { label: 'Dedicated priority support', icon: 'checkmark-circle' },
    ],
    NORMAL: [
        { label: 'Full Inner Circle access', icon: 'checkmark-circle' },
        { label: 'Daily photo posts', icon: 'checkmark-circle' },
        { label: 'Private event pings', icon: 'checkmark-circle' },
    ],
};

export default function SubscriptionScreen() {
    const router = useRouter();
    const { user, updateUser } = useAuth();
    const params = useLocalSearchParams();

    const [step, setStep] = useState<1 | 2>(1);
    const [isProcessing, setIsProcessing] = useState(false);
    const tokenRef = useRef<string | null>(null);

    const accountTypeRaw = params.account_type as string;
    const visibility = params.visibility as string;
    const accountType = (accountTypeRaw || 'INFLUENCER').toUpperCase();
    const benefits = BENEFITS[accountType] ?? BENEFITS['INFLUENCER'];

    const requiresPayment = accountType !== 'NORMAL';

    useEffect(() => {
        const t = user?.token ?? user?.accessToken ?? null;
        if (t) {
            tokenRef.current = t;
        }
    }, [user?.token, user?.accessToken]);

    // Handle deep links from Stripe payment success/cancel
    useEffect(() => {
        const handleDeepLink = (event: any) => {
            const url = event.url;
            console.log('[DEEP_LINK] Received:', url);

            if (url.includes('payment-success')) {
                console.log('[PAYMENT] ✅ Success detected, completing onboarding');
                handlePaymentSuccess();
            } else if (url.includes('payment-cancel')) {
                console.log('[PAYMENT] ❌ Cancel detected');
                handlePaymentCancel();
            }
        };

        const subscription = Linking.addEventListener('url', handleDeepLink);
        return () => subscription.remove();
    }, []);

    const handleProceedToPayment = () => {
        if (!requiresPayment) {
            completeOnboarding(accountType);
            return;
        }
        setStep(2);
    };

    const completeOnboarding = (tier: string) => {
        // For NORMAL accounts (no payment required)
        const isPublic = visibility?.toLowerCase() !== 'private';
        updateUser({
            is_new_user: false,
            account_type: tier,
            is_public: isPublic,
        });
        router.replace('/(tabs)');
    };

    const handleOpenCheckout = async () => {
        setIsProcessing(true);
        try {
            const token = tokenRef.current;
            if (!token) {
                throw new Error('No authentication token available');
            }

            console.log('[SUBSCRIPTION] Token source:', user?.token ? 'context' : 'ref');

            // Simulate banking gateway latency.
            await new Promise((resolve) => setTimeout(resolve, 1500));

            const isPublic = visibility?.toLowerCase() !== 'private';
            const paymentPayload = {
                user_id: userId,
                account_type: accountType,
                is_public: isPublic,
            };

            console.log('[SUBSCRIPTION] POST /user/subscription/mock-pay', paymentPayload);

            await authenticatedFetch(
                '/user/subscription/mock-pay',
                authToken,
                {
                    method: 'POST',
                    body: {
                        tier: accountType.toLowerCase(),
                        user_id: user?.user_id || 'user-123',
                        email: user?.email || 'test@example.com',
                    },
                }
            );

            console.log('[SUBSCRIPTION] Mock payment succeeded — account upgraded.');
            updateUser({
                is_new_user: false,
                account_type: accountType,
                is_public: isPublic,
            });
            router.replace('/(tabs)');
        } catch (error: any) {
            const message = error?.message || 'PAYMENT FAILED. PLEASE TRY AGAIN.';
            setPaymentError(message);
            Alert.alert('Payment Failed', message);
        } finally {
            setIsProcessing(false);
        }
    };

    // STEP 1: BENEFITS
    if (step === 1) {
        return (
            <SafeAreaView style={styles.container}>
                <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                    <View style={styles.secureRow}>
                        <Ionicons name="star" size={14} color={COLORS.purple} />
                        <Text style={styles.secureText}>TIER SELECTION // {accountType}</Text>
                    </View>

                    <Text style={styles.title}>UNLOCK /</Text>
                    <Text style={styles.titleHighlight}>{accountType}</Text>
                    <Text style={styles.subtitle}>
                        {requiresPayment ? "UNLOCK PREMIUM FEATURES" : "YOU'RE ALL SET"}
                    </Text>

                    {/* PRICE CARD */}
                    <View style={[styles.card, { borderColor: COLORS.purple }]}>
                        <Text style={styles.cardLabel}>PLAN // PRICING</Text>
                        <Text style={styles.cardValue}>{accountType}</Text>
                        <Text style={styles.priceText}>
                            {requiresPayment ? '5.00 ' : 'FREE'}
                            <Text style={styles.priceSubText}>{requiresPayment ? 'CHF / MONTH' : ''}</Text>
                        </Text>
                    </View>

                    {/* BENEFITS */}
                    <View style={styles.card}>
                        <Text style={styles.cardLabel}>WHAT YOU GET</Text>
                        {benefits.map((b, i) => (
                            <View key={i} style={styles.benefitRow}>
                                <Ionicons name={b.icon as any} size={18} color={COLORS.green} />
                                <Text style={styles.benefitText}>{b.label}</Text>
                            </View>
                        ))}
                    </View>

                    {requiresPayment && (
                        <View style={styles.iapBadge}>
                            <Ionicons name="card" size={13} color={COLORS.lightText} />
                            <Text style={styles.iapBadgeText}>
                                BILLED BY STRIPE · CANCEL ANYTIME
                            </Text>
                        </View>
                    )}

                    <TouchableOpacity
                        style={styles.primaryButton}
                        onPress={handleProceedToPayment}
                        disabled={isProcessing}
                    >
                        <Text style={styles.primaryButtonText}>
                            {requiresPayment ? 'CONTINUE TO PAYMENT' : 'CONTINUE'}
                        </Text>
                        <Ionicons name="arrow-forward" size={16} color={COLORS.background} />
                    </TouchableOpacity>

                    <TouchableOpacity onPress={() => router.back()} disabled={isProcessing}>
                        <Text style={styles.cancelText}>GO BACK</Text>
                    </TouchableOpacity>
                </ScrollView>
            </SafeAreaView>
        );
    }

    // STEP 2: PAYMENT
    return (
        <SafeAreaView style={styles.container}>
            <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                <TouchableOpacity onPress={() => setStep(1)} style={styles.backRow} disabled={isProcessing}>
                    <Ionicons name="arrow-back" size={18} color={COLORS.lightText} />
                    <Text style={styles.backText}>BACK TO PLAN</Text>
                </TouchableOpacity>

                <View style={styles.secureRow}>
                    <Ionicons name="card" size={14} color={COLORS.lightText} />
                    <Text style={styles.secureText}>SECURE PAYMENT · STRIPE</Text>
                </View>

                <Text style={styles.title}>Payment</Text>
                <Text style={styles.titleHighlight}>details</Text>
                <Text style={styles.subtitle}>
                    PAYMENT IS PROCESSED SECURELY BY STRIPE.
                </Text>

                {/* ORDER SUMMARY */}
                <View style={styles.card}>
                    <Text style={styles.cardLabel}>ORDER // SUMMARY</Text>
                    <Text style={styles.cardValue}>{accountType.charAt(0) + accountType.slice(1).toLowerCase()} — 5.00 CHF / MONTH</Text>
                    <Text style={styles.cardSubValue}>Auto-renewing · Cancel anytime</Text>
                </View>

                {/* TRUST BADGES */}
                <View style={styles.trustRow}>
                    {[
                        { icon: 'card', label: 'Stripe Secure' },
                        { icon: 'shield-checkmark', label: 'Encrypted' },
                        { icon: 'refresh-circle', label: 'Cancel Anytime' },
                    ].map((b) => (
                        <View key={b.label} style={styles.trustBadge}>
                            <Ionicons name={b.icon as any} size={16} color={COLORS.purple} />
                            <Text style={styles.trustBadgeText}>{b.label}</Text>
                        </View>
                    ))}
                </View>

                {/* TEST MODE */}
                <View style={styles.card}>
                    <Text style={styles.cardLabel}>🧪 TEST MODE</Text>
                    <Text style={styles.cardValue}>School Prototype</Text>
                    <Text style={styles.cardSubValue}>
                        Test card: 4242 4242 4242 4242 · future date · any CVC
                    </Text>
                </View>

                <TouchableOpacity
                    style={[styles.primaryButton, isProcessing && styles.buttonDisabled]}
                    onPress={handleOpenCheckout}
                    disabled={isProcessing}
                >
                    {isProcessing ? (
                        <ActivityIndicator color={COLORS.background} />
                    ) : (
                        <>
                            <Ionicons name="card" size={16} color={COLORS.background} />
                            <Text style={styles.primaryButtonText}>Open Stripe Checkout</Text>
                        </>
                    )}
                </TouchableOpacity>

                <TouchableOpacity onPress={() => setStep(1)} disabled={isProcessing} style={{ marginTop: 20 }}>
                    <Text style={styles.cancelText}>BACK TO PLAN</Text>
                </TouchableOpacity>
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.background },
    content: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 50 },

    backRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 20 },
    backText: { color: COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },

    secureRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 20 },
    secureText: { color: COLORS.lightText, fontSize: 11, fontWeight: '900', letterSpacing: 2 },

    title: { fontSize: 52, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: { fontSize: 52, fontWeight: '900', color: COLORS.purple, letterSpacing: -2, marginTop: -10, marginBottom: 16 },
    subtitle: { fontSize: 11, color: COLORS.lightText, fontWeight: '900', letterSpacing: 1.5, lineHeight: 18, marginBottom: 28 },

    card: {
        backgroundColor: COLORS.cardDark,
        borderRadius: 24,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        padding: 20,
        marginBottom: 16,
    },
    cardLabel: { color: COLORS.greyText, fontSize: 11, fontWeight: '900', letterSpacing: 2, marginBottom: 10 },
    cardValue: { color: COLORS.white, fontSize: 16, fontWeight: '900', letterSpacing: 0.5, marginBottom: 4 },
    cardSubValue: { color: COLORS.lightText, fontSize: 12, fontWeight: '700' },

    priceText: { color: COLORS.purple, fontSize: 28, fontWeight: '900', letterSpacing: -1, marginTop: 8 },
    priceSubText: { fontSize: 14, color: COLORS.lightText, fontWeight: '700' },

    benefitRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.borderColor },
    benefitText: { color: COLORS.white, fontSize: 13, fontWeight: '700', flex: 1 },

    iapBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', marginBottom: 20 },
    iapBadgeText: { color: COLORS.lightText, fontSize: 10, fontWeight: '700', letterSpacing: 1, flex: 1 },

    trustRow: { flexDirection: 'row', gap: 10, marginTop: 8, marginBottom: 16 },
    trustBadge: { flex: 1, backgroundColor: COLORS.cardDark, borderRadius: 12, borderWidth: 1, borderColor: COLORS.borderColor, padding: 12, alignItems: 'center', gap: 6 },
    trustBadgeText: { color: COLORS.lightText, fontSize: 9, fontWeight: '700', letterSpacing: 0.5, textAlign: 'center' },

    primaryButton: { backgroundColor: COLORS.purple, paddingVertical: 20, borderRadius: 30, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 8 },
    buttonDisabled: { backgroundColor: COLORS.cardDark, borderWidth: 2, borderColor: COLORS.borderColor },
    primaryButtonText: { color: COLORS.background, fontSize: 15, fontWeight: '900', letterSpacing: 2 },

    cancelText: { color: COLORS.lightText, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, textAlign: 'center', textDecorationLine: 'underline' },
});
