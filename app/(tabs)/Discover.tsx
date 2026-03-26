import React, { useState } from 'react';
import { View, Text, ScrollView, Image, StyleSheet, TouchableOpacity } from 'react-native';

// IMPORT DYNAMIC JSON PAYLOAD
import discoverPayload from '@/data/discover.json';
import { BubbleColors, DesignSystem } from '@/constants/theme';

// ==========================================
// BUBBLE ELECTRIC BRAND PALETTE
// ==========================================
const COLORS = {
    background: BubbleColors.background,
    cardDark: BubbleColors.surface,
    purple: BubbleColors.primary,
    white: BubbleColors.text,
    greyText: BubbleColors.textSecondary,
    lightText: BubbleColors.textSecondary,
    borderColor: BubbleColors.border
};

// ==========================================
// TEMPLATE PLACEHOLDERS
// ==========================================
const MapPlaceholderTemplate = ({ data }: { data: any }) => (
    <View style={styles.mapContainer}>
        <View style={styles.mapBackground}>
            <View style={styles.mapBadge}>
                <Text style={styles.mapBadgeText}>{data.badge}</Text>
            </View>
            {Array.from({ length: data.markers }).map((_, i) => (
                <View
                    key={i}
                    style={[
                        styles.mapMarker,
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
    <View style={styles.eventCard}>
        <Image source={{ uri: data.image }} style={styles.eventImage} />
        <View style={styles.eventContent}>
            <View style={styles.eventHeaderRow}>
                <Text style={styles.eventTitle} numberOfLines={2}>{data.title}</Text>
                <View style={styles.distanceBadge}>
                    <Text style={styles.distanceText}>{data.distance}</Text>
                </View>
            </View>

            <View style={styles.eventDetailsRow}>
                <View style={styles.detailPill}>
                    <Text style={styles.detailText}>{data.time}</Text>
                </View>
                <View style={styles.detailPill}>
                    <Text style={styles.detailText}>{data.date}</Text>
                </View>
            </View>

            <Text style={styles.eventDescription}>{data.description}</Text>
        </View>
    </View>
);

// ==========================================
// MAIN DISCOVER SCREEN
// ==========================================
export default function Discover() {
    const [activeTab, setActiveTab] = useState<'aroundYou' | 'beyondYou'>('aroundYou');
    const currentData = discoverPayload[activeTab];

    const renderBlock = (block: any, index: number) => {
        switch (block.type) {
            case 'mapPlaceholder': return <MapPlaceholderTemplate key={index} data={block.data} />;
            case 'event': return <EventTemplate key={index} data={block.data} />;
            default: return null;
        }
    };

    return (
        <View style={styles.container}>

            {/* LOUD TYPOGRAPHIC HEADER */}
            <View style={styles.loudHeader}>
                <TouchableOpacity onPress={() => setActiveTab('aroundYou')}>
                    <Text style={[styles.massiveTab, activeTab === 'aroundYou' && styles.massiveTabActive]}>
                        LOCAL
                    </Text>
                </TouchableOpacity>

                <Text style={styles.slash}>/</Text>

                <TouchableOpacity onPress={() => setActiveTab('beyondYou')}>
                    <Text style={[styles.massiveTab, activeTab === 'beyondYou' && styles.massiveTabActive]}>
                        GLOBAL
                    </Text>
                </TouchableOpacity>
            </View>

            {/* Brutalist Rounded Ticker */}
            <View style={styles.tickerBanner}>
                <Text style={styles.tickerText}>Check out the events for you and your community</Text>
            </View>

            <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                {currentData.map((block, index) => renderBlock(block, index))}
            </ScrollView>
        </View>
    );
}

// ==========================================
// BOLD & ROUNDED STYLES
// ==========================================
const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingBottom: 120
    },

    // LOUD HEADER
    loudHeader: {
        flexDirection: 'row',
        alignItems: 'baseline',
        paddingHorizontal: 16,
        paddingTop: 8,
        marginBottom: 16,
    },
    massiveTab: {
        fontSize: 40,
        fontWeight: '900',
        color: COLORS.greyText,
        letterSpacing: -1,
    },
    massiveTabActive: {
        color: COLORS.white,
    },
    slash: {
        fontSize: 40,
        fontWeight: '900',
        color: COLORS.purple,
        marginHorizontal: 10,
        letterSpacing: -1.5,
    },

    // MISSION TICKER (Now a floating pill)
    tickerBanner: {
        backgroundColor: COLORS.purple,
        paddingVertical: 12,
        paddingHorizontal: 18,
        marginHorizontal: 16,
        marginBottom: 24,
        borderRadius: DesignSystem.borderRadius.xl,
        alignItems: 'center',
        borderWidth: 1.5,
        borderColor: COLORS.purple,
        ...DesignSystem.shadow.sm,
    },
    tickerText: {
        color: COLORS.white,
        fontSize: 13,
        fontWeight: '600',
        letterSpacing: 0.3,
    },

    // Map Placeholder
    mapContainer: {
        marginBottom: 28,
        borderWidth: 1.5,
        borderColor: COLORS.borderColor,
        borderRadius: DesignSystem.borderRadius.large,
        overflow: 'hidden',
        ...DesignSystem.shadow.sm,
    },
    mapBackground: {
        height: 220,
        backgroundColor: COLORS.cardDark,
    },
    mapBadge: {
        position: 'absolute',
        top: 14,
        left: 14,
        backgroundColor: COLORS.white,
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: DesignSystem.borderRadius.medium,
        borderWidth: 1.5,
        borderColor: COLORS.white,
    },
    mapBadgeText: {
        color: COLORS.background,
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 1,
    },
    mapMarker: {
        position: 'absolute',
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: 'rgba(157, 78, 221, 0.2)',
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: COLORS.purple
    },
    markerInner: {
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: COLORS.purple
    },

    // Event Card
    eventCard: {
        marginBottom: 24,
        borderWidth: 1.5,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.cardDark,
        borderRadius: DesignSystem.borderRadius.large,
        overflow: 'hidden',
        ...DesignSystem.shadow.sm,
    },
    eventImage: {
        width: '100%',
        height: 200,
        borderBottomWidth: 1.5,
        borderBottomColor: COLORS.borderColor,
    },
    eventContent: {
        padding: 20
    },
    eventHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 16
    },
    eventTitle: {
        flex: 1,
        fontSize: 22,
        color: COLORS.white,
        fontWeight: '800',
        paddingRight: 10,
        lineHeight: 28,
        letterSpacing: -0.3,
    },
    distanceBadge: {
        backgroundColor: COLORS.purple,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: DesignSystem.borderRadius.medium,
        borderWidth: 1.5,
        borderColor: COLORS.purple,
        ...DesignSystem.shadow.sm,
    },
    distanceText: {
        color: COLORS.white,
        fontSize: 12,
        fontWeight: '700',
        letterSpacing: 0.5,
    },
    eventDetailsRow: {
        flexDirection: 'row',
        marginBottom: 16,
        gap: 10,
        flexWrap: 'wrap'
    },
    detailPill: {
        borderWidth: 1.5,
        borderColor: COLORS.borderColor,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: DesignSystem.borderRadius.medium,
    },
    detailText: {
        color: COLORS.lightText,
        fontSize: 12,
        fontWeight: '600',
        letterSpacing: 0.3,
    },
    eventDescription: {
        color: COLORS.lightText,
        fontSize: 15,
        lineHeight: 24,
        fontWeight: '500'
    }
});