import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/app/context/AuthContext';
import { useRouter } from 'expo-router';

export default function LoginScreen() {
    const { signIn, verifyAndSignIn, isLoading } = useAuth();
    const router = useRouter();

    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');

    // UI State
    const [showPassword, setShowPassword] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const [needsVerification, setNeedsVerification] = useState(false);

    const handleSignIn = async () => {
        // 1. Local Validation: Don't bother AWS if fields are empty
        if (!username.trim() || !password.trim()) {
            setErrorMessage("Please enter both your username and password.");
            return;
        }

        // 2. Clear previous errors and attempt login
        setErrorMessage('');
        const result = await signIn(username, password);

        // 3. Handle the response
        if (result?.needsVerification) {
            setNeedsVerification(true);
        } else if (result?.success === false) {
            setErrorMessage("Incorrect username or password. Please try again.");
        }
    };

    const handleVerify = async () => {
        setErrorMessage('');
        const success = await verifyAndSignIn(username, password);
        if (!success) {
            setErrorMessage("Verification failed. Please check your connection.");
        }
    };

    // ==========================================
    // VERIFICATION UI
    // ==========================================
    if (needsVerification) {
        return (
            <View style={styles.container}>
                <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />
                <View style={styles.verifyContainer}>
                    <Ionicons name="mail-unread-outline" size={80} color="#FFF" style={{ marginBottom: 20 }} />
                    <Text style={styles.title}>Verify Account</Text>
                    <Text style={styles.subtitle}>
                        Your account is currently unconfirmed. Click below to verify {username} and enter Bubble.
                    </Text>

                    {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

                    <TouchableOpacity
                        style={[styles.button, { marginTop: 40, width: '100%' }]}
                        onPress={handleVerify}
                        disabled={isLoading}
                    >
                        {isLoading ? <ActivityIndicator color="#000" /> : <Text style={styles.buttonText}>Verify & Enter</Text>}
                    </TouchableOpacity>
                </View>
            </View>
        );
    }

    // ==========================================
    // NORMAL LOGIN UI
    // ==========================================
    return (
        <View style={styles.container}>
            <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.content}>
                <View style={styles.header}>
                    <Text style={styles.title}>Welcome to Bubble</Text>
                    <Text style={styles.subtitle}>Your inner circle, unfiltered.</Text>
                </View>

                <BlurView intensity={20} tint="dark" style={styles.inputCard}>
                    <TextInput
                        style={styles.input}
                        placeholder="Username"
                        placeholderTextColor="rgba(255,255,255,0.4)"
                        autoCapitalize="none"
                        value={username}
                        onChangeText={(text) => {
                            setUsername(text);
                            setErrorMessage(''); // Clear error when user types
                        }}
                    />
                    <View style={styles.divider} />

                    {/* --- UPGRADED PASSWORD ROW --- */}
                    <View style={styles.passwordRow}>
                        <TextInput
                            style={styles.passwordInput}
                            placeholder="Password"
                            placeholderTextColor="rgba(255,255,255,0.4)"
                            secureTextEntry={!showPassword}
                            autoCapitalize="none"
                            value={password}
                            onChangeText={(text) => {
                                setPassword(text);
                                setErrorMessage(''); // Clear error when user types
                            }}
                        />
                        <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                            <Ionicons name={showPassword ? "eye-off" : "eye"} size={22} color="rgba(255,255,255,0.4)" />
                        </TouchableOpacity>
                    </View>
                </BlurView>

                {/* --- INLINE ERROR MESSAGE --- */}
                {errorMessage ? (
                    <Text style={styles.errorText}>{errorMessage}</Text>
                ) : null}

                <TouchableOpacity
                    onPress={handleSignIn}
                    style={[styles.button, isLoading && { opacity: 0.7 }]}
                    disabled={isLoading}
                >
                    {isLoading ? <ActivityIndicator color="#000" /> : <Text style={styles.buttonText}>Sign In</Text>}
                </TouchableOpacity>

                <TouchableOpacity onPress={() => router.push('/signup')} style={styles.signupLink}>
                    <Text style={styles.signupText}>
                        Don’t have an account? <Text style={styles.signupHighlight}>Sign Up</Text>
                    </Text>
                </TouchableOpacity>
            </KeyboardAvoidingView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000' },
    content: { flex: 1, justifyContent: 'center', paddingHorizontal: 20 },
    verifyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 40 },
    header: { marginBottom: 40, alignItems: 'center' },
    title: { fontSize: 32, fontWeight: '800', color: '#FFF', marginBottom: 8, textAlign: 'center' },
    subtitle: { fontSize: 16, color: 'rgba(255,255,255,0.6)', textAlign: 'center' },

    // Inputs
    inputCard: { borderRadius: 20, overflow: 'hidden', marginBottom: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
    input: { height: 60, paddingHorizontal: 20, color: '#FFF', fontSize: 16 },
    divider: { height: 1, backgroundColor: 'rgba(255,255,255,0.1)' },

    // Password Row
    passwordRow: { flexDirection: 'row', alignItems: 'center' },
    passwordInput: { flex: 1, height: 60, paddingLeft: 20, color: '#FFF', fontSize: 16 },
    eyeIcon: { paddingHorizontal: 20, height: 60, justifyContent: 'center' },

    // Errors
    errorText: { color: '#ef4444', textAlign: 'center', marginBottom: 15, fontWeight: '600' },

    // Buttons
    button: { backgroundColor: '#FFF', paddingVertical: 18, borderRadius: 20, alignItems: 'center' },
    buttonText: { color: '#000', fontSize: 16, fontWeight: '700' },
    signupLink: {marginTop: 20,alignItems: 'center'},
    signupText: {color: 'rgba(255,255,255,0.6)'},
    signupHighlight: {color: '#FFF',fontWeight: '700'}
});