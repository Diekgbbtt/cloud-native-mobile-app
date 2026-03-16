import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/app/context/AuthContext'; // Make sure this path is correct!
import { useRouter } from 'expo-router';

export default function ProfileScreen() {
    const { user, signOut } = useAuth();
    const router = useRouter();

    // Custom logout handler to clear state AND force the router to move
    const handleLogout = () => {
        signOut();
        router.replace('/login');
    };

    return (
        <View style={styles.container}>
            <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />

            <View style={styles.header}>
                <TouchableOpacity onPress={() => router.back()} style={styles.closeBtn}>
                    <Ionicons name="close" size={28} color="#FFF" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Profile</Text>
                <View style={{ width: 28 }} /> {/* Spacer to keep title centered */}
            </View>

            <View style={styles.content}>
                <BlurView intensity={20} tint="dark" style={styles.profileCard}>
                    <Image source={{ uri: user?.avatar || 'https://i.pravatar.cc/150' }} style={styles.avatar} />
                    <Text style={styles.name}>{user?.name || 'User'}</Text>
                    {/* Updated to use the actual email from your JSON */}
                    <Text style={styles.email}>{user?.email || 'user@example.com'}</Text>
                </BlurView>

                {/* Updated to use the handleLogout function */}
                <TouchableOpacity onPress={handleLogout}>
                    <BlurView intensity={30} tint="dark" style={styles.logoutButton}>
                        <Text style={styles.logoutText}>Log Out</Text>
                    </BlurView>
                </TouchableOpacity>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000' },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 60, paddingHorizontal: 20, paddingBottom: 20 },
    closeBtn: { padding: 5 },
    headerTitle: { fontSize: 18, fontWeight: '700', color: '#FFF' },
    content: { flex: 1, paddingHorizontal: 20, paddingTop: 20 },
    profileCard: { borderRadius: 24, padding: 30, alignItems: 'center', marginBottom: 30, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
    avatar: { width: 100, height: 100, borderRadius: 50, marginBottom: 15 },
    name: { fontSize: 24, fontWeight: '700', color: '#FFF', marginBottom: 5 },
    email: { fontSize: 15, color: 'rgba(255,255,255,0.5)' },
    logoutButton: { borderRadius: 20, paddingVertical: 18, alignItems: 'center', borderWidth: 1, borderColor: '#ff4d4d33', backgroundColor: 'rgba(255,77,77,0.1)' },
    logoutText: { color: '#ff4d4d', fontSize: 16, fontWeight: '700' }
});