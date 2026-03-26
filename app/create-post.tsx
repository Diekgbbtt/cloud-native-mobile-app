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
};

export default function CreatePostScreen() {
    const router = useRouter();
    const [caption, setCaption] = useState('');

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
                        <Text style={styles.title}>FIELD /</Text>
                        <Text style={styles.titleHighlight}>UPDATE</Text>
                        <Text style={styles.subtitle}>BROADCAST TO THE INNER CIRCLE.</Text>
                    </View>

                    {/* Image Placeholder */}
                    <TouchableOpacity style={styles.mediaPlaceholder}>
                        <Ionicons name="camera" size={32} color={COLORS.purple} style={{ marginBottom: 10 }} />
                        <Text style={styles.mediaText}>ATTACH MEDIA</Text>
                    </TouchableOpacity>

                    {/* Caption Input */}
                    <View style={styles.inputContainer}>
                        <Text style={styles.label}>CAPTION</Text>
                        <TextInput
                            style={styles.textArea}
                            placeholder="WHAT'S HAPPENING?"
                            placeholderTextColor={COLORS.greyText}
                            multiline
                            maxLength={300}
                            value={caption}
                            onChangeText={setCaption}
                        />
                    </View>

                </ScrollView>

                {/* Fixed Bottom Button */}
                <View style={styles.footer}>
                    <TouchableOpacity 
                        style={[styles.button, !caption && styles.buttonDisabled]} 
                        disabled={!caption}
                        onPress={() => router.back()} // Mocking a submit action
                    >
                        <Text style={styles.buttonText}>PUBLISH POST</Text>
                        <Ionicons name="arrow-up" size={20} color={COLORS.background} style={{ marginLeft: 8 }} />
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
    
    titleSection: { marginBottom: 40 },
    title: { fontSize: 52, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: { fontSize: 52, fontWeight: '900', color: COLORS.purple, letterSpacing: -2, marginTop: -10 },
    subtitle: { fontSize: 12, color: COLORS.lightText, fontWeight: '900', letterSpacing: 2, marginTop: 15, borderLeftWidth: 2, borderLeftColor: COLORS.purple, paddingLeft: 10 },

    mediaPlaceholder: { height: 250, backgroundColor: COLORS.cardDark, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginBottom: 30, borderWidth: 2, borderColor: COLORS.borderColor, borderStyle: 'dashed' },
    mediaText: { color: COLORS.purple, fontSize: 13, fontWeight: '900', letterSpacing: 2 },

    inputContainer: { marginBottom: 30 },
    label: { fontSize: 12, fontWeight: '900', color: COLORS.white, marginBottom: 10, letterSpacing: 1.5 },
    textArea: { backgroundColor: COLORS.cardDark, borderRadius: 20, padding: 20, color: COLORS.white, fontSize: 16, fontWeight: '600', borderWidth: 2, borderColor: COLORS.borderColor, minHeight: 120, textAlignVertical: 'top' },

    footer: { padding: 20, paddingBottom: Platform.OS === 'ios' ? 40 : 20, borderTopWidth: 2, borderTopColor: COLORS.borderColor, backgroundColor: COLORS.background },
    button: { backgroundColor: COLORS.purple, borderRadius: 30, paddingVertical: 20, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: COLORS.purple },
    buttonDisabled: { backgroundColor: COLORS.cardDark, borderColor: COLORS.borderColor, opacity: 0.7 },
    buttonText: { color: COLORS.background, fontSize: 15, fontWeight: '900', letterSpacing: 2 },
});