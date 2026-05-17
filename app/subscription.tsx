import { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Alert,
    ActivityIndicator,
    TextInput,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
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

    const [cardholderName, setCardholderName] = useState('');
    const [cardNumber, setCardNumber] = useState('');
    const [expiry, setExpiry] = useState('');
    const [cvc, setCvc] = useState('');

    const accountTypeRaw = params.account_type as string;
    const visibility = params.visibility as string;
    const accountType = (accountTypeRaw || 'INFLUENCER').toUpperCase();
    const benefits = BENEFITS[accountType] ?? BENEFITS['INFLUENCER'];
    const requiresPayment = accountType !== 'NORMAL';
    
    // Extract profile data from params passed from complete-profile
    const firstName = params.first_name as string | undefined;
    const lastName = params.last_name as string | undefined;
    const locationLat = params.location_lat ? parseFloat(params.location_lat as string) : null;
    const locationLon = params.location_lon ? parseFloat(params.location_lon as string) : null;
    const profilePictureUrl = params.profile_picture_url as string | undefined;

    const handleProceedToPayment = () => {
        if (!requiresPayment) {
            const isPublic = visibility?.toLowerCase() !== 'private';
            updateUser({ is_new_user: false, account_type: accountType, is_public: isPublic });
            router.replace('/(tabs)');
            return;
        }
        setStep(2);
    };

    const handleOpenCheckout = async () => {
        setIsProcessing(true);
        try {
            const token = (user?.token ?? user?.accessToken) || null;
            if (!token) {
                throw new Error('SESSION EXPIRED. PLEASE GO BACK AND TRY AGAIN.');
            }

            const userId = user?.user_id || null;
            if (!userId) {
                throw new Error('USER ID MISSING. PLEASE GO BACK AND TRY AGAIN.');
            }

            const isPublic = visibility?.toLowerCase() !== 'private';
            
            const paymentBody: Record<string, unknown> = {
                user_id: userId,
                account_type: accountType,
                is_public: isPublic,
            };
            
            // Include profile data if available
            if (firstName) paymentBody.first_name = firstName;
            if (lastName) paymentBody.last_name = lastName;
            if (locationLat !== null) paymentBody.location_lat = locationLat;
            if (locationLon !== null) paymentBody.location_lon = locationLon;
            if (profilePictureUrl) paymentBody.profile_picture_url = profilePictureUrl;

            await authenticatedFetch('/user/subscription/mock-pay', token, {
                method: 'POST',
                body: JSON.stringify(paymentBody),
            });

            updateUser({ is_new_user: false, account_type: accountType, is_public: isPublic });
            router.replace('/(tabs)');
        } catch (error: any) {
            const message = error?.message || 'PAYMENT FAILED. PLEASE TRY AGAIN.';
            Alert.alert('Payment Failed', message);
        } finally {
            setIsProcessing(false);
        }
    };

    // STEP 1: PLAN OVERVIEW
    if (step === 1) {
        return (
            <SafeAreaView style={styles.container}>
                <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                    <View style={styles.secureRow}>
                        <Ionicons name="star" size={14} color={COLORS.purple} />
                        <Text style={styles.secureText}>TIER SELECTION</Text>
                    </View>

                    <Text style={styles.title}>UPGRADE // {accountType}</Text>
                    <Text style={styles.subtitle}>
                        {requiresPayment ? 'UNLOCK PREMIUM FEATURES' : "YOU'RE ALL SET"}
                    </Text>

                    <View style={[styles.card, { borderColor: COLORS.purple }]}>
                        <Text style={styles.cardLabel}>PLAN // PRICING</Text>
                        <Text style={styles.cardValue}>{accountType}</Text>
                        <Text style={styles.priceText}>
                            {requiresPayment ? '5.00 ' : 'FREE'}
                            <Text style={styles.priceSubText}>{requiresPayment ? 'CHF / MONTH' : ''}</Text>
                        </Text>
                    </View>

                    <View style={styles.card}>
                        <Text style={styles.cardLabel}>WHAT YOU GET</Text>
                        {benefits.map((b, i) => (
                            <View key={i} style={styles.benefitRow}>
                                <Ionicons name={b.icon as any} size={18} color={COLORS.green} />
                                <Text style={styles.benefitText}>{b.label}</Text>
                            </View>
                        ))}
                    </View>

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

                    <TouchableOpacity
                        onPress={() => router.replace('/complete-profile')}
                        disabled={isProcessing}
                        style={{ marginTop: 16 }}
                    >
                        <Text style={styles.cancelText}>NOT NOW — GO BACK</Text>
                    </TouchableOpacity>
                </ScrollView>
            </SafeAreaView>
        );
    }

    // STEP 2: PAYMENT FORM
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

                <Text style={styles.title}>PAYMENT /</Text>
                <Text style={styles.subtitle}>PAYMENT IS PROCESSED SECURELY BY STRIPE.</Text>

                <View style={styles.card}>
                    <Text style={styles.cardLabel}>ORDER // SUMMARY</Text>
                    <Text style={styles.cardValue}>
                        {accountType.charAt(0) + accountType.slice(1).toLowerCase()} — 5.00 CHF / MONTH
                    </Text>
                    <Text style={styles.cardSubValue}>Auto-renewing · Cancel anytime</Text>
                </View>

                <View style={styles.card}>
                    <Text style={styles.cardLabel}>CARD DETAILS</Text>

                    <TextInput
                        style={styles.input}
                        placeholder="JANE DOE"
                        placeholderTextColor={COLORS.greyText}
                        value={cardholderName}
                        onChangeText={setCardholderName}
                        autoCapitalize="characters"
                    />
                    <TextInput
                        style={styles.input}
                        placeholder="XXXX XXXX XXXX XXXX"
                        placeholderTextColor={COLORS.greyText}
                        value={cardNumber}
                        onChangeText={setCardNumber}
                        keyboardType="numeric"
                        maxLength={19}
                    />
                    <View style={styles.inputRow}>
                        <TextInput
                            style={[styles.input, { flex: 1, marginRight: 8 }]}
                            placeholder="MM/YY"
                            placeholderTextColor={COLORS.greyText}
                            value={expiry}
                            onChangeText={setExpiry}
                            keyboardType="numeric"
                            maxLength={5}
                        />
                        <TextInput
                            style={[styles.input, { flex: 1 }]}
                            placeholder="123"
                            placeholderTextColor={COLORS.greyText}
                            value={cvc}
                            onChangeText={setCvc}
                            keyboardType="numeric"
                            maxLength={4}
                            secureTextEntry
                        />
                    </View>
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
                            <Text style={styles.primaryButtonText}>PAY $10.00</Text>
                        </>
                    )}
                </TouchableOpacity>

                <TouchableOpacity
                    onPress={() => setStep(1)}
                    disabled={isProcessing}
                    style={{ marginTop: 20 }}
                >
                    <Text style={styles.cancelText}>BACK TO PLAN OVERVIEW</Text>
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

    title: { fontSize: 40, fontWeight: '900', color: COLORS.white, letterSpacing: -1, marginBottom: 8 },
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

    input: {
        backgroundColor: '#1A1A1A',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '700',
        padding: 14,
        marginBottom: 10,
        letterSpacing: 1,
    },
    inputRow: { flexDirection: 'row' },

    primaryButton: { backgroundColor: COLORS.purple, paddingVertical: 20, borderRadius: 30, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 8 },
    buttonDisabled: { backgroundColor: COLORS.cardDark, borderWidth: 2, borderColor: COLORS.borderColor },
    primaryButtonText: { color: COLORS.background, fontSize: 15, fontWeight: '900', letterSpacing: 2 },

    cancelText: { color: COLORS.lightText, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, textAlign: 'center', textDecorationLine: 'underline' },
});
