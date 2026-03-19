import React, { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    ScrollView,
    Image
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

export default function SignUpScreen() {
    const router = useRouter();

    const [agreed, setAgreed] = useState(false);

    return (
        <View style={styles.container}>
            <LinearGradient colors={['#0f172a', '#000']} style={StyleSheet.absoluteFillObject} />

            <ScrollView contentContainerStyle={styles.content}>

                <Text style={styles.title}>Create Account</Text>

                {/* Inputs */}
                <TextInput placeholder="Username" placeholderTextColor="#777" style={styles.input} />
                <TextInput placeholder="First Name" placeholderTextColor="#777" style={styles.input} />
                <TextInput placeholder="Surname" placeholderTextColor="#777" style={styles.input} />
                <TextInput placeholder="Email" placeholderTextColor="#777" style={styles.input} />
                <TextInput placeholder="Password" secureTextEntry placeholderTextColor="#777" style={styles.input} />
                <TextInput placeholder="Date of Birth (YYYY-MM-DD)" placeholderTextColor="#777" style={styles.input} />

                {/* Profile Image */}
                <TouchableOpacity style={styles.imagePicker}>
                    <Ionicons name="image-outline" size={24} color="#FFF" />
                    <Text style={styles.imageText}>Upload Profile Picture</Text>
                </TouchableOpacity>

                {/* Location Permission */}
                <TouchableOpacity style={styles.permissionBox}>
                    <Ionicons name="location-outline" size={20} color="#FFF" />
                    <Text style={styles.permissionText}>Enable Location Access</Text>
                </TouchableOpacity>

                {/* Agreement */}
                <TouchableOpacity
                    style={styles.checkboxRow}
                    onPress={() => setAgreed(!agreed)}
                >
                    <Ionicons
                        name={agreed ? 'checkbox' : 'square-outline'}
                        size={22}
                        color="#FFF"
                    />
                    <Text style={styles.checkboxText}>
                        I agree to Terms, Privacy Policy & GDPR
                    </Text>
                </TouchableOpacity>

                {/* Sign Up Button */}
                <TouchableOpacity
                    style={[styles.button, !agreed && { opacity: 0.5 }]}
                    disabled={!agreed}
                    onPress={() => router.push('/welcome')}
                >
                    <Text style={styles.buttonText}>Sign Up</Text>
                </TouchableOpacity>

            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000' },
    content: { padding: 20, paddingTop: 60 },

    title: {
        fontSize: 28,
        fontWeight: '800',
        color: '#FFF',
        marginBottom: 20
    },

    input: {
        backgroundColor: 'rgba(255,255,255,0.05)',
        borderRadius: 12,
        padding: 14,
        marginBottom: 12,
        color: '#FFF'
    },

    imagePicker: {
        flexDirection: 'row',
        alignItems: 'center',
        marginVertical: 10,
        gap: 10
    },

    imageText: {
        color: '#FFF'
    },

    permissionBox: {
        flexDirection: 'row',
        alignItems: 'center',
        marginVertical: 10,
        gap: 10
    },

    permissionText: {
        color: '#FFF'
    },

    checkboxRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginVertical: 15,
        gap: 10
    },

    checkboxText: {
        color: '#BBB',
        flex: 1
    },

    button: {
        backgroundColor: '#FFF',
        padding: 16,
        borderRadius: 14,
        alignItems: 'center',
        marginTop: 10
    },

    buttonText: {
        color: '#000',
        fontWeight: '700'
    }
});