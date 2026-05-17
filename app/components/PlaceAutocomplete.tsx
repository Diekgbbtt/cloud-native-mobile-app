import { useEffect, useRef, useState } from 'react';
import {
    View, TextInput, Text, Pressable, ActivityIndicator,
    StyleSheet, TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useLocation } from '../context/LocationContext';
import { autocompletePlaces, AutocompleteResult } from '../utils/locationApi';
import { BubbleColors, DesignSystem } from '@/constants/theme';

const DEBOUNCE_MS = 600;
const MIN_CHARS = 2;

export type SelectedPlace = {
    name: string;
    formatted_address: string;
    city: string | null;
    country: string | null;
    lat: number;
    lon: number;
    source: 'geoapify' | 'manual';
};

export function PlaceAutocomplete({
    onSelect,
    onClear,
}: {
    onSelect: (p: SelectedPlace) => void;
    onClear?: () => void;
}) {
    const { user } = useAuth();
    const token: string | null = user?.token ?? null;
    const { coords } = useLocation();

    const [text, setText] = useState('');
    const [suggestions, setSuggestions] = useState<AutocompleteResult[]>([]);
    const [loading, setLoading] = useState(false);

    const inputRef = useRef<TextInput>(null);
    const abortRef = useRef<AbortController | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const suppressBlurRef = useRef(false);
    const suppressFetchRef = useRef(false);

    // Auto-focus on mount
    useEffect(() => {
        const t = setTimeout(() => inputRef.current?.focus(), 50);
        return () => clearTimeout(t);
    }, []);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
            if (timerRef.current) clearTimeout(timerRef.current);
            abortRef.current?.abort();
        };
    }, []);

    // Debounced autocomplete
    useEffect(() => {
        if (timerRef.current) clearTimeout(timerRef.current);
        if (suppressFetchRef.current) {
            suppressFetchRef.current = false;
            return;
        }
        if (text.trim().length < MIN_CHARS) {
            setSuggestions([]);
            return;
        }
        timerRef.current = setTimeout(async () => {
            abortRef.current?.abort();
            const ctrl = new AbortController();
            abortRef.current = ctrl;
            setLoading(true);
            try {
                const res = await autocompletePlaces(
                    token!,
                    text,
                    coords ? { lat: coords.lat, lon: coords.lon } : undefined,
                    ctrl.signal,
                );
                if (!ctrl.signal.aborted) setSuggestions(res);
            } catch {
                // aborted or network error
            } finally {
                if (!ctrl.signal.aborted) setLoading(false);
            }
        }, DEBOUNCE_MS);
        return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    }, [text, token, coords]);

    const handleTextChange = (newText: string) => {
        setText(newText);
    };

    const handleClear = () => {
        abortRef.current?.abort();
        if (timerRef.current) clearTimeout(timerRef.current);
        if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
        onClear?.();
    };

    const handleBlur = () => {
        blurTimerRef.current = setTimeout(() => {
            if (!suppressBlurRef.current) {
                onClear?.();
            }
            suppressBlurRef.current = false;
        }, 200);
    };

    const pick = (s: AutocompleteResult) => {
        suppressBlurRef.current = true;
        if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
        abortRef.current?.abort();
        if (timerRef.current) clearTimeout(timerRef.current);
        setSuggestions([]);
        suppressFetchRef.current = true;
        setText(s.formatted_address || s.name);
        onSelect({
            name: s.name,
            formatted_address: s.formatted_address,
            city: s.city,
            country: s.country,
            lat: s.lat,
            lon: s.lon,
            source: 'geoapify',
        });
    };

    return (
        <View style={styles.container}>
            <View style={styles.inputRow}>
                <Ionicons name="search" size={16} color={BubbleColors.textSecondary} style={styles.searchIcon} />
                <TextInput
                    ref={inputRef}
                    value={text}
                    onChangeText={handleTextChange}
                    placeholder="Search location..."
                    placeholderTextColor={BubbleColors.textSecondary}
                    style={styles.input}
                    onBlur={handleBlur}
                    returnKeyType="search"
                    testID="place-input"
                />
                {loading ? (
                    <ActivityIndicator size="small" color={BubbleColors.primary} style={styles.rightIcon} />
                ) : (
                    <TouchableOpacity
                        onPress={handleClear}
                        style={styles.rightIcon}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                        <Ionicons name="close-circle" size={20} color={BubbleColors.textSecondary} />
                    </TouchableOpacity>
                )}
            </View>
            {suggestions.length > 0 && (
                <View style={styles.suggestionsList}>
                    {suggestions.map((item, index) => (
                        <Pressable
                            key={item.place_id || `${item.lat},${item.lon}`}
                            onPressIn={() => {
                                suppressBlurRef.current = true;
                                if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
                            }}
                            onPress={() => pick(item)}
                            style={({ pressed }) => [
                                styles.suggestion,
                                index === suggestions.length - 1 && styles.suggestionLast,
                                pressed && styles.suggestionPressed,
                            ]}
                            testID={`place-suggestion-${item.place_id}`}
                        >
                            <Text style={styles.suggestionName} numberOfLines={1}>{item.name}</Text>
                            <Text style={styles.suggestionAddr} numberOfLines={1}>{item.formatted_address}</Text>
                        </Pressable>
                    ))}
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        gap: 4,
    },
    inputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: BubbleColors.surface,
        borderRadius: DesignSystem.borderRadius.medium,
        borderWidth: 1.5,
        borderColor: BubbleColors.border,
        paddingHorizontal: 12,
        height: 48,
    },
    searchIcon: {
        marginRight: 8,
    },
    input: {
        flex: 1,
        color: BubbleColors.text,
        fontSize: 15,
        fontWeight: '500',
    },
    rightIcon: {
        marginLeft: 8,
    },
    suggestionsList: {
        backgroundColor: BubbleColors.surface,
        borderRadius: DesignSystem.borderRadius.medium,
        borderWidth: 1.5,
        borderColor: BubbleColors.border,
        overflow: 'hidden',
        marginTop: 2,
    },
    suggestion: {
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: BubbleColors.border,
    },
    suggestionLast: {
        borderBottomWidth: 0,
    },
    suggestionPressed: {
        backgroundColor: BubbleColors.surfaceLight,
    },
    suggestionName: {
        color: BubbleColors.text,
        fontSize: 14,
        fontWeight: '700',
        marginBottom: 2,
    },
    suggestionAddr: {
        color: BubbleColors.textSecondary,
        fontSize: 12,
    },
});
