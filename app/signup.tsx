import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';

export default function SignUpScreen() {
    const router = useRouter();
    const { signUp, isLoading } = useAuth();

    // Standard Form State
    const [username, setUsername] = useState('');
    const [firstName, setFirstName] = useState('');
    const [surname, setSurname] = useState('');
    const [email, setEmail] = useState('');
    const [dob, setDob] = useState('');
    const [agreed, setAgreed] = useState(false);

    // New Password State
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    // Real-time Password Validation Logic
    const hasLength = password.length >= 8;
    const hasUpper = /[A-Z]/.test(password);
    const hasLower = /[a-z]/.test(password);
    const hasNumber = /[0-9]/.test(password);
    const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(password);

    const isPasswordValid = hasLength && hasUpper && hasLower && hasNumber && hasSpecial;
    const passwordsMatch = password !== '' && password === confirmPassword;

    const handleSignUp = async () => {
        // Prevent submission if passwords fail criteria
        if (!isPasswordValid) {
            Alert.alert("Invalid Password", "Please ensure your password meets all requirements.");
            return;
        }
        if (!passwordsMatch) {
            Alert.alert("Passwords Don't Match", "Please ensure both passwords are exactly the same.");
            return;
        }

        const success = await signUp(username, email, password);
        if (success) {
            router.back();
        }
    };

    // Helper component for rendering requirement checklist
    const Requirement = ({ label, isValid }: { label: string, isValid: boolean }) => (
        <View style={styles.requirementRow}>
            <Ionicons name={isValid ? "checkmark-circle" : "ellipse-outline"} size={16} color={isValid ? "#4ade80" : "#777"} />
            <Text style={[styles.requirementText, isValid && { color: '#4ade80' }]}>{label}</Text>
        </View>
    );

    return (
        <View style={styles.container}>
            <LinearGradient colors={['#0f172a', '#000']} style={StyleSheet.absoluteFillObject} />

            <ScrollView contentContainerStyle={styles.content}>
                <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
                    <Ionicons name="arrow-back" size={28} color="#FFF" />
                </TouchableOpacity>

                <Text style={styles.title}>Create Account</Text>

                <TextInput placeholder="Username" placeholderTextColor="#777" style={styles.input} value={username} onChangeText={setUsername} autoCapitalize="none" />
                <TextInput placeholder="First Name" placeholderTextColor="#777" style={styles.input} value={firstName} onChangeText={setFirstName} />
                <TextInput placeholder="Surname" placeholderTextColor="#777" style={styles.input} value={surname} onChangeText={setSurname} />
                <TextInput placeholder="Email" placeholderTextColor="#777" style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
                <TextInput placeholder="Date of Birth (YYYY-MM-DD)" placeholderTextColor="#777" style={styles.input} value={dob} onChangeText={setDob} />

                {/* --- UPGRADED PASSWORD FIELD --- */}
                <View style={styles.passwordContainer}>
                    <TextInput
                        placeholder="Password"
                        placeholderTextColor="#777"
                        style={styles.passwordInput}
                        value={password}
                        onChangeText={setPassword}
                        secureTextEntry={!showPassword}
                        autoCapitalize="none"
                    />
                    <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                        <Ionicons name={showPassword ? "eye-off" : "eye"} size={22} color="#777" />
                    </TouchableOpacity>
                </View>

                {/* Password Requirements Checklist */}
                <View style={styles.requirementsContainer}>
                    <View style={styles.requirementsColumn}>
                        <Requirement label="8+ characters" isValid={hasLength} />
                        <Requirement label="1 uppercase" isValid={hasUpper} />
                        <Requirement label="1 lowercase" isValid={hasLower} />
                    </View>
                    <View style={styles.requirementsColumn}>
                        <Requirement label="1 number" isValid={hasNumber} />
                        <Requirement label="1 special char" isValid={hasSpecial} />
                    </View>
                </View>

                {/* --- CONFIRM PASSWORD FIELD --- */}
                <View style={[styles.passwordContainer, { marginBottom: 12 }]}>
                    <TextInput
                        placeholder="Confirm Password"
                        placeholderTextColor="#777"
                        style={styles.passwordInput}
                        value={confirmPassword}
                        onChangeText={setConfirmPassword}
                        secureTextEntry={!showConfirmPassword}
                        autoCapitalize="none"
                    />
                    <TouchableOpacity onPress={() => setShowConfirmPassword(!showConfirmPassword)} style={styles.eyeIcon}>
                        <Ionicons name={showConfirmPassword ? "eye-off" : "eye"} size={22} color="#777" />
                    </TouchableOpacity>
                </View>

                {/* Match Indicator */}
                {confirmPassword.length > 0 && (
                    <Text style={[styles.matchText, { color: passwordsMatch ? '#4ade80' : '#ef4444' }]}>
                        {passwordsMatch ? "Passwords match" : "Passwords do not match"}
                    </Text>
                )}

                <TouchableOpacity style={styles.imagePicker}>
                    <Ionicons name="image-outline" size={24} color="#FFF" />
                    <Text style={styles.imageText}>Upload Profile Picture</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.checkboxRow} onPress={() => setAgreed(!agreed)}>
                    <Ionicons name={agreed ? 'checkbox' : 'square-outline'} size={22} color="#FFF" />
                    <Text style={styles.checkboxText}>I agree to Terms, Privacy Policy & GDPR</Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={[
                        styles.button,
                        // Disable button if terms aren't agreed OR password isn't valid/matching
                        (!agreed || isLoading || !isPasswordValid || !passwordsMatch) && { opacity: 0.5 }
                    ]}
                    disabled={!agreed || isLoading || !isPasswordValid || !passwordsMatch}
                    onPress={handleSignUp}
                >
                    {isLoading ? <ActivityIndicator color="#000" /> : <Text style={styles.buttonText}>Sign Up</Text>}
                </TouchableOpacity>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000' },
    content: { padding: 20, paddingTop: 60 },
    backButton: { marginBottom: 20, alignSelf: 'flex-start' },
    title: { fontSize: 28, fontWeight: '800', color: '#FFF', marginBottom: 20 },

    // Standard Input
    input: { backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 12, padding: 14, marginBottom: 12, color: '#FFF' },

    // Password Specific Styles
    passwordContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255,255,255,0.05)',
        borderRadius: 12,
    },
    passwordInput: { flex: 1, padding: 14, color: '#FFF' },
    eyeIcon: { padding: 14 },

    // Requirements Styles
    requirementsContainer: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 15, paddingHorizontal: 5 },
    requirementsColumn: { flex: 1, gap: 4 },
    requirementRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    requirementText: { color: '#777', fontSize: 12 },
    matchText: { fontSize: 12, marginBottom: 12, paddingHorizontal: 5 },

    imagePicker: { flexDirection: 'row', alignItems: 'center', marginVertical: 10, gap: 10 },
    imageText: { color: '#FFF' },
    checkboxRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 15, gap: 10 },
    checkboxText: { color: '#BBB', flex: 1, fontSize: 13 },
    button: { backgroundColor: '#FFF', padding: 16, borderRadius: 14, alignItems: 'center', marginTop: 10 },
    buttonText: { color: '#000', fontWeight: '700' }
});