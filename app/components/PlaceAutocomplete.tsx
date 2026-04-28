import React, { useEffect, useRef, useState } from 'react';
import { View, TextInput, Text, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useLocation } from '../context/LocationContext';
import { autocompletePlaces, AutocompleteResult } from '../utils/locationApi';

const DEBOUNCE_MS = 2000;
const MIN_CHARS = 3;

export type SelectedPlace = {
    name: string;
    formatted_address: string;
    city: string | null;
    country: string | null;
    lat: number;
    lon: number;
    source: 'geoapify' | 'manual';
};

export function PlaceAutocomplete({ onSelect }: { onSelect: (p: SelectedPlace) => void }) {
    const { user } = useAuth();
    const token: string | null = user?.token ?? null;
    const { coords } = useLocation();
    const [text, setText] = useState('');
    const [suggestions, setSuggestions] = useState<AutocompleteResult[]>([]);
    const [loading, setLoading] = useState(false);
    const [showManual, setShowManual] = useState(false);
    const [manual, setManual] = useState({ name: '', lat: '', lon: '' });
    const abortRef = useRef<AbortController | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const suppressFetchRef = useRef(false);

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
                /* aborted or error — surface only via empty list */
            } finally {
                setLoading(false);
            }
        }, DEBOUNCE_MS);
        return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    }, [text, token, coords]);

    const pick = (s: AutocompleteResult) => {
        abortRef.current?.abort();
        if (timerRef.current) clearTimeout(timerRef.current);
        setSuggestions([]);
        setShowManual(false);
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

    const submitManual = () => {
        const lat = parseFloat(manual.lat);
        const lon = parseFloat(manual.lon);
        if (!manual.name || isNaN(lat) || isNaN(lon)) return;
        abortRef.current?.abort();
        if (timerRef.current) clearTimeout(timerRef.current);
        setSuggestions([]);
        suppressFetchRef.current = true;
        setText(manual.name);
        setShowManual(false);
        onSelect({
            name: manual.name,
            formatted_address: manual.name,
            city: null,
            country: null,
            lat,
            lon,
            source: 'manual',
        });
    };

    return (
        <View style={styles.container}>
            <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Search place"
                placeholderTextColor="#A0A0A0"
                style={styles.input}
                testID="place-input"
            />
            {loading && <ActivityIndicator />}
            {suggestions.map((item) => (
                <Pressable
                    key={item.place_id || `${item.lat},${item.lon}`}
                    onPress={() => pick(item)}
                    style={styles.suggestion}
                    testID={`place-suggestion-${item.place_id}`}
                >
                    <Text style={styles.suggestionName}>{item.name}</Text>
                    <Text style={styles.suggestionAddr}>{item.formatted_address}</Text>
                </Pressable>
            ))}
            {text.trim().length >= MIN_CHARS && suggestions.length === 0 && !loading && (
                <Pressable onPress={() => setShowManual(true)} testID="manual-expand">
                    <Text style={styles.manualLink}>Enter coordinates manually</Text>
                </Pressable>
            )}
            {showManual && (
                <View style={styles.manualBox}>
                    <TextInput
                        placeholder="Place name"
                        placeholderTextColor="#A0A0A0"
                        value={manual.name}
                        onChangeText={(v) => setManual({ ...manual, name: v })}
                        style={styles.input}
                        testID="manual-name"
                    />
                    <TextInput
                        placeholder="Lat"
                        placeholderTextColor="#A0A0A0"
                        value={manual.lat}
                        onChangeText={(v) => setManual({ ...manual, lat: v })}
                        keyboardType="numeric"
                        style={styles.input}
                        testID="manual-lat"
                    />
                    <TextInput
                        placeholder="Lon"
                        placeholderTextColor="#A0A0A0"
                        value={manual.lon}
                        onChangeText={(v) => setManual({ ...manual, lon: v })}
                        keyboardType="numeric"
                        style={styles.input}
                        testID="manual-lon"
                    />
                    <Pressable onPress={submitManual} style={styles.submitBtn} testID="manual-submit">
                        <Text style={styles.submitTxt}>Use these coordinates</Text>
                    </Pressable>
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { gap: 8 },
    input: {
        backgroundColor: '#1a1a1a',
        color: '#fff',
        borderRadius: 12,
        padding: 12,
    },
    suggestion: { padding: 10, backgroundColor: '#1a1a1a', borderRadius: 8 },
    suggestionName: { color: '#fff', fontWeight: '700' },
    suggestionAddr: { color: '#A0A0A0', fontSize: 12 },
    manualLink: { color: '#8B2CFF', padding: 8 },
    manualBox: { gap: 6, padding: 8, backgroundColor: '#0e0e0e', borderRadius: 12 },
    submitBtn: { backgroundColor: '#8B2CFF', padding: 12, borderRadius: 12, alignItems: 'center' },
    submitTxt: { color: '#fff', fontWeight: '700' },
});
