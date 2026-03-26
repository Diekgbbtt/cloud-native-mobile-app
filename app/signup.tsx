import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';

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
    warning: '#F5A623',
    success: '#8B2CFF' 
};

export default function SignUpScreen() {
    const router = useRouter();
    const { signUp, isLoading } = useAuth();

    // Form State
    const [username, setUsername] = useState('');
    const [firstName, setFirstName] = useState('');
    const [surname, setSurname] = useState('');
    const [email, setEmail] = useState('');
    const [dob, setDob] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState('');

    // Password strength check
    const getPasswordStrength = () => {
        let strength = 0;
        if (password.length >= 8) strength++;
        if (/[A-Z]/.test(password)) strength++;
        if (/[0-9]/.test(password)) strength++;
        return strength;
    };

    const passwordStrength = getPasswordStrength();
    const isFormValid = username && firstName && surname && email && dob && password && passwordStrength === 3;

    const handleSignUp = async () => {
        setError('');
        if (!isFormValid) {
            setError('COMPLETE ALL FIELDS & MEET PASSWORD SEC LEVEL.');
            return;
        }

        try {
            // 1. Await the AWS Sign Up call
            await signUp(username, email, password);
            
            // 2. If successful, push them directly to the Login screen!
            // We use 'replace' instead of 'push' so they can't accidentally hit 
            // the hardware back button and return to this filled-out form.
            router.replace('/login');

        } catch (err: any) {
            // Catch any AWS errors (like "Username already exists")
            setError(err.message || 'SYSTEM ERROR. INITIALIZATION FAILED.');
        }
    };

    return (
        <View style={styles.container}>
            <KeyboardAvoidingView 
                style={{ flex: 1 }} 
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            >
                <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                    
                    {/* Header */}
                    <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
                        <Ionicons name="arrow-back" size={32} color={COLORS.white} />
                    </TouchableOpacity>

                    {/* LOUD TITLE */}
                    <View style={styles.titleSection}>
                        <Text style={styles.title}>JOIN /</Text>
                        <Text style={styles.titleHighlight}>THE BUBBLE</Text>
                    </View>
                    <Text style={styles.subtitle}>INITIALIZE YOUR ACCOUNT.</Text>

                    {/* Brutalist Error Box */}
                    {error ? (
                        <View style={styles.errorBox}>
                            <Ionicons name="warning" size={20} color={COLORS.danger} />
                            <Text style={styles.errorText}>{error}</Text>
                        </View>
                    ) : null}

                    {/* FORM SECTION */}
                    <View style={styles.formSection}>
                        
                        <View style={styles.fieldGroup}>
                            <Text style={styles.label}>USERNAME</Text>
                            <TextInput
                                placeholder="YOUR_HANDLE"
                                placeholderTextColor={COLORS.greyText}
                                style={styles.input}
                                value={username}
                                onChangeText={setUsername}
                                autoCapitalize="none"
                            />
                        </View>

                        <View style={styles.twoColumnRow}>
                            <View style={[styles.fieldGroup, { flex: 1, marginRight: 15 }]}>
                                <Text style={styles.label}>FIRST NAME</Text>
                                <TextInput
                                    placeholder="JOHN"
                                    placeholderTextColor={COLORS.greyText}
                                    style={styles.input}
                                    value={firstName}
                                    onChangeText={setFirstName}
                                />
                            </View>
                            <View style={[styles.fieldGroup, { flex: 1 }]}>
                                <Text style={styles.label}>LAST NAME</Text>
                                <TextInput
                                    placeholder="DOE"
                                    placeholderTextColor={COLORS.greyText}
                                    style={styles.input}
                                    value={surname}
                                    onChangeText={setSurname}
                                />
                            </View>
                        </View>

                        <View style={styles.fieldGroup}>
                            <Text style={styles.label}>EMAIL ADDRESS</Text>
                            <TextInput
                                placeholder="USER@NODE.COM"
                                placeholderTextColor={COLORS.greyText}
                                style={styles.input}
                                value={email}
                                onChangeText={setEmail}
                                autoCapitalize="none"
                                keyboardType="email-address"
                            />
                        </View>

                        <View style={styles.fieldGroup}>
                            <Text style={styles.label}>DATE OF BIRTH</Text>
                            <TextInput
                                placeholder="YYYY-MM-DD"
                                placeholderTextColor={COLORS.greyText}
                                style={styles.input}
                                value={dob}
                                onChangeText={setDob}
                            />
                        </View>

                        {/* BRUTALIST PASSWORD SECTION */}
                        <View style={styles.fieldGroup}>
                            <View style={styles.labelRow}>
                                <Text style={styles.label}>SECURITY KEY</Text>
                                <Text style={[
                                    styles.strengthText,
                                    { color: passwordStrength === 3 ? COLORS.success : passwordStrength === 2 ? COLORS.warning : COLORS.danger }
                                ]}>
                                    {passwordStrength === 0 ? 'STATUS: PENDING' : passwordStrength === 1 ? 'STATUS: WEAK' : passwordStrength === 2 ? 'STATUS: ACCEPTABLE' : 'STATUS: OPTIMAL'}
                                </Text>
                            </View>

                            <View style={styles.passwordContainer}>
                                <TextInput
                                    placeholder="8+ CHARS / UPPERCASE / NUMBER"
                                    placeholderTextColor={COLORS.greyText}
                                    style={styles.passwordInput}
                                    value={password}
                                    onChangeText={setPassword}
                                    secureTextEntry={!showPassword}
                                    autoCapitalize="none"
                                />
                                <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                                    <Ionicons name={showPassword ? 'eye-off' : 'eye'} size={24} color={COLORS.lightText} />
                                </TouchableOpacity>
                            </View>

                            {/* Segmented Strength Blocks */}
                            <View style={styles.strengthBlocksContainer}>
                                <View style={[styles.strengthBlock, passwordStrength >= 1 && { backgroundColor: COLORS.danger, borderColor: COLORS.danger }]} />
                                <View style={[styles.strengthBlock, passwordStrength >= 2 && { backgroundColor: COLORS.warning, borderColor: COLORS.warning }]} />
                                <View style={[styles.strengthBlock, passwordStrength >= 3 && { backgroundColor: COLORS.success, borderColor: COLORS.success }]} />
                            </View>
                        </View>
                    </View>

                    {/* HEAVY CTA BUTTON */}
                    <TouchableOpacity
                        style={[styles.button, !isFormValid && styles.buttonDisabled]}
                        disabled={!isFormValid || isLoading}
                        onPress={handleSignUp}
                    >
                        {isLoading ? (
                            <ActivityIndicator color={COLORS.background} size="small" />
                        ) : (
                            <Text style={styles.buttonText}>CREATE ACCOUNT</Text>
                        )}
                    </TouchableOpacity>

                    {/* LOGIN LINK */}
                    <View style={styles.loginLinkSection}>
                        <Text style={styles.loginLinkText}>ALREADY PART OF BUBBLE </Text>
                        <TouchableOpacity onPress={() => router.push('/login')}>
                            <Text style={styles.loginLink}>LOGIN</Text>
                        </TouchableOpacity>
                    </View>

                </ScrollView>
            </KeyboardAvoidingView>
        </View>
    );
}

