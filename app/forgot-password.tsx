import React, { useState } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    KeyboardAvoidingView, Platform, ActivityIndicator, ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { getApiBaseUrl } from '@/constants/apiUrl';

const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    danger: '#E53935',
};

type Step = 'email' | 'code' | 'password';

export default function ForgotPasswordScreen() {
    const router = useRouter();

    const [step, setStep] = useState<Step>('email');
    const [email, setEmail] = useState('');
    const [code, setCode] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const handleSendCode = async () => {
        if (!email.trim()) {
            setErrorMessage('ENTER YOUR EMAIL ADDRESS.');
            return;
        }
        setErrorMessage('');
        setIsLoading(true);
        try {
            const res = await fetch(`${getApiBaseUrl()}/user/send-password-reset`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: email.trim() }),
            });
            const data = await res.json();
            if (!res.ok) {
                setErrorMessage(data.detail || 'FAILED TO SEND RESET CODE.');
                return;
            }
            setStep('code');
        } catch {
            setErrorMessage('NETWORK ERROR. TRY AGAIN.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleVerifyCode = async () => {
        if (!code.trim()) {
            setErrorMessage('ENTER THE CODE FROM YOUR EMAIL.');
            return;
        }
        setErrorMessage('');
        setStep('password');
    };

    const handleResetPassword = async () => {
        if (!newPassword.trim()) {
            setErrorMessage('ENTER A NEW PASSWORD.');
            return;
        }
        if (newPassword.length < 8) {
            setErrorMessage('PASSWORD MUST BE AT LEAST 8 CHARACTERS.');
            return;
        }
        setErrorMessage('');
        setIsLoading(true);
        try {
            const res = await fetch(`${getApiBaseUrl()}/user/reset-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: email.trim(), code: code.trim(), new_password: newPassword }),
            });
            const data = await res.json();
            if (!res.ok) {
                setErrorMessage(data.detail || 'RESET FAILED. TRY AGAIN.');
                return;
            }
            router.replace('/login');
        } catch {
            setErrorMessage('NETWORK ERROR. TRY AGAIN.');
        } finally {
            setIsLoading(false);
        }
    };

    const renderStep = () => {
        if (step === 'email') {
            return (
                <>
                    <View style={styles.iconBox}>
                        <Ionicons name="lock-open" size={40} color={COLORS.purple} />
                    </View>
                    <Text style={styles.title}>RESET /</Text>
                    <Text style={styles.titleHighlight}>PASSWORD</Text>
                    <Text style={styles.subtitle}>
                        ENTER YOUR EMAIL ADDRESS AND WE'LL SEND YOU A RESET CODE.
                    </Text>

                    <View style={styles.fieldGroup}>
                        <Text style={styles.fieldLabel}>EMAIL ADDRESS</Text>
                        <TextInput
                            style={styles.input}
                            placeholder="user@example.com"
                            placeholderTextColor={COLORS.greyText}
                            autoCapitalize="none"
                            keyboardType="email-address"
                            value={email}
                            onChangeText={(t) => { setEmail(t); setErrorMessage(''); }}
                        />
                    </View>

                    {errorMessage ? <ErrorBox message={errorMessage} /> : null}

                    <TouchableOpacity
                        style={[styles.button, (!email.trim() || isLoading) && styles.buttonDisabled]}
                        onPress={handleSendCode}
                        disabled={!email.trim() || isLoading}
                    >
                        {isLoading
                            ? <ActivityIndicator color={COLORS.background} />
                            : <Text style={styles.buttonText}>SEND RESET CODE</Text>}
                    </TouchableOpacity>
                </>
            );
        }

        if (step === 'code') {
            return (
                <>
                    <View style={styles.iconBox}>
                        <Ionicons name="mail" size={40} color={COLORS.purple} />
                    </View>
                    <Text style={styles.title}>VERIFY /</Text>
                    <Text style={styles.titleHighlight}>CODE</Text>
                    <Text style={styles.subtitle}>
                        ENTER THE 6-DIGIT CODE SENT TO YOUR EMAIL ADDRESS.
                    </Text>

                    <View style={styles.fieldGroup}>
                        <Text style={styles.fieldLabel}>RESET CODE</Text>
                        <TextInput
                            style={styles.input}
                            placeholder="000000"
                            placeholderTextColor={COLORS.greyText}
                            keyboardType="number-pad"
                            maxLength={6}
                            value={code}
                            onChangeText={(t) => { setCode(t); setErrorMessage(''); }}
                        />
                    </View>

                    {errorMessage ? <ErrorBox message={errorMessage} /> : null}

                    <TouchableOpacity
                        style={[styles.button, (!code.trim() || isLoading) && styles.buttonDisabled]}
                        onPress={handleVerifyCode}
                        disabled={!code.trim() || isLoading}
                    >
                        <Text style={styles.buttonText}>CONFIRM CODE</Text>
                    </TouchableOpacity>
                </>
            );
        }

        return (
            <>
                <View style={styles.iconBox}>
                    <Ionicons name="key" size={40} color={COLORS.purple} />
                </View>
                <Text style={styles.title}>NEW /</Text>
                <Text style={styles.titleHighlight}>PASSWORD</Text>
                <Text style={styles.subtitle}>
                    ENTER YOUR NEW PASSWORD BELOW.
                </Text>

                <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>NEW PASSWORD</Text>
                    <View style={styles.passwordContainer}>
                        <TextInput
                            style={styles.passwordInput}
                            placeholder="8+ CHARS / UPPERCASE / NUMBER"
                            placeholderTextColor={COLORS.greyText}
                            secureTextEntry={!showPassword}
                            autoCapitalize="none"
                            value={newPassword}
                            onChangeText={(t) => { setNewPassword(t); setErrorMessage(''); }}
                        />
                        <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                            <Ionicons name={showPassword ? 'eye-off' : 'eye'} size={24} color={COLORS.lightText} />
                        </TouchableOpacity>
                    </View>
                </View>

                {errorMessage ? <ErrorBox message={errorMessage} /> : null}

                <TouchableOpacity
                    style={[styles.button, (!newPassword.trim() || isLoading) && styles.buttonDisabled]}
                    onPress={handleResetPassword}
                    disabled={!newPassword.trim() || isLoading}
                >
                    {isLoading
                        ? <ActivityIndicator color={COLORS.background} />
                        : <Text style={styles.buttonText}>SET NEW PASSWORD</Text>}
                </TouchableOpacity>
            </>
        );
    };

    return (
        <View style={styles.container}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
                <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                    <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
                        <Ionicons name="arrow-back" size={32} color={COLORS.white} />
                    </TouchableOpacity>

                    {renderStep()}

                    <TouchableOpacity style={styles.cancelButton} onPress={() => router.back()} disabled={isLoading}>
                        <Text style={styles.cancelButtonText}>CANCEL</Text>
                    </TouchableOpacity>
                </ScrollView>
            </KeyboardAvoidingView>
        </View>
    );
}

function ErrorBox({ message }: { message: string }) {
    return (
        <View style={styles.errorBox}>
            <Ionicons name="warning" size={20} color={COLORS.danger} />
            <Text style={styles.errorText}>{message}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.background },
    content: {
        paddingHorizontal: 20,
        paddingTop: Platform.OS === 'ios' ? 60 : 40,
        paddingBottom: 50,
    },
    backButton: { marginBottom: 30, alignSelf: 'flex-start' },

    iconBox: {
        width: 80,
        height: 80,
        borderRadius: 20,
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 30,
    },
    title: { fontSize: 52, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: { fontSize: 52, fontWeight: '900', color: COLORS.purple, letterSpacing: -2, marginTop: -10 },
    subtitle: { fontSize: 13, color: COLORS.lightText, fontWeight: '900', letterSpacing: 2, marginTop: 20, marginBottom: 30 },

    fieldGroup: { marginBottom: 20 },
    fieldLabel: { fontSize: 12, fontWeight: '900', color: COLORS.white, marginBottom: 10, letterSpacing: 1.5 },
    input: {
        backgroundColor: COLORS.cardDark,
        borderRadius: 20,
        paddingVertical: 18,
        paddingHorizontal: 20,
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '900',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    passwordContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: COLORS.cardDark,
        borderRadius: 20,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingRight: 10,
    },
    passwordInput: { flex: 1, paddingVertical: 18, paddingHorizontal: 20, color: COLORS.white, fontSize: 14, fontWeight: '900' },
    eyeIcon: { padding: 10 },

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
    errorText: { color: COLORS.danger, fontSize: 12, fontWeight: '900', letterSpacing: 1, flex: 1, textTransform: 'uppercase' },

    button: {
        backgroundColor: COLORS.purple,
        paddingVertical: 20,
        borderRadius: 30,
        alignItems: 'center',
        marginBottom: 20,
    },
    buttonDisabled: { backgroundColor: COLORS.cardDark, borderWidth: 2, borderColor: COLORS.borderColor },
    buttonText: { color: COLORS.white, fontSize: 15, fontWeight: '900', letterSpacing: 2 },

    cancelButton: {
        paddingVertical: 18,
        borderRadius: 30,
        alignItems: 'center',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    cancelButtonText: { color: COLORS.lightText, fontSize: 15, fontWeight: '900', letterSpacing: 2 },
});
