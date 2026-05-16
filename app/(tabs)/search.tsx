import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TextInput,
    FlatList,
    TouchableOpacity,
    ActivityIndicator,
    Image,
    Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { authenticatedFetch } from '@/utils/apiClient';
import { Ionicons } from '@expo/vector-icons';

const COLORS = {
    background: '#000000',
    surface: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
};

interface SearchResult {
    user_id: string;
    username: string;
    first_name: string;
    last_name: string;
    profile_picture_url?: string;
}

export default function SearchScreen() {
    const { user } = useAuth();
    const router = useRouter();

    const [searchQuery, setSearchQuery] = useState('');
    const [results, setResults] = useState<SearchResult[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);
    const debounceTimer = useRef<NodeJS.Timeout | null>(null);

    // Debounced search function
    const performSearch = useCallback(async (query: string) => {
        if (!query || query.trim().length === 0) {
            setResults([]);
            setHasSearched(false);
            return;
        }

        if (!user?.token) {
            console.warn('[FRONTEND] User token not available');
            return;
        }

        setIsSearching(true);
        setHasSearched(true);
        console.log('[FRONTEND: Search] Searching for:', query);

        try {
            const data = await authenticatedFetch(
                `/user/search?q=${encodeURIComponent(query)}&limit=50`,
                user.token
            );

            console.log('[FRONTEND: Search] Found', data.count, 'users');
            setResults(data.items || []);
        } catch (error: any) {
            console.error('[FRONTEND: Search] Error:', error.message);
            setResults([]);
        } finally {
            setIsSearching(false);
        }
    }, [user?.token]);

    // Handle search input with debounce
    const handleSearchChange = (query: string) => {
        setSearchQuery(query);

        // Clear existing timer
        if (debounceTimer.current) {
            clearTimeout(debounceTimer.current);
        }

        // Set new timer for debounced search
        debounceTimer.current = setTimeout(() => {
            performSearch(query);
        }, 300);
    };

    // Clear timer on unmount
    useEffect(() => {
        return () => {
            if (debounceTimer.current) {
                clearTimeout(debounceTimer.current);
            }
        };
    }, []);

    const handleUserTap = (userId: string) => {
        console.log('[FRONTEND] Navigating to profile:', userId);
        router.push(`/user/${userId}`);
    };

    const renderUserCard = ({ item }: { item: SearchResult }) => (
        <TouchableOpacity
            style={styles.userCard}
            onPress={() => handleUserTap(item.user_id)}
            activeOpacity={0.7}
        >
            {item.profile_picture_url ? (
                <Image
                    source={{ uri: item.profile_picture_url }}
                    style={styles.avatar}
                />
            ) : (
                <View style={[styles.avatar, styles.avatarPlaceholder]}>
                    <Ionicons name="person" size={30} color={COLORS.purple} />
                </View>
            )}

            <View style={styles.userInfo}>
                <Text style={styles.username}>{item.username}</Text>
                <Text style={styles.name}>{item.first_name} {item.last_name}</Text>
            </View>

            <Ionicons name="chevron-forward" size={24} color={COLORS.lightText} />
        </TouchableOpacity>
    );

    return (
        <View style={styles.container}>
            {/* Search Header */}
            <View style={styles.searchHeader}>
                <View style={styles.searchInputContainer}>
                    <Ionicons name="search" size={20} color={COLORS.lightText} style={styles.searchIcon} />
                    <TextInput
                        style={styles.searchInput}
                        placeholder="Search users"
                        placeholderTextColor={COLORS.greyText}
                        value={searchQuery}
                        onChangeText={handleSearchChange}
                        autoCapitalize="none"
                        autoComplete="off"
                        autoCorrect={false}
                    />
                    {searchQuery.length > 0 && (
                        <TouchableOpacity
                            onPress={() => {
                                setSearchQuery('');
                                setResults([]);
                                setHasSearched(false);
                            }}
                        >
                            <Ionicons name="close-circle" size={20} color={COLORS.lightText} />
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {/* Results or Empty State */}
            {!hasSearched ? (
                <View style={styles.emptyState}>
                    <Ionicons name="search" size={64} color={COLORS.borderColor} />
                    <Text style={styles.emptyStateTitle}>Find People</Text>
                    <Text style={styles.emptyStateSubtitle}>Search by username, first name, or last name</Text>
                </View>
            ) : isSearching ? (
                <View style={styles.loadingState}>
                    <ActivityIndicator size="large" color={COLORS.purple} />
                    <Text style={styles.loadingText}>Searching...</Text>
                </View>
            ) : results.length > 0 ? (
                <FlatList
                    data={results}
                    renderItem={renderUserCard}
                    keyExtractor={(item) => item.user_id}
                    contentContainerStyle={styles.listContent}
                    showsVerticalScrollIndicator={false}
                />
            ) : (
                <View style={styles.noResultsState}>
                    <Ionicons name="sad" size={64} color={COLORS.borderColor} />
                    <Text style={styles.noResultsTitle}>No users found</Text>
                    <Text style={styles.noResultsSubtitle}>Try a different search</Text>
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    searchHeader: {
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
    },
    searchInputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: COLORS.surface,
        borderRadius: 20,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingHorizontal: 12,
        height: 48,
    },
    searchIcon: {
        marginRight: 8,
    },
    searchInput: {
        flex: 1,
        fontSize: 16,
        color: COLORS.white,
        height: 48,
    },
    emptyState: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 40,
    },
    emptyStateTitle: {
        fontSize: 24,
        fontWeight: '800',
        color: COLORS.white,
        marginTop: 16,
    },
    emptyStateSubtitle: {
        fontSize: 14,
        color: COLORS.lightText,
        marginTop: 8,
        textAlign: 'center',
    },
    loadingState: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        fontSize: 14,
        color: COLORS.lightText,
        marginTop: 12,
    },
    noResultsState: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 40,
    },
    noResultsTitle: {
        fontSize: 20,
        fontWeight: '800',
        color: COLORS.white,
        marginTop: 16,
    },
    noResultsSubtitle: {
        fontSize: 14,
        color: COLORS.lightText,
        marginTop: 8,
        textAlign: 'center',
    },
    listContent: {
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    userCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: COLORS.surface,
        borderRadius: 20,
        padding: 12,
        marginVertical: 8,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    avatar: {
        width: 48,
        height: 48,
        borderRadius: 24,
        marginRight: 12,
    },
    avatarPlaceholder: {
        backgroundColor: COLORS.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
    },
    userInfo: {
        flex: 1,
    },
    username: {
        fontSize: 14,
        fontWeight: '800',
        color: COLORS.purple,
        marginBottom: 2,
    },
    name: {
        fontSize: 12,
        color: COLORS.lightText,
    },
});
