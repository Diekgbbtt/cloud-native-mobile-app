import React from 'react';
import {
    View,
    Text,
    Image,
    StyleSheet,
    ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import PostLockOverlay from '@/components/PostLockOverlay';

const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    offWhite: '#F4F4F4',
    black: '#000000',
};

interface DeliveredPost {
    post_id: string;
    sender_id: string;
    sender_name?: string;
    sender_picture_url?: string;
    post: string;
    media_url?: string;
    media_type?: string;
    events?: { title: string; start_time: string }[];
    created_at: string;
    delivered_at?: string;
}

interface FeedViewProps {
    posts: DeliveredPost[];
    loading: boolean;
    hasPostedToday: boolean;
}

export default function FeedView({ posts, loading, hasPostedToday }: FeedViewProps) {
    if (loading) {
        return (
            <View style={styles.blockWrapper}>
                <View style={[styles.darkCard, { padding: 24, alignItems: 'center' }]}>
                    <ActivityIndicator color={COLORS.purple} />
                </View>
            </View>
        );
    }

    if (!posts) {
        return (
            <View style={styles.blockWrapper}>
                <View style={[styles.darkCard, { padding: 24 }]}>
                    <Text style={styles.newsletterCategory}>DISPATCH // MORNING</Text>
                    <Text style={[styles.headlineText, { fontSize: 20 }]}>NO DATA</Text>
                </View>
            </View>
        );
    }

    return (
        <>
            <PostLockOverlay isLocked={!hasPostedToday}>
                {posts.length === 0 ? (
                    <View style={styles.blockWrapper}>
                        <View style={[styles.darkCard, { padding: 24 }]}>
                            <Text style={styles.newsletterCategory}>DISPATCH // MORNING</Text>
                            <Text style={[styles.headlineText, { fontSize: 20 }]}>NO DISPATCHES YET TODAY.</Text>
                            <Text style={styles.articleBody}>Ask your friends to share their daily post with you.</Text>
                        </View>
                    </View>
                ) : (
                    posts.map((item) => (
                        <View key={item.post_id} style={styles.blockWrapper}>
                            <View style={[styles.darkCard, { backgroundColor: COLORS.offWhite }]}>
                                {item.media_url ? (
                                    <Image source={{ uri: item.media_url }} style={styles.postImage} />
                                ) : null}
                                <View style={styles.postContent}>
                                    <View style={styles.bylineRow}>
                                        {item.sender_picture_url ? (
                                            <Image source={{ uri: item.sender_picture_url }} style={styles.avatarMini} />
                                        ) : (
                                            <View style={[styles.avatarMini, styles.avatarPlaceholder]}>
                                                <Ionicons name="person" size={14} color={COLORS.lightText} />
                                            </View>
                                        )}
                                        <Text style={[styles.authorName, { color: COLORS.black }]}>
                                            {item.sender_id === 'you'
                                                ? 'YOU'
                                                : (item.sender_name ?? item.sender_id).toUpperCase()}
                                        </Text>
                                        <Text style={styles.postTime}>
                                            {' '}// {new Date(item.created_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC
                                        </Text>
                                    </View>
                                    <Text style={[styles.headlineText, { color: COLORS.black, fontSize: 20 }]}>
                                        {item.post.toUpperCase()}
                                    </Text>
                                    <View style={[styles.editorialActions, { borderTopColor: '#DDDDDD' }]}>
                                        <Text style={[styles.authorName, { color: COLORS.black }]}>
                                            POSTED // {new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase()}
                                        </Text>
                                    </View>
                                </View>
                            </View>
                        </View>
                    ))
                )}
            </PostLockOverlay>

            {hasPostedToday && posts.length > 0 && (
                <View style={styles.endOfFeed}>
                    <Text style={styles.endOfFeedText}>END OF DISPATCH.</Text>
                </View>
            )}
        </>
    );
}

const styles = StyleSheet.create({
    blockWrapper: { paddingHorizontal: 16, marginBottom: 30, position: 'relative' },
    darkCard: { borderRadius: 24, backgroundColor: COLORS.cardDark, overflow: 'hidden', borderWidth: 2, borderColor: COLORS.borderColor },
    postImage: { width: '100%', height: 200, backgroundColor: COLORS.greyText },
    postContent: { padding: 20 },
    bylineRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 12,
    },
    avatarMini: { width: 28, height: 28, borderRadius: 14, marginRight: 10, backgroundColor: COLORS.greyText },
    avatarPlaceholder: { alignItems: 'center', justifyContent: 'center' },
    authorName: { fontSize: 12, fontWeight: '900', letterSpacing: 0.5 },
    postTime: { fontSize: 10, color: COLORS.lightText, fontWeight: '600' },
    newsletterCategory: {
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 2,
        color: COLORS.greyText,
        marginBottom: 12,
    },
    headlineText: {
        fontSize: 24,
        fontWeight: '900',
        color: COLORS.white,
        lineHeight: 32,
        letterSpacing: -0.5,
        marginBottom: 20,
        textTransform: 'uppercase',
    },
    articleBody: {
        fontSize: 15,
        fontWeight: '600',
        color: '#333333',
        lineHeight: 24,
        marginBottom: 20,
    },
    editorialActions: {
        borderTopWidth: 1,
        paddingTop: 12,
        marginTop: 16,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    endOfFeed: {
        alignItems: 'center',
        paddingVertical: 60,
    },
    endOfFeedText: {
        color: COLORS.lightText,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 2,
    },
});
