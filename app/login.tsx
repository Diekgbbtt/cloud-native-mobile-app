import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useAuth } from '@/app/context/AuthContext';
import { useRouter } from 'expo-router';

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
    danger: '#E53935'
};

export default function LoginScreen() {
    const isNativeBuild = Constants.appOwnership !== 'expo';
    const { signIn, confirmAndSignIn, signInWithGoogle, isLoading } = useAuth();
    const router = useRouter();

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');

    // UI State
    const [showPassword, setShowPassword] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const [needsVerification, setNeedsVerification] = useState(false);
    const [verificationCode, setVerificationCode] = useState('');

    const handleSignIn = async () => {
        if (!email.trim() || !password.trim()) {
            Alert.alert('Error', 'Please enter both an email and password.');
            setErrorMessage("CREDENTIALS MISSING. INPUT REQUIRED.");
            return;
        }

        setErrorMessage('');
        const result = await signIn(email, password);

        if (result?.needsVerification) {
            setNeedsVerification(true);
        } else if (result?.success === false) {
            setErrorMessage("ACCESS DENIED. INCORRECT CREDENTIALS.");
        } else if (result?.success === true) {
            if (result.is_new_user) {
                router.replace('/complete-profile');
            } else {
                router.replace('/(tabs)');
            }
        }
    };

    const handleVerify = async () => {
        if (!verificationCode.trim()) {
            setErrorMessage("ENTER THE CODE FROM YOUR EMAIL.");
            return;
        }
        setErrorMessage('');
        const result = await confirmAndSignIn(email, password, verificationCode.trim());
        if (!result?.success) {
            if (result?.codeInvalid !== false) {
                setErrorMessage("INVALID CODE. CHECK YOUR EMAIL AND TRY AGAIN.");
            } else {
                setErrorMessage("CODE ACCEPTED BUT LOGIN FAILED. PLEASE TRY AGAIN.");
            }
        } else if (result.is_new_user) {
            router.replace('/complete-profile');
        } else {
            router.replace('/(tabs)');
        }
    };

    const handleCancelVerification = () => {
        setNeedsVerification(false);
        setVerificationCode('');
        setErrorMessage('');
    };

    // ==========================================
    // VERIFICATION UI (BRUTALIST & LEFT-ALIGNED)
    // ==========================================
    if (needsVerification) {
        return (
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.container}>
                <View style={styles.verifyContainer}>
                    <View style={styles.iconBox}>
                        <Ionicons name="mail" size={40} color={COLORS.purple} />
                    </View>
                    <Text style={styles.title}>VERIFY /</Text>
                    <Text style={styles.titleHighlight}>ACCOUNT</Text>

                    <Text style={styles.subtitle}>
                        A VERIFICATION CODE HAS BEEN SENT TO YOUR REGISTERED EMAIL ADDRESS.{"\n"}
                        ENTER IT BELOW TO CONFIRM YOUR IDENTITY.
                    </Text>

                    <View style={[styles.fieldGroup, { width: '100%', marginTop: 30 }]}>
                        <Text style={styles.fieldLabel}>VERIFICATION CODE</Text>
                        <TextInput
                            style={styles.input}
                            placeholder="000000"
                            placeholderTextColor={COLORS.greyText}
                            keyboardType="number-pad"
                            maxLength={6}
                            value={verificationCode}
                            onChangeText={(text) => {
                                setVerificationCode(text);
                                setErrorMessage('');
                            }}
                        />
                    </View>

                    {errorMessage ? (
                        <View style={styles.errorBox}>
                            <Ionicons name="warning" size={20} color={COLORS.danger} />
                            <Text style={styles.errorText}>{errorMessage}</Text>
                        </View>
                    ) : null}

                    <TouchableOpacity
                        style={[styles.button, { width: '100%' }, (!verificationCode.trim() || isLoading) ? styles.buttonDisabled : null]}
                        onPress={handleVerify}
                        disabled={isLoading || !verificationCode.trim()}
                    >
                        {isLoading
                            ? <ActivityIndicator color={COLORS.background} />
                            : <Text style={styles.buttonText}>CONFIRM & ENTER</Text>}
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={styles.cancelButton}
                        onPress={handleCancelVerification}
                        disabled={isLoading}
                    >
                        <Text style={styles.cancelButtonText}>CANCEL</Text>
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        );
    }

    // ==========================================
    // NORMAL LOGIN UI (BRUTALIST & LEFT-ALIGNED)
    // ==========================================
    return (
        <View style={styles.container}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.content}>
                
                {/* MASSIVE LEFT-ALIGNED HEADER */}
                <View style={styles.header}>
                    <Text style={styles.title}>ACCESS /</Text>
                    <Text style={styles.titleHighlight}>THE BUBBLE</Text>
                    <Text style={styles.subtitle}>YOUR PERSONAL BUBBLE WITH YOUR PEOPLE.</Text>
                </View>

                {/* SOLID INPUT BLOCKS */}
                <View style={styles.formSection}>
                    <View style={styles.fieldGroup}>
                        <Text style={styles.fieldLabel}>EMAIL</Text>
                        <TextInput
                            style={styles.input}
                            placeholder="user@example.com"
                            placeholderTextColor={COLORS.greyText}
                            autoCapitalize="none"
                            keyboardType="email-address"
                            value={email}
                            onChangeText={(text) => {
                                setEmail(text);
                                setErrorMessage('');
                            }}
                        />
                    </View>

                    <View style={styles.fieldGroup}>
                        <Text style={styles.fieldLabel}>PASSWORD</Text>
                        <View style={styles.passwordContainer}>
                            <TextInput
                                style={styles.passwordInput}
                                placeholder="your password"
                                placeholderTextColor={COLORS.greyText}
                                secureTextEntry={!showPassword}
                                autoCapitalize="none"
                                value={password}
                                onChangeText={(text) => {
                                    setPassword(text);
                                    setErrorMessage('');
                                }}
                            />
                            <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                                <Ionicons name={showPassword ? "eye-off" : "eye"} size={24} color={COLORS.lightText} />
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>

                {/* BRUTALIST ERROR MESSAGE */}
                {errorMessage ? (
                    <View style={styles.errorBox}>
                        <Ionicons name="warning" size={20} color={COLORS.danger} />
                        <Text style={styles.errorText}>{errorMessage}</Text>
                    </View>
                ) : null}

                {/* HEAVY CTA BUTTON */}
                <TouchableOpacity
                    onPress={handleSignIn}
                    style={[styles.button, (!email || !password) ? styles.buttonDisabled : null]}
                    disabled={isLoading || !email || !password}
                >
                    {isLoading ? (
                        <ActivityIndicator color={COLORS.background} size="small" />
                    ) : (
                        <Text style={styles.buttonText}>AUTHENTICATE</Text>
                    )}
                </TouchableOpacity>

                {/* OR divider — native builds only */}
                {isNativeBuild && (
                    <View style={styles.orContainer}>
                        <View style={styles.orLine} />
                        <Text style={styles.orText}>OR</Text>
                        <View style={styles.orLine} />
                    </View>
                )}

                {/* Google Sign-In button — native builds only */}
                {isNativeBuild && (
                    <TouchableOpacity
                        onPress={signInWithGoogle}
                        style={styles.googleButton}
                        disabled={isLoading}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                        <Ionicons name="logo-google" size={20} color={COLORS.white} style={styles.googleIcon} />
                        <Text style={styles.googleButtonText}>CONTINUE WITH GOOGLE</Text>
                    </TouchableOpacity>
                )}

                {/* LEFT-ALIGNED LINKS */}
                <View style={styles.linksContainer}>
                    <TouchableOpacity onPress={() => router.push('/forgot-password')}>
                        <Text style={styles.linkText}>FORGET PASSWORD?</Text>
                    </TouchableOpacity>
                    <View style={styles.linkDivider} />
                    <TouchableOpacity onPress={() => router.push('/signup')}>
                        <Text style={styles.linkTextPrimary}>NEW TO THE BUBBLE.</Text>
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        </View>
    );
}

