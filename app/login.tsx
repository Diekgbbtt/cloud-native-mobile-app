import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/app/context/AuthContext';
import { useRouter } from 'expo-router';

export default function LoginScreen() {
    const { signIn } = useAuth();
    const router = useRouter();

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
                        placeholder="Email" 
                        placeholderTextColor="rgba(255,255,255,0.4)" 
                        keyboardType="email-address"
                        autoCapitalize="none"
                    />
                    <View style={styles.divider} />
                    <TextInput 
                        style={styles.input} 
                        placeholder="Password" 
                        placeholderTextColor="rgba(255,255,255,0.4)" 
                        secureTextEntry
                    />
                </BlurView>

                <TouchableOpacity onPress={signIn} style={styles.button}>
                    <Text style={styles.buttonText}>Sign In</Text>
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
    header: { marginBottom: 40, alignItems: 'center' },
    title: { fontSize: 32, fontWeight: '800', color: '#FFF', marginBottom: 8 },
    subtitle: { fontSize: 16, color: 'rgba(255,255,255,0.6)' },
    inputCard: { borderRadius: 20, overflow: 'hidden', marginBottom: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
    input: { height: 60, paddingHorizontal: 20, color: '#FFF', fontSize: 16 },
    divider: { height: 1, backgroundColor: 'rgba(255,255,255,0.1)' },
    button: { backgroundColor: '#FFF', paddingVertical: 18, borderRadius: 20, alignItems: 'center' },
    buttonText: { color: '#000', fontSize: 16, fontWeight: '700' },
    signupLink: {marginTop: 20,alignItems: 'center'},
    signupText: {color: 'rgba(255,255,255,0.6)'},
    signupHighlight: {color: '#FFF',fontWeight: '700'}
});
