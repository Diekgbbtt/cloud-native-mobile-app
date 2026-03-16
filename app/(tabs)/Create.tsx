import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';

export default function CreateScreen() {
    const router = useRouter();
    const [activeTab, setActiveTab] = useState<'post' | 'event'>('post');

    return (
        <View style={styles.container}>
            {/* Background Gradient */}
            <LinearGradient
                colors={['#0f172a', '#000000']}
                style={StyleSheet.absoluteFillObject}
            />

            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            >
                {/* Header */}
                <View style={styles.header}>
                    <TouchableOpacity onPress={() => router.back()} style={styles.headerButton}>
                        <Text style={styles.cancelText}>Cancel</Text>
                    </TouchableOpacity>
                    <Text style={styles.headerTitle}>New {activeTab === 'post' ? 'Post' : 'Event'}</Text>
                    <TouchableOpacity style={styles.headerButton}>
                        <Text style={styles.shareText}>Share</Text>
                    </TouchableOpacity>
                </View>

                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

                    {/* Glassy Toggle Switch */}
                    <BlurView intensity={30} tint="dark" style={styles.toggleContainer}>
                        <TouchableOpacity
                            style={[styles.toggleButton, activeTab === 'post' && styles.activeToggle]}
                            onPress={() => setActiveTab('post')}
                        >
                            <Text style={[styles.toggleText, activeTab === 'post' && styles.activeToggleText]}>Post</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.toggleButton, activeTab === 'event' && styles.activeToggle]}
                            onPress={() => setActiveTab('event')}
                        >
                            <Text style={[styles.toggleText, activeTab === 'event' && styles.activeToggleText]}>Event</Text>
                        </TouchableOpacity>
                    </BlurView>

                    {/* Media Upload Placeholder */}
                    <TouchableOpacity>
                        <BlurView intensity={20} tint="dark" style={styles.mediaPlaceholder}>
                            <Ionicons name="camera-outline" size={40} color="rgba(255,255,255,0.4)" />
                            <Text style={styles.mediaText}>Tap to add photo or video</Text>
                        </BlurView>
                    </TouchableOpacity>

                    {/* Standard Input: Caption */}
                    <BlurView intensity={20} tint="dark" style={styles.inputCard}>
                        <TextInput
                            style={styles.textArea}
                            placeholder="Write a caption..."
                            placeholderTextColor="rgba(255,255,255,0.4)"
                            multiline
                            maxLength={300}
                        />
                    </BlurView>

                    {/* Extra Inputs ONLY for Events */}
                    {activeTab === 'event' && (
                        <View style={styles.eventInputsContainer}>
                            <Text style={styles.sectionLabel}>Event Details</Text>

                            <BlurView intensity={20} tint="dark" style={styles.inputRow}>
                                <Ionicons name="text-outline" size={20} color="rgba(255,255,255,0.5)" style={styles.inputIcon} />
                                <TextInput
                                    style={styles.textInput}
                                    placeholder="Event Title"
                                    placeholderTextColor="rgba(255,255,255,0.4)"
                                />
                            </BlurView>

                            <BlurView intensity={20} tint="dark" style={styles.inputRow}>
                                <Ionicons name="location-outline" size={20} color="rgba(255,255,255,0.5)" style={styles.inputIcon} />
                                <TextInput
                                    style={styles.textInput}
                                    placeholder="Location (e.g., Blue Bottle Coffee)"
                                    placeholderTextColor="rgba(255,255,255,0.4)"
                                />
                            </BlurView>

                            <View style={styles.halfRow}>
                                <BlurView intensity={20} tint="dark" style={[styles.inputRow, { flex: 1, marginRight: 10 }]}>
                                    <Ionicons name="calendar-outline" size={20} color="rgba(255,255,255,0.5)" style={styles.inputIcon} />
                                    <TextInput
                                        style={styles.textInput}
                                        placeholder="Today"
                                        placeholderTextColor="rgba(255,255,255,0.4)"
                                    />
                                </BlurView>

                                <BlurView intensity={20} tint="dark" style={[styles.inputRow, { flex: 1 }]}>
                                    <Ionicons name="time-outline" size={20} color="rgba(255,255,255,0.5)" style={styles.inputIcon} />
                                    <TextInput
                                        style={styles.textInput}
                                        placeholder="8:00 AM"
                                        placeholderTextColor="rgba(255,255,255,0.4)"
                                    />
                                </BlurView>
                            </View>
                        </View>
                    )}

                </ScrollView>
            </KeyboardAvoidingView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000' },
    scrollContent: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 60 },

    // Header
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 60, paddingHorizontal: 20, paddingBottom: 15, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.05)' },
    headerButton: { minWidth: 60 },
    cancelText: { color: '#FFF', fontSize: 16 },
    headerTitle: { color: '#FFF', fontSize: 18, fontWeight: '700' },
    shareText: { color: '#4da6ff', fontSize: 16, fontWeight: '600', textAlign: 'right' },

    // Toggle
    toggleContainer: { flexDirection: 'row', borderRadius: 20, padding: 4, marginBottom: 25, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.05)' },
    toggleButton: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 16 },
    activeToggle: { backgroundColor: 'rgba(255,255,255,0.15)' },
    toggleText: { color: 'rgba(255,255,255,0.5)', fontSize: 15, fontWeight: '600' },
    activeToggleText: { color: '#FFF' },

    // Media
    mediaPlaceholder: { height: 280, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginBottom: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', borderStyle: 'dashed'},
    mediaText: { color: 'rgba(255,255,255,0.4)', marginTop: 12, fontSize: 15, fontWeight: '500' },

    // Inputs
    inputCard: { borderRadius: 20, padding: 15, marginBottom: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
    textArea: { color: '#FFF', fontSize: 16, minHeight: 80, textAlignVertical: 'top' },

    // Event specific
    eventInputsContainer: { marginTop: 10 },
    sectionLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 13, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10, marginLeft: 5 },
    inputRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, paddingHorizontal: 15, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', height: 55 },
    inputIcon: { marginRight: 12 },
    textInput: { flex: 1, color: '#FFF', fontSize: 15 },
    halfRow: { flexDirection: 'row', justifyContent: 'space-between' }
});