// ==========================================
// BOLD, ROUNDED & LEFT-ALIGNED STYLES
// ==========================================
const styles = StyleSheet.create({
    container: { 
        flex: 1, 
        backgroundColor: COLORS.background 
    },
    content: { 
        flex: 1, 
        justifyContent: 'center', 
        paddingHorizontal: 20,
        paddingBottom: 40 
    },
    verifyContainer: { 
        flex: 1, 
        justifyContent: 'center', 
        alignItems: 'flex-start', // Pushed left
        padding: 20 
    },
    
    // Icon Box for verify screen
    iconBox: {
        width: 80,
        height: 80,
        borderRadius: 20,
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 30
    },

    // Header - Pushed Left & Massive
    header: { 
        marginBottom: 40, 
        alignItems: 'flex-start' // Pushed left
    },
    title: { 
        fontSize: 52, 
        fontWeight: '900', 
        color: COLORS.white, 
        letterSpacing: -2 
    },
    titleHighlight: { 
        fontSize: 52, 
        fontWeight: '900', 
        color: COLORS.purple, 
        letterSpacing: -2, 
        marginTop: -10 
    },
    subtitle: { 
        fontSize: 13, 
        color: COLORS.lightText, 
        fontWeight: '900', 
        letterSpacing: 2,
        marginTop: 20 
    },

    // Form Section
    formSection: { 
        marginBottom: 20 
    },
    fieldGroup: { 
        marginBottom: 20 
    },
    fieldLabel: { 
        fontSize: 12, 
        fontWeight: '900', 
        color: COLORS.white, 
        marginBottom: 10, 
        letterSpacing: 1.5 
    },
    
    // Brutalist Inputs
    input: { 
        backgroundColor: COLORS.cardDark, 
        borderRadius: 20, 
        paddingVertical: 18, 
        paddingHorizontal: 20, 
        color: COLORS.white, 
        fontSize: 14, 
        fontWeight: '900', 
        borderWidth: 2, 
        borderColor: COLORS.borderColor 
    },

    // Password Container
    passwordContainer: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        backgroundColor: COLORS.cardDark, 
        borderRadius: 20, 
        borderWidth: 2, 
        borderColor: COLORS.borderColor, 
        paddingRight: 10 
    },
    passwordInput: { 
        flex: 1, 
        paddingVertical: 18, 
        paddingHorizontal: 20, 
        color: COLORS.white, 
        fontSize: 14, 
        fontWeight: '900' 
    },
    eyeIcon: { 
        padding: 10 
    },

    // Errors
    errorBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(229, 57, 53, 0.1)',
        borderWidth: 2,
        borderColor: COLORS.danger,
        paddingVertical: 14,
        paddingHorizontal: 16,
        borderRadius: 16,
        marginBottom: 25,
        gap: 12,
    },
    errorText: { 
        color: COLORS.danger, 
        fontSize: 12, 
        fontWeight: '900', 
        letterSpacing: 1, 
        flex: 1, 
        textTransform: 'uppercase' 
    },

    // Heavy Button
    button: {
        backgroundColor: COLORS.purple,
        paddingVertical: 20,
        borderRadius: 30,
        alignItems: 'center',
        marginBottom: 25
    },
    buttonDisabled: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor
    },
    buttonText: {
        color: COLORS.white,
        fontSize: 15,
        fontWeight: '900',
        letterSpacing: 2
    },

    // OR divider
    orContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 25
    },
    orLine: {
        flex: 1,
        height: 2,
        backgroundColor: COLORS.borderColor
    },
    orText: {
        color: COLORS.lightText,
        marginHorizontal: 15,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 2
    },

    // Google Sign-In button
    googleButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: COLORS.cardDark,
        paddingVertical: 18,
        borderRadius: 30,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        marginBottom: 25,
        minHeight: 44,
    },
    googleIcon: { marginRight: 10 },
    googleButtonText: {
        color: COLORS.white,
        fontSize: 15,
        fontWeight: '900',
        letterSpacing: 2
    },

    // Left-Aligned Links Stack
    linksContainer: {
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 15,
        marginTop: 10
    },
    linkText: {
        color: COLORS.lightText,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
        textDecorationLine: 'underline'
    },
    linkTextPrimary: {
        color: COLORS.purple,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
        textDecorationLine: 'underline'
    },
    linkDivider: {
        display: 'none'
    },

    cancelButton: {
        width: '100%',
        paddingVertical: 18,
        borderRadius: 30,
        alignItems: 'center',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    cancelButtonText: {
        color: COLORS.lightText,
        fontSize: 15,
        fontWeight: '900',
        letterSpacing: 2,
    },
});