// ==========================================
// BOLD & ROUNDED STYLES
// ==========================================
const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    content: {
        paddingHorizontal: 20,
        paddingTop: Platform.OS === 'ios' ? 60 : 40,
        paddingBottom: 50,
    },
    backButton: {
        marginBottom: 30,
        alignSelf: 'flex-start'
    },

    // LOUD TITLE
    titleSection: {
        marginBottom: 5,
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
        marginTop: -10
    },
    subtitle: {
        fontSize: 13,
        color: COLORS.lightText,
        fontWeight: '900',
        marginBottom: 30,
        letterSpacing: 2,
    },

    // Brutalist Error Box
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

    formSection: {
        marginBottom: 30,
    },
    fieldGroup: {
        marginBottom: 20,
    },
    twoColumnRow: {
        flexDirection: 'row',
    },
    label: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.white,
        marginBottom: 10,
        letterSpacing: 1.5,
    },
    
    // Squircle Inputs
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

    // Password Specific
    labelRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 10,
    },
    strengthText: {
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 1,
    },
    passwordContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: COLORS.cardDark,
        borderRadius: 20,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingRight: 10,
        marginBottom: 12,
    },
    passwordInput: {
        flex: 1,
        paddingVertical: 18,
        paddingHorizontal: 20,
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '900',
    },
    eyeIcon: {
        padding: 10,
    },

    // Segmented Password Blocks
    strengthBlocksContainer: {
        flexDirection: 'row',
        gap: 8,
    },
    strengthBlock: {
        flex: 1,
        height: 12,
        borderRadius: 6,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.background,
    },

    // Huge Pill Button
    button: {
        backgroundColor: COLORS.purple,
        borderRadius: 30,
        paddingVertical: 20,
        alignItems: 'center',
        marginBottom: 25,
    },
    buttonDisabled: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    buttonText: {
        color: COLORS.background, // Black text on purple button
        fontSize: 15,
        fontWeight: '900',
        letterSpacing: 2,
    },

    // Login Link
    loginLinkSection: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        flexWrap: 'wrap'
    },
    loginLinkText: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1,
    },
    loginLink: {
        color: COLORS.purple,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1,
        textDecorationLine: 'underline'
    },
});