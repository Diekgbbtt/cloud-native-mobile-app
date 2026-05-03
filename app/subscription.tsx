import { useState, useEffect, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Alert,
    ActivityIndicator,
    TextInput,
    KeyboardAvoidingView,
    Platform,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/app/context/AuthContext';
import { authenticatedFetch } from '@/utils/apiClient';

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
    danger: '#E53935',
    green: '#22C55E',
};

// ==========================================
// BENEFITS PER ACCOUNT TYPE
// ==========================================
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
    const { user, updateUser, signIn } = useAuth();
    const params = useLocalSearchParams();

    const [step, setStep] = useState<1 | 2>(1);
    const [isProcessing, setIsProcessing] = useState(false);
    const [authError, setAuthError] = useState('');
    const [paymentError, setPaymentError] = useState('');

    const [nameOnCard, setNameOnCard] = useState('');
    const [cardNumber, setCardNumber] = useState('');
    const [expiryDate, setExpiryDate] = useState('');
    const [cvc, setCvc] = useState('');

    // Cache the token in a ref so handlePayment always has the freshest value,
    // regardless of whether the React state closure has caught up yet.
    const tokenRef = useRef<string | null>(null);

    // Extract params
    const email = params.email as string;
    const password = params.password as string;
    const accountTypeRaw = params.account_type as string;
    const visibility = params.visibility as string;
    const accountType = (accountTypeRaw || 'INFLUENCER').toUpperCase();

    const benefits = BENEFITS[accountType] ?? BENEFITS['INFLUENCER'];

    const isCardFormValid =
        nameOnCard.trim().length > 0 &&
        cardNumber.trim().length > 0 &&
        expiryDate.trim().length > 0 &&
        cvc.trim().length > 0;

    // Capture token into ref the moment it lands in AuthContext state.
    // This decouples handlePayment from React's async state propagation.
    useEffect(() => {
        const t = user?.token ?? user?.accessToken ?? null;
        if (t) {
            tokenRef.current = t;
            console.log('[SUBSCRIPTION] Token cached in ref.');
        }
    }, [user?.token, user?.accessToken]);

    // Auto-authenticate on mount when arriving from signup flow.
    useEffect(() => {
        if (!user?.user_id && email && password) {
            authenticateUser();
        }
    }, [email, password, user?.user_id]);

    const authenticateUser = async () => {
        setIsProcessing(true);
        setAuthError('');
        try {
            const result = await signIn(email, password);
            if (!result?.success) {
                setAuthError('AUTHENTICATION FAILED. PLEASE TRY AGAIN.');
            }
        } catch (error: any) {
            setAuthError(error.message || 'AUTHENTICATION FAILED.');
        } finally {
            setIsProcessing(false);
        }
    };

    const handlePayment = async () => {
        if (!isCardFormValid) return;

        setIsProcessing(true);
        setPaymentError('');

        try {
            // Prefer live context value; fall back to ref cached right after auth.
            // This guards against the brief window during onboarding where the
            // React context hasn't propagated to this component's closure yet.
            const authToken = user?.token ?? user?.accessToken ?? tokenRef.current;

            if (!authToken) {
                console.error('[SUBSCRIPTION] No token found — cannot call mock-pay.');
                throw new Error('SESSION EXPIRED. PLEASE GO BACK AND TRY AGAIN.');
            }

            const userId = user?.user_id;
            if (!userId) {
                throw new Error('USER ID MISSING. PLEASE GO BACK AND TRY AGAIN.');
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
                    body: JSON.stringify(paymentPayload),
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

    // ==========================================
    // GATE: Not yet authenticated (from signup)
    // ==========================================
    if (!user?.user_id) {
        return (
            <SafeAreaView style={styles.container}>
                <View style={styles.content}>
                    <View style={styles.secureRow}>
                        <Ionicons name="lock-closed" size={14} color={COLORS.purple} />
                        <Text style={styles.secureText}>SECURE CHECKOUT</Text>
                    </View>

                    <Text style={styles.title}>VERIFY /</Text>
                    <Text style={styles.titleHighlight}>IDENTITY</Text>
                    <Text style={styles.subtitle}>
                        CONFIRM YOUR IDENTITY TO CONTINUE TO PAYMENT.
                    </Text>

                    {authError ? (
                        <View style={styles.errorBox}>
                            <Ionicons name="warning" size={20} color={COLORS.danger} />
                            <Text style={styles.errorText}>{authError}</Text>
                        </View>
                    ) : null}

                    <TouchableOpacity
                        style={[styles.primaryButton, isProcessing && styles.buttonDisabled]}
                        onPress={authenticateUser}
                        disabled={isProcessing}
                    >
                        {isProcessing ? (
                            <ActivityIndicator color={COLORS.background} />
                        ) : (
                            <Text style={styles.primaryButtonText}>VERIFY & CONTINUE</Text>
                        )}
                    </TouchableOpacity>

                    <TouchableOpacity onPress={() => router.back()} disabled={isProcessing}>
                        <Text style={styles.cancelText}>GO BACK</Text>
                    </TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

    // ==========================================
    // STEP 1: BENEFITS
    // ==========================================
    if (step === 1) {
        return (
            <SafeAreaView style={styles.container}>
                <ScrollView
                    contentContainerStyle={styles.content}
                    showsVerticalScrollIndicator={false}
                >
                    <View style={styles.secureRow}>
                        <Ionicons name="star" size={14} color={COLORS.purple} />
                        <Text style={styles.secureText}>UPGRADE // {accountType}</Text>
                    </View>

                    <Text style={styles.title}>UNLOCK /</Text>
                    <Text style={styles.titleHighlight}>{accountType}</Text>
                    <Text style={styles.subtitle}>
                        {"HERE'S EVERYTHING INCLUDED WITH YOUR $10.00/MONTH PLAN."}
                    </Text>

                    {/* PRICE CARD */}
                    <View style={[styles.card, { borderColor: COLORS.purple }]}>
                        <Text style={styles.cardLabel}>PLAN // PRICING</Text>
                        <Text style={styles.cardValue}>{accountType}</Text>
                        <Text style={[styles.priceText]}>
                            $10.00 <Text style={styles.priceSubText}>/ MONTH</Text>
                        </Text>
                    </View>

                    {/* BENEFITS LIST */}
                    <View style={styles.card}>
                        <Text style={styles.cardLabel}>WHAT YOU GET</Text>
                        {benefits.map((benefit, i) => (
                            <View key={i} style={styles.benefitRow}>
                                <Ionicons
                                    name={benefit.icon as any}
                                    size={18}
                                    color={COLORS.green}
                                />
                                <Text style={styles.benefitText}>{benefit.label}</Text>
                            </View>
                        ))}
                    </View>

                    <TouchableOpacity
                        style={styles.primaryButton}
                        onPress={() => setStep(2)}
                    >
                        <Text style={styles.primaryButtonText}>CONTINUE TO PAYMENT</Text>
                        <Ionicons name="arrow-forward" size={16} color={COLORS.background} />
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={() => router.replace('/complete-profile')}
                        style={{ marginTop: 20 }}
                    >
                        <Text style={styles.cancelText}>{"NOT NOW — GO BACK"}</Text>
                    </TouchableOpacity>
                </ScrollView>
            </SafeAreaView>
        );
    }

    // ==========================================
    // STEP 2: PAYMENT FORM
    // ==========================================
    return (
        <SafeAreaView style={styles.container}>
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={{ flex: 1 }}
            >
                <ScrollView
                    contentContainerStyle={styles.content}
                    showsVerticalScrollIndicator={false}
                >
                    {/* BACK TO STEP 1 */}
                    <TouchableOpacity
                        onPress={() => setStep(1)}
                        style={styles.backRow}
                        disabled={isProcessing}
                    >
                        <Ionicons name="arrow-back" size={18} color={COLORS.lightText} />
                        <Text style={styles.backText}>BACK TO PLAN</Text>
                    </TouchableOpacity>

                    <View style={styles.secureRow}>
                        <Ionicons name="lock-closed" size={14} color={COLORS.purple} />
                        <Text style={styles.secureText}>SECURE CHECKOUT</Text>
                    </View>

                    <Text style={styles.title}>PAYMENT /</Text>
                    <Text style={styles.titleHighlight}>DETAILS</Text>
                    <Text style={styles.subtitle}>
                        YOUR PAYMENT DETAILS ARE ENCRYPTED AND PROCESSED SECURELY.
                    </Text>

                    {/* ORDER SUMMARY */}
                    <View style={styles.card}>
                        <Text style={styles.cardLabel}>ORDER // SUMMARY</Text>
                        <Text style={styles.cardValue}>{accountType} — $10.00 / MONTH</Text>
                    </View>

                    {/* CARD DETAILS */}
                    <View style={styles.card}>
                        <Text style={styles.cardLabel}>CARD // DETAILS</Text>

                        <Text style={styles.fieldLabel}>NAME ON CARD</Text>
                        <TextInput
                            style={styles.input}
                            value={nameOnCard}
                            onChangeText={setNameOnCard}
                            placeholder="JANE DOE"
                            placeholderTextColor={COLORS.greyText}
                            editable={!isProcessing}
                        />

                        <Text style={styles.fieldLabel}>CARD NUMBER</Text>
                        <TextInput
                            style={styles.input}
                            value={cardNumber}
                            onChangeText={setCardNumber}
                            placeholder="XXXX XXXX XXXX XXXX"
                            placeholderTextColor={COLORS.greyText}
                            keyboardType="numeric"
                            editable={!isProcessing}
                        />

                        <View style={styles.row}>
                            <View style={styles.halfField}>
                                <Text style={styles.fieldLabel}>EXPIRY</Text>
                                <TextInput
                                    style={styles.input}
                                    value={expiryDate}
                                    onChangeText={setExpiryDate}
                                    placeholder="MM/YY"
                                    placeholderTextColor={COLORS.greyText}
                                    keyboardType="numeric"
                                    editable={!isProcessing}
                                />
                            </View>
                            <View style={styles.halfField}>
                                <Text style={styles.fieldLabel}>CVC</Text>
                                <TextInput
                                    style={styles.input}
                                    value={cvc}
                                    onChangeText={setCvc}
                                    placeholder="123"
                                    placeholderTextColor={COLORS.greyText}
                                    keyboardType="numeric"
                                    secureTextEntry
                                    editable={!isProcessing}
                                />
                            </View>
                        </View>
                    </View>

                    {paymentError ? (
                        <View style={styles.errorBox}>
                            <Ionicons name="warning" size={20} color={COLORS.danger} />
                            <Text style={styles.errorText}>{paymentError}</Text>
                        </View>
                    ) : null}

                    <TouchableOpacity
                        style={[
                            styles.primaryButton,
                            (!isCardFormValid || isProcessing) && styles.buttonDisabled,
                        ]}
                        onPress={handlePayment}
                        disabled={!isCardFormValid || isProcessing}
                    >
                        {isProcessing ? (
                            <View style={styles.processingRow}>
                                <ActivityIndicator color={COLORS.background} size="small" />
                                <Text style={styles.primaryButtonText}>PROCESSING...</Text>
                            </View>
                        ) : (
                            <Text style={styles.primaryButtonText}>PAY $10.00</Text>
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
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

// ==========================================
// STYLES
// ==========================================
const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    content: {
        paddingHorizontal: 20,
        paddingTop: 10,
        paddingBottom: 50,
    },

    backRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 20,
    },
    backText: {
        color: COLORS.lightText,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
    },

    secureRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 20,
    },
    secureText: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 2,
    },

    title: {
        fontSize: 52,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -2,
    },
    titleHighlight: {
        fontSize: 52,
        fontWeight: '900',
        color: COLORS.purple,
        letterSpacing: -2,
        marginTop: -10,
        marginBottom: 16,
    },
    subtitle: {
        fontSize: 11,
        color: COLORS.lightText,
        fontWeight: '900',
        letterSpacing: 1.5,
        lineHeight: 18,
        marginBottom: 28,
    },

    card: {
        backgroundColor: COLORS.cardDark,
        borderRadius: 24,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        padding: 20,
        marginBottom: 16,
    },
    cardLabel: {
        color: COLORS.greyText,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 2,
        marginBottom: 10,
    },
    cardValue: {
        color: COLORS.white,
        fontSize: 16,
        fontWeight: '900',
        letterSpacing: 0.5,
        marginBottom: 4,
    },
    priceText: {
        color: COLORS.purple,
        fontSize: 28,
        fontWeight: '900',
        letterSpacing: -1,
        marginTop: 8,
    },
    priceSubText: {
        fontSize: 14,
        color: COLORS.lightText,
        fontWeight: '700',
    },

    benefitRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
    },
    benefitText: {
        color: COLORS.white,
        fontSize: 13,
        fontWeight: '700',
        flex: 1,
    },

    fieldLabel: {
        color: COLORS.white,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1.5,
        marginBottom: 8,
        marginTop: 14,
    },
    input: {
        backgroundColor: COLORS.background,
        borderRadius: 16,
        paddingVertical: 16,
        paddingHorizontal: 18,
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '900',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },

    row: {
        flexDirection: 'row',
        gap: 12,
    },
    halfField: {
        flex: 1,
    },

    primaryButton: {
        backgroundColor: COLORS.purple,
        paddingVertical: 20,
        borderRadius: 30,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
        marginTop: 8,
    },
    buttonDisabled: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    primaryButtonText: {
        color: COLORS.background,
        fontSize: 15,
        fontWeight: '900',
        letterSpacing: 2,
    },
    processingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },

    cancelText: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1.5,
        textAlign: 'center',
        textDecorationLine: 'underline',
    },

    errorBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(229, 57, 53, 0.1)',
        borderWidth: 2,
        borderColor: COLORS.danger,
        paddingVertical: 14,
        paddingHorizontal: 16,
        borderRadius: 16,
        marginBottom: 16,
        gap: 12,
    },
    errorText: {
        color: COLORS.danger,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1,
        flex: 1,
    },
});
