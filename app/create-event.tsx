import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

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

export default function CreateEventScreen() {
    const router = useRouter();
    const [title, setTitle] = useState('');
    const [location, setLocation] = useState('');
    const [time, setTime] = useState('');

    const isReady = title && location && time;

    return (
        <View style={styles.container}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
                
                {/* Header */}
                <View style={styles.header}>
                    <TouchableOpacity onPress={() => router.back()} style={styles.closeButton}>
                        <Ionicons name="close" size={32} color={COLORS.white} />
                    </TouchableOpacity>
                </View>

                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                    
                    {/* Massive Typography Header */}
                    <View style={styles.titleSection}>
                        <Text style={styles.title}>LIVE /</Text>
                        <Text style={styles.titleHighlight}>PING</Text>
                        <Text style={styles.subtitle}>REQUEST SPONTANEOUS GATHERING.</Text>
                    </View>

                    {/* Brutalist Warning Box */}
                    <View style={styles.warningBox}>
                        <Ionicons name="flash" size={18} color={COLORS.background} />
                        <Text style={styles.warningText}>PINGS SEND IMMEDIATE PUSH NOTIFICATIONS TO YOUR CIRCLE.</Text>
                    </View>

                    {/* Event Form */}
                    <View style={styles.formSection}>
                        <View style={styles.fieldGroup}>
                            <Text style={styles.label}>WHAT ARE WE DOING?</Text>
                            <TextInput
                                style={styles.input}
                                placeholder="E.G. COFFEE, DRINKS, RUN"
                                placeholderTextColor={COLORS.greyText}
                                value={title}
                                onChangeText={setTitle}
                            />
                        </View>

                        <View style={styles.fieldGroup}>
                            <Text style={styles.label}>COORDINATES (WHERE)</Text>
                            <TextInput
                                style={styles.input}
                                placeholder="E.G. BLUE BOTTLE CAFE"
                                placeholderTextColor={COLORS.greyText}
                                value={location}
                                onChangeText={setLocation}
                            />
                        </View>

                        <View style={styles.fieldGroup}>
                            <Text style={styles.label}>ETA (WHEN)</Text>
                            <TextInput
                                style={styles.input}
                                placeholder="E.G. IN 15 MINS, 8:00 PM"
                                placeholderTextColor={COLORS.greyText}
                                value={time}
                                onChangeText={setTime}
                            />
                        </View>
                    </View>

                </ScrollView>

                {/* Fixed Bottom Button */}
                <View style={styles.footer}>
                    <TouchableOpacity 
                        style={[styles.button, !isReady && styles.buttonDisabled]} 
                        disabled={!isReady}
                        onPress={() => router.back()} // Mocking a submit action
                    >
                        <Ionicons name="flash" size={20} color={isReady ? COLORS.background : COLORS.lightText} style={{ marginRight: 8 }} />
                        <Text style={[styles.buttonText, !isReady && { color: COLORS.lightText }]}>SEND PING</Text>
                    </TouchableOpacity>
                </View>

            </KeyboardAvoidingView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.background },
    header: { paddingHorizontal: 20, paddingTop: Platform.OS === 'ios' ? 60 : 40, paddingBottom: 20, alignItems: 'flex-start' },
    closeButton: { padding: 4, marginLeft: -4 },
    scrollContent: { paddingHorizontal: 20, paddingBottom: 40 },
    
    titleSection: { marginBottom: 30 },
    title: { fontSize: 52, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: { fontSize: 52, fontWeight: '900', color: COLORS.purple, letterSpacing: -2, marginTop: -10 },
    subtitle: { fontSize: 12, color: COLORS.lightText, fontWeight: '900', letterSpacing: 2, marginTop: 15, borderLeftWidth: 2, borderLeftColor: COLORS.purple, paddingLeft: 10 },

    warningBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.purple, padding: 16, borderRadius: 16, marginBottom: 40, gap: 12 },
    warningText: { color: COLORS.background, fontSize: 11, fontWeight: '900', letterSpacing: 1, flex: 1 },

    formSection: { marginBottom: 20 },
    fieldGroup: { marginBottom: 25 },
    label: { fontSize: 12, fontWeight: '900', color: COLORS.white, marginBottom: 10, letterSpacing: 1.5 },
    input: { backgroundColor: COLORS.cardDark, borderRadius: 20, paddingVertical: 18, paddingHorizontal: 20, color: COLORS.white, fontSize: 14, fontWeight: '900', borderWidth: 2, borderColor: COLORS.borderColor, textTransform: 'uppercase' },

    footer: { padding: 20, paddingBottom: Platform.OS === 'ios' ? 40 : 20, borderTopWidth: 2, borderTopColor: COLORS.borderColor, backgroundColor: COLORS.background },
    button: { backgroundColor: COLORS.purple, borderRadius: 30, paddingVertical: 20, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: COLORS.purple },
    buttonDisabled: { backgroundColor: COLORS.cardDark, borderColor: COLORS.borderColor },
    buttonText: { color: COLORS.background, fontSize: 15, fontWeight: '900', letterSpacing: 2 },
});

