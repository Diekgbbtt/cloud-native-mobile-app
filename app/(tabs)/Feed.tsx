
import { View, Text, ScrollView, Image, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { RefreshControl } from 'react-native';

// 1. IMPORT YOUR DYNAMIC JSON PAYLOAD
import postsPayload from '@/data/posts.json'; // Make sure this matches your filename!

// ==========================================
// TEMPLATE PLACEHOLDERS
// ==========================================

class FeedHeaderTemplate extends React.Component<{ data: any, router: any }> { // <-- 2. Added router to types
  render() {
    let { data, router } = this.props; // <-- 3. Destructure router from props
    return (
    <View style={styles.headerContainer}>
        <View style={styles.headerTextContainer}>
            <Text style={styles.mainTitle}>{data.title}</Text>
            <Text style={styles.subtitleText}>{data.subtitle}</Text>
        </View>
        <View style={styles.headerActions}>
            <TouchableOpacity
                style={styles.profileIcon}
                onPress={() => router.push('/profile')} // 👈 this line
            >
                <Ionicons name="person" size={18} color="#FFF" />
            </TouchableOpacity>
        </View>
    </View>
    );
  }
}


const PostTemplate = ({ data }: { data: any }) => {

    const [liked, setLiked] = useState(false);

    return (
        <View style={styles.postWrapper}>
            <BlurView intensity={20} tint="dark" style={styles.glassCardLarge}>

                {/* Header */}
                <View style={styles.postHeader}>
                    <Image source={{ uri: data.avatar }} style={styles.avatar} />
                    <View>
                        <Text style={styles.authorName}>{data.author}</Text>
                        <Text style={styles.postTime}>{data.time}</Text>
                    </View>
                </View>

                {/* Image */}
                <Image source={{ uri: data.image }} style={styles.postImage} />

                {/* Actions */}
                <View style={styles.glassContent}>
                    <View style={styles.postActions}>

                        {/* ❤️ LIKE BUTTON */}
                        <TouchableOpacity
                            style={styles.actionIcon}
                            onPress={() => setLiked(!liked)}
                        >
                            <Ionicons
                                name={liked ? "heart" : "heart-outline"}
                                size={26}
                                color={liked ? "#ef4444" : "#FFF"} // red when liked
                            />
                        </TouchableOpacity>

                        <TouchableOpacity style={styles.actionIcon}>
                            <Ionicons name="chatbubble-outline" size={24} color="#FFF" />
                        </TouchableOpacity>

                    </View>

                    {/* Caption */}
                    <View style={styles.postCaptionContainer}>
                        <Text style={styles.captionText}>
                            <Text style={styles.captionAuthor}>{data.author} </Text>
                            {data.caption}
                        </Text>
                    </View>

                </View>
            </BlurView>
        </View>
    );
};

const LoadMoreTemplate = ({ data }: { data: any }) => (
    <View style={styles.loadMoreContainer}>
        <TouchableOpacity>
            <BlurView intensity={30} tint="dark" style={styles.glassButton}>
                <Text style={styles.loadMoreText}>{data.text}</Text>
            </BlurView>
        </TouchableOpacity>
    </View>
);

// ==========================================
// MAIN FEED SCREEN
// ==========================================
export default function Feed() {
    const router = useRouter();

    const [refreshing, setRefreshing] = useState(false);

    const onRefresh = () => {
        setRefreshing(true);

        // simulate API reload
        setTimeout(() => {
            setRefreshing(false);
        }, 1500);
    };

    const renderBlock = (block: any, index: number) => {
        switch (block.type) {
            case 'feedHeader':
                return <FeedHeaderTemplate key={index} data={block.data} router={router} />;
            case 'post':
                return <PostTemplate key={index} data={block.data} />;
            case 'loadMore':
                return <LoadMoreTemplate key={index} data={block.data} />;
            default:
                return null;
        }
    };

    return (
        <View style={styles.container}>

            <LinearGradient
                colors={['#0f172a', '#000000']}
                style={StyleSheet.absoluteFillObject}
            />

            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}

                // 👇 THIS IS THE KEY PART
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                        tintColor="#fff" // spinner color (iOS)
                    />
                }
            >
                {postsPayload.map((block: any, index: any) =>
                    renderBlock(block, index)
                )}
            </ScrollView>
        </View>
    );
}

// ==========================================
// MODERN GLOSSY STYLES
// ==========================================
const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000' },
    scrollContent: { paddingTop: 60, paddingBottom: 120 },

    // Header Styles (Matching the other screens)
    headerContainer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, marginBottom: 30 },
    headerTextContainer: { flex: 1 },
    mainTitle: { fontSize: 34, fontWeight: '800', color: '#FFF', letterSpacing: 0.5 },
    subtitleText: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '500', textTransform: 'uppercase', letterSpacing: 1, marginTop: 4 },
    headerActions: { flexDirection: 'row', gap: 12 },
    profileIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.1)', justifyContent: 'center', alignItems: 'center' },

    // Post Wrapper & Glass Card
    postWrapper: { paddingHorizontal: 16, marginBottom: 24 },
    glassCardLarge: {
        borderRadius: 30,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        backgroundColor: 'rgba(255,255,255,0.03)',
    },

    // Post Header
    postHeader: { flexDirection: 'row', alignItems: 'center', padding: 16 },
    avatar: { width: 40, height: 40, borderRadius: 20, marginRight: 12 },
    authorName: { color: '#FFF', fontSize: 16, fontWeight: '700' },
    postTime: { color: 'rgba(255,255,255,0.5)', fontSize: 13, marginTop: 2 },
    moreIcon: { marginLeft: 'auto', padding: 4 },

    // Post Image
    postImage: { width: '100%', height: 320, resizeMode: 'cover' },

    // Post Content Area
    glassContent: { padding: 16 },
    postActions: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 16 },
    actionIcon: { padding: 4 },

    postCaptionContainer: { marginTop: 4 },
    captionText: { color: 'rgba(255,255,255,0.8)', fontSize: 15, lineHeight: 22 },
    captionAuthor: { color: '#FFF', fontWeight: '700' },

    // Load More Button
    loadMoreContainer: { paddingHorizontal: 20, paddingVertical: 10, alignItems: 'center' },
    glassButton: {
        paddingVertical: 16,
        paddingHorizontal: 40,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        backgroundColor: 'rgba(255,255,255,0.05)',
        alignItems: 'center'
    },
    loadMoreText: { color: '#FFF', fontSize: 15, fontWeight: '700', letterSpacing: 0.5 }
});