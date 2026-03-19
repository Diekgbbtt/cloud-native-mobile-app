import React, { useState } from 'react';
import { View, Text, ScrollView, Image, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';

// IMPORT DYNAMIC JSON PAYLOAD
import discoverPayload from '@/data/discover.json';

// ==========================================
// TEMPLATE PLACEHOLDERS
// ==========================================

const MapPlaceholderTemplate = ({ data }: { data: any }) => (
    <View style={styles.mapContainer}>
        {/* Simulating a dark map background */}
        <View style={styles.mapBackground}>
            {/* Pill Badge */}
            <View style={styles.mapBadge}>
                <Text style={styles.mapBadgeText}>{data.badge}</Text>
            </View>

            {/* Dummy Map Markers to match your design */}
            {Array.from({ length: data.markers }).map((_, i) => (
                <View
                    key={i}
                    style={[
                        styles.mapMarker,
                        // Just scattering them randomly for the placeholder visual
                        { top: 80 + (i * 30), left: 100 + (i * 60) }
                    ]}
                >
                    <View style={styles.markerInner} />
                </View>
            ))}
        </View>
    </View>
);

const EventTemplate = ({ data }: { data: any }) => (
    <BlurView intensity={20} tint="dark" style={styles.eventCard}>
        <Image source={{ uri: data.image }} style={styles.eventImage} />

        <View style={styles.eventContent}>
            <View style={styles.eventHeaderRow}>
                <Text style={styles.eventTitle} numberOfLines={2}>{data.title}</Text>
                <View style={styles.distanceBadge}>
                    <Ionicons name="location-outline" size={14} color="#888" />
                    <Text style={styles.distanceText}>{data.distance}</Text>
                </View>
            </View>

            <View style={styles.eventDetailsRow}>
                <View style={styles.detailItem}>
                    <Ionicons name="time-outline" size={16} color="#aaa" />
                    <Text style={styles.detailText}>{data.time}</Text>
                </View>
                <View style={styles.detailItem}>
                    <Ionicons name="calendar-outline" size={16} color="#aaa" />
                    <Text style={styles.detailText}>{data.date}</Text>
                </View>
            </View>

            <Text style={styles.eventDescription}>{data.description}</Text>
        </View>
    </BlurView>
);

// ==========================================
// MAIN DISCOVER SCREEN
// ==========================================
export default function Discover() {
    const router = useRouter();
    // State to toggle between the two tabs
    const [activeTab, setActiveTab] = useState<'aroundYou' | 'beyondYou'>('aroundYou');

    // Get the correct array based on the selected tab
    const currentData = discoverPayload[activeTab];

    const renderBlock = (block: any, index: number) => {
        switch (block.type) {
            case 'mapPlaceholder':
                return <MapPlaceholderTemplate key={index} data={block.data} />;
            case 'event':
                return <EventTemplate key={index} data={block.data} />;
            default:
                return null;
        }
    };

    return (
        <View style={styles.container}>
            {/* Glossy Background */}
            <LinearGradient
                colors={['#0f172a', '#000000']}
                style={StyleSheet.absoluteFillObject}
            />

            <View style={styles.header}>
                <View style={styles.titleRow}>
                    <Text style={styles.mainTitle}>{discoverPayload.header.title}</Text>
                    <TouchableOpacity style={styles.profileIcon} onPress={() => router.push('/profile')}>
                        <Ionicons name="person" size={18} color="#FFF" />
                    </TouchableOpacity>
                </View>

                {/* Custom Tab Bar */}
                <View style={styles.tabContainer}>
                    <TouchableOpacity
                        style={[styles.tabButton, activeTab === 'aroundYou' && styles.activeTabButton]}
                        onPress={() => setActiveTab('aroundYou')}
                    >
                        <Text style={[styles.tabText, activeTab === 'aroundYou' && styles.activeTabText]}>
                            Around You
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.tabButton, activeTab === 'beyondYou' && styles.activeTabButton]}
                        onPress={() => setActiveTab('beyondYou')}
                    >
                        <Text style={[styles.tabText, activeTab === 'beyondYou' && styles.activeTabText]}>
                            Beyond You
                        </Text>
                    </TouchableOpacity>
                </View>
            </View>

            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                {/* Render the blocks for the currently selected tab */}
                {currentData.map((block, index) => renderBlock(block, index))}
            </ScrollView>
        </View>
    );
}

// ==========================================
// STYLES
// ==========================================
const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000' },
    scrollContent: { paddingHorizontal: 20, paddingBottom: 120 },

    // Header & Custom Tabs
    header: { paddingTop: 60, paddingHorizontal: 20, marginBottom: 20 },
    titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 25 },
    mainTitle: { fontSize: 34, fontWeight: '800', color: '#FFF' },
    profileIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.1)', justifyContent: 'center', alignItems: 'center' },

    tabContainer: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.1)' },
    tabButton: { paddingVertical: 12, marginRight: 24 },
    activeTabButton: { borderBottomWidth: 2, borderBottomColor: '#FFF' },
    tabText: { fontSize: 16, color: 'rgba(255,255,255,0.4)', fontWeight: '600' },
    activeTabText: { color: '#FFF' },

    // Map Placeholder (Glassmorphic)
    mapContainer: { marginBottom: 30, borderRadius: 24, overflow: 'hidden' },
    mapBackground: { height: 260, backgroundColor: '#1A1A1C', position: 'relative' },
    mapBadge: { position: 'absolute', top: 16, left: 16, backgroundColor: 'rgba(255,255,255,0.1)', paddingVertical: 8, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
    mapBadgeText: { color: '#FFF', fontSize: 13, fontWeight: '500' },

    // Map Marker Design
    mapMarker: { position: 'absolute', width: 28, height: 28, borderRadius: 14, backgroundColor: '#333', justifyContent: 'center', alignItems: 'center', borderWidth: 4, borderColor: '#1A1A1C' },
    markerInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#888' },

    // Event Card
    eventCard: { borderRadius: 24, overflow: 'hidden', marginBottom: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.03)' },
    eventImage: { width: '100%', height: 200 },
    eventContent: { padding: 20 },

    eventHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 15 },
    eventTitle: { flex: 1, fontSize: 20, color: '#FFF', fontWeight: '700', paddingRight: 10, lineHeight: 28 },
    distanceBadge: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
    distanceText: { color: '#888', fontSize: 13, marginLeft: 4 },

    eventDetailsRow: { flexDirection: 'row', marginBottom: 15, gap: 16 },
    detailItem: { flexDirection: 'row', alignItems: 'center' },
    detailText: { color: '#aaa', fontSize: 14, marginLeft: 6 },

    eventDescription: { color: 'rgba(255,255,255,0.6)', fontSize: 15, lineHeight: 22 }
});