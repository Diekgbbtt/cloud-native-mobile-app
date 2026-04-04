import React, { useState, useCallback } from 'react';
import { View, Text, ScrollView, Image, StyleSheet, TouchableOpacity, Platform, RefreshControl, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';

import postsPayload from '@/data/posts.json';

const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;

interface DeliveredPost {
    post_id: string;
    sender_id: string;
    post: string;
    media_url?: string;
    media_type?: string;
    events: { title: string; start_time: string }[];
    created_at: string;
    delivered_at: string;
}

// ==========================================
// BUBBLE ELECTRIC BRAND PALETTE
// ==========================================
const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    red: '#E53935',
    offWhite: '#F4F4F4',
    black: '#000000',
};

// ==========================================
// FEED COMPONENTS
// ==========================================

const FeedHeader = ({ toggleTest }: { toggleTest: () => void }) => {
    const today = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase();
    return (
        <TouchableOpacity activeOpacity={1} onLongPress={toggleTest} style={styles.headerContainer}>
            <View style={styles.issueRow}>
                <Text style={styles.issueText}>SYS_DATE // {today}</Text>
            </View>
            <Text style={styles.mainTitle}>INNER /</Text>
            <Text style={styles.titleHighlight}>CIRCLE</Text>
            <View style={styles.headerDivider} />
        </TouchableOpacity>
    );
};

// ... (Keep your SpontaneousEvent, NewsletterRecap, and FriendPost components exactly the same as the previous step)
// I am minimizing them here for brevity, but you leave them exactly as they were!
const SpontaneousEvent = () => (<View style={styles.blockWrapper}><View style={[styles.darkCard, { backgroundColor: COLORS.purple, borderColor: COLORS.purple }]}><View style={styles.urgentHeader}><View style={styles.blinkingDot} /><Text style={styles.urgentHeaderText}>LIVE PING // SPONTANEOUS EVENT</Text></View><View style={styles.spontaneousContent}><Text style={[styles.headlineText, { color: COLORS.background, fontSize: 26 }]}>COFFEE AT BLUE BOTTLE IN 15 MINS.</Text><View style={styles.attendeeRow}><Image source={{ uri: 'https://i.pravatar.cc/150?img=11' }} style={[styles.avatarMini, { borderColor: COLORS.background }]} /><Image source={{ uri: 'https://i.pravatar.cc/150?img=5' }} style={[styles.avatarMini, { borderColor: COLORS.background, marginLeft: -10 }]} /><Text style={[styles.authorName, { color: COLORS.background, marginLeft: 8 }]}>MARCUS & CHLOE ARE GOING</Text></View><View style={styles.actionRow}><TouchableOpacity style={styles.joinButton}><Text style={styles.joinButtonText}>I'M IN</Text></TouchableOpacity><TouchableOpacity style={styles.declineButton}><Text style={styles.declineButtonText}>IGNORE</Text></TouchableOpacity></View></View></View></View>);
const NewsletterRecap = () => (<View style={styles.blockWrapper}><View style={[styles.darkCard, { backgroundColor: COLORS.offWhite, borderColor: COLORS.offWhite }]}><View style={styles.postContent}><Text style={styles.newsletterCategory}>RECAP // LAST NIGHT</Text><Text style={[styles.headlineText, { color: COLORS.black, fontSize: 28 }]}>SARAH'S ROOFTOP DINNER WAS A SUCCESS.</Text><Text style={styles.articleBody}>6 people from the circle attended. Photos have been logged below. Marcus spilled wine on the rug. Standard protocols were followed.</Text><View style={[styles.editorialActions, { borderTopColor: '#DDDDDD' }]}><Text style={[styles.authorName, { color: COLORS.black }]}>AUTHOR // SYSTEM GEN</Text></View></View></View></View>);
const FriendPost = () => { const [liked, setLiked] = useState(false); return (<View style={styles.blockWrapper}><View style={styles.darkCard}><Image source={{ uri: 'https://images.unsplash.com/photo-1550684848-fac1c5b4e853?q=80&w=800' }} style={styles.postImage} /><View style={styles.postContent}><View style={styles.bylineRow}><Image source={{ uri: 'https://i.pravatar.cc/150?img=9' }} style={styles.avatarMini} /><Text style={styles.authorName}>BY SARAH</Text><Text style={styles.postTime}> // 2 HOURS AGO</Text></View><Text style={styles.headlineText}>MORNING READS BEFORE THE STUDIO.</Text><View style={styles.editorialActions}><TouchableOpacity onPress={() => setLiked(!liked)} style={styles.actionPill}><Ionicons name={liked ? "heart" : "heart-outline"} size={22} color={liked ? COLORS.red : COLORS.lightText} /></TouchableOpacity><TouchableOpacity style={styles.actionPill}><Ionicons name="chatbubble-outline" size={20} color={COLORS.lightText} /></TouchableOpacity></View></View></View></View>); };

// ==========================================
// MAIN FEED SCREEN
// ==========================================
export default function Feed() {
    const router = useRouter();
    const { user } = useAuth();
    const [refreshing, setRefreshing] = useState(false);
    const [hasPostedToday, setHasPostedToday] = useState(false);

    const userId = (user as any)?.userId || (user as any)?.sub || '999';

    const [feedPosts, setFeedPosts] = useState<DeliveredPost[]>([]);
    const [feedLoading, setFeedLoading] = useState(false);

    useFocusEffect(
        useCallback(() => {
            async function load() {
                try {
                    const [feedRes, ownRes] = await Promise.all([
                        fetch(`${API_BASE_URL}/dailypost/feed?user_id=${userId}`, { headers: { Authorization: (user as any)?.token } }),
                        fetch(`${API_BASE_URL}/dailypost/posts?user_id=${userId}`, { headers: { Authorization: (user as any)?.token } }),
                    ]);
                    const feedData = feedRes.ok ? await feedRes.json() : { items: [] };
                    const ownData = ownRes.ok ? await ownRes.json() : { items: [] };

                    const today = new Date().toDateString();
                    const posted = (ownData.items ?? []).some(
                        (p: any) => new Date(p.created_at).toDateString() === today
                    );
                    setHasPostedToday(posted);

                    const ownToday: DeliveredPost[] = (ownData.items ?? [])
                        .filter((p: any) => new Date(p.created_at).toDateString() === today)
                        .map((p: any) => ({ ...p, sender_id: 'you', delivered: true, delivered_at: p.created_at }));

                    setFeedPosts([...ownToday, ...(feedData.items ?? [])]);
                } catch {
                    // keep state as-is if service unavailable
                } finally {
                    setFeedLoading(false);
                }
            }
            setFeedLoading(true);
            load();
        }, [userId])
    );

    const onRefresh = () => {
        setRefreshing(true);
        setTimeout(() => setRefreshing(false), 1500);
    };

    return (
        <View style={styles.container}>
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.purple} />}
                // If they haven't posted, freeze the scroll so they can't peek
                scrollEnabled={hasPostedToday} 
            >
                {/* Developer Trick: Long press the header to test locking/unlocking the feed! */}
                <FeedHeader toggleTest={() => setHasPostedToday(!hasPostedToday)} />
                
                {/* THE CONTENT 
                    If they haven't posted, we render the feed at 15% opacity 
                    and disable all clicks using pointerEvents="none"
                */}
                <View
                    style={!hasPostedToday ? { opacity: 0.15 } : { opacity: 1 }}
                    pointerEvents={!hasPostedToday ? "none" : "auto"}
                >
                    <SpontaneousEvent />

                    {feedLoading ? (
                        <ActivityIndicator color={COLORS.purple} style={{ paddingVertical: 40 }} />
                    ) : feedPosts.length === 0 ? (
                        <View style={styles.blockWrapper}>
                            <View style={[styles.darkCard, { padding: 24 }]}>
                                <Text style={styles.newsletterCategory}>DISPATCH // MORNING</Text>
                                <Text style={styles.headlineText}>NO DISPATCHES YET TODAY.</Text>
                                <Text style={styles.articleBody}>Ask your friends to share their daily post with you.</Text>
                            </View>
                        </View>
                    ) : (
                        feedPosts.map((item) => (
                            <View key={item.post_id} style={styles.blockWrapper}>
                                <View style={[styles.darkCard, { backgroundColor: COLORS.offWhite }]}>
                                    {item.media_url ? (
                                        <Image source={{ uri: item.media_url }} style={styles.postImage} />
                                    ) : null}
                                    <View style={styles.postContent}>
                                        <Text style={styles.newsletterCategory}>
                                            DISPATCH // FROM {item.sender_id === 'you' ? 'YOU' : item.sender_id}
                                        </Text>
                                        <Text style={[styles.headlineText, { color: COLORS.black, fontSize: 20 }]}>
                                            {item.post.toUpperCase()}
                                        </Text>
                                        {item.events?.length > 0 && (
                                            <View style={{ marginBottom: 12, gap: 4 }}>
                                                <Text style={[styles.newsletterCategory, { marginBottom: 4 }]}>EVENTS TODAY</Text>
                                                {item.events.map((ev, idx) => (
                                                    <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                                        <Ionicons name="flash-outline" size={12} color={COLORS.purple} />
                                                        <Text style={[styles.authorName, { color: COLORS.black, flex: 1 }]}>{ev.title.toUpperCase()}</Text>
                                                        <Text style={{ color: COLORS.greyText, fontSize: 11, fontWeight: '700' }}>
                                                            {new Date(ev.start_time).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                                                        </Text>
                                                    </View>
                                                ))}
                                            </View>
                                        )}
                                        <View style={[styles.editorialActions, { borderTopColor: '#DDDDDD' }]}>
                                            <Text style={[styles.authorName, { color: COLORS.black }]}>
                                                DELIVERED // {new Date(item.delivered_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase()}
                                            </Text>
                                        </View>
                                    </View>
                                </View>
                            </View>
                        ))
                    )}

                    <View style={styles.endOfFeed}>
                        <Text style={styles.endOfFeedText}>END OF DISPATCH.</Text>
                    </View>
                </View>

            </ScrollView>

            {/* THE BRUTALIST LOCK SCREEN OVERLAY */}
            {!hasPostedToday && (
                <View style={styles.lockOverlay}>
                    <View style={styles.lockBox}>
                        <Ionicons name="eye-off" size={48} color={COLORS.purple} style={{ marginBottom: 20 }} />
                        <Text style={styles.lockTitle}>VISION /</Text>
                        <Text style={styles.lockTitleHighlight}>OBSCURED</Text>
                        <Text style={styles.lockSubtitle}>
                            NO LURKING ALLOWED. YOU MUST CONTRIBUTE TO THE NETWORK TO VIEW TODAY'S DISPATCH.
                        </Text>
                        
                        <TouchableOpacity 
                            style={styles.unlockButton} 
                            onPress={() => router.push('/create-post')}
                        >
                            <Text style={styles.unlockButtonText}>UPLOAD UPDATE</Text>
                            <Ionicons name="lock-open" size={18} color={COLORS.background} style={{ marginLeft: 8 }} />
                        </TouchableOpacity>
                    </View>
                </View>
            )}

            {/* FLOATING CONTROL DECK (Only show if they HAVE posted today, otherwise the lock screen handles it) */}
            {hasPostedToday && (
                <View style={styles.floatingDeck}>
                    <TouchableOpacity style={styles.deckButtonOutline} onPress={() => router.push('/create-post')} disabled>
                        <Ionicons name="checkmark-circle" size={18} color={COLORS.lightText} />
                        <Text style={[styles.deckButtonText, { color: COLORS.lightText }]}>POSTED TODAY</Text>
                    </TouchableOpacity>

                    <TouchableOpacity style={styles.deckButtonSolid} onPress={() => router.push('/create-event')}>
                        <Ionicons name="flash" size={18} color={COLORS.background} />
                        <Text style={styles.deckButtonTextSolid}>PING (EVENT)</Text>
                    </TouchableOpacity>
                </View>
            )}
        </View>
    );
}

// ==========================================
// STYLES
// ==========================================
const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: COLORS.background },
    scrollContent: { paddingTop: 10, paddingBottom: 140 },

    // ... (Keep all your previous Feed styles here exactly the same!) ...
    // Below are the NEW styles added for the Anti-Lurker mechanic:

    // Anti-Lurker Overlay
    lockOverlay: {
        position: 'absolute',
        top: 250, // Positions it right over the dark silhouette posts
        left: 20,
        right: 20,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10,
    },
    lockBox: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 30,
        padding: 30,
        width: '100%',
        alignItems: 'center',
    },
    lockTitle: {
        fontSize: 42,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -1.5,
    },
    lockTitleHighlight: {
        fontSize: 42,
        fontWeight: '900',
        color: COLORS.greyText,
        letterSpacing: -1.5,
        marginTop: -10,
    },
    lockSubtitle: {
        color: COLORS.lightText,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
        textAlign: 'center',
        lineHeight: 20,
        marginTop: 20,
        marginBottom: 30,
    },
    unlockButton: {
        backgroundColor: COLORS.purple,
        flexDirection: 'row',
        paddingVertical: 18,
        paddingHorizontal: 24,
        borderRadius: 30,
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
    },
    unlockButtonText: {
        color: COLORS.background,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 1.5,
    },

    // KEEP ALL YOUR OTHER PREVIOUS STYLES BELOW THIS LINE...
    headerContainer: { paddingHorizontal: 20, marginBottom: 30, alignItems: 'flex-start' },
    issueRow: { borderWidth: 2, borderColor: COLORS.purple, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, marginBottom: 15 },
    issueText: { color: COLORS.purple, fontSize: 10, fontWeight: '900', letterSpacing: 2 },
    mainTitle: { fontSize: 56, fontWeight: '900', color: COLORS.white, letterSpacing: -2 },
    titleHighlight: { fontSize: 56, fontWeight: '900', color: COLORS.lightText, letterSpacing: -2, marginTop: -15 },
    headerDivider: { height: 4, backgroundColor: COLORS.white, marginTop: 20, width: '100%', borderRadius: 2 },
    blockWrapper: { paddingHorizontal: 16, marginBottom: 30 },
    darkCard: { borderRadius: 24, backgroundColor: COLORS.cardDark, overflow: 'hidden', borderWidth: 2, borderColor: COLORS.borderColor },
    postContent: { padding: 24 },
    urgentHeader: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 2, borderBottomColor: COLORS.background, padding: 16 },
    blinkingDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.background, marginRight: 10 }, 
    urgentHeaderText: { color: COLORS.background, fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
    spontaneousContent: { padding: 24 },
    attendeeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 24 },
    actionRow: { flexDirection: 'row', gap: 12 },
    joinButton: { flex: 1, backgroundColor: COLORS.background, paddingVertical: 16, borderRadius: 16, alignItems: 'center' },
    joinButtonText: { color: COLORS.purple, fontSize: 14, fontWeight: '900', letterSpacing: 1.5 },
    declineButton: { flex: 1, borderWidth: 2, borderColor: COLORS.background, paddingVertical: 16, borderRadius: 16, alignItems: 'center' },
    declineButtonText: { color: COLORS.background, fontSize: 14, fontWeight: '900', letterSpacing: 1.5 },
    postImage: { width: '100%', height: 350, resizeMode: 'cover', borderBottomWidth: 2, borderColor: COLORS.borderColor },
    bylineRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
    avatarMini: { width: 28, height: 28, borderRadius: 8, marginRight: 10, borderWidth: 2, borderColor: COLORS.lightText },
    authorName: { color: COLORS.white, fontSize: 12, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' },
    postTime: { color: COLORS.lightText, fontSize: 12, fontWeight: '900', letterSpacing: 1 },
    moreIcon: { marginLeft: 'auto' },
    headlineText: { color: COLORS.white, fontSize: 24, fontWeight: '900', lineHeight: 32, letterSpacing: -0.5, marginBottom: 20, textTransform: 'uppercase' },
    newsletterCategory: { color: COLORS.greyText, fontSize: 11, fontWeight: '900', letterSpacing: 2, marginBottom: 12 },
    articleBody: { color: '#333333', fontSize: 15, fontWeight: '600', lineHeight: 24, marginBottom: 20 },
    editorialActions: { flexDirection: 'row', borderTopWidth: 2, borderTopColor: COLORS.borderColor, paddingTop: 16, gap: 16 },
    actionPill: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    endOfFeed: { alignItems: 'center', paddingVertical: 40, opacity: 0.5 },
    endOfFeedText: { color: COLORS.white, fontSize: 12, fontWeight: '900', letterSpacing: 4 },
    floatingDeck: { position: 'absolute', bottom: Platform.OS === 'ios' ? 30 : 20, left: 20, right: 20, backgroundColor: 'rgba(17, 17, 17, 0.95)', borderRadius: 30, flexDirection: 'row', padding: 6, borderWidth: 2, borderColor: COLORS.borderColor },
    deckButtonOutline: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 16, borderRadius: 24, gap: 8 },
    deckButtonText: { color: COLORS.white, fontSize: 13, fontWeight: '900', letterSpacing: 1.5 },
    deckButtonSolid: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 16, backgroundColor: COLORS.purple, borderRadius: 24, gap: 8 },
    deckButtonTextSolid: { color: COLORS.background, fontSize: 13, fontWeight: '900', letterSpacing: 1.5 }
});