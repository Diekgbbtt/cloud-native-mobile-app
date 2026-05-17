import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import * as Location from 'expo-location';
import { useAuth } from './AuthContext';
import { patchUserLocation } from '../utils/locationApi';

type Coords = { lat: number; lon: number; captured_at: string } | null;

const Ctx = createContext<{ coords: Coords }>({ coords: null });
export const useLocation = () => useContext(Ctx);

const FIVE_MIN_MS = 5 * 60 * 1000;

export function LocationProvider({ children }: { children: React.ReactNode }) {
    const { user } = useAuth();
    const token: string | null = user?.token ?? null;
    const userId: string | null = user?.user_id ?? null;
    const [coords, setCoords] = useState<Coords>(null);
    const watcherRef = useRef<Location.LocationSubscription | null>(null);

    const push = async (lat: number, lon: number) => {
        const captured_at = new Date().toISOString();
        setCoords({ lat, lon, captured_at });
        if (token && userId) {
            try { await patchUserLocation(token, userId, lat, lon); } catch {}
        }
    };

    useEffect(() => {
        if (!token || !userId) return;
        let cancelled = false;
        let interval: ReturnType<typeof setInterval> | null = null;

        (async () => {
            const { status } = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert(
                    'Location Access Required',
                    'Bubble uses your location to show nearby events. Please enable location access in Settings to use all features.',
                );
                return;
            }
            if (cancelled) return;
            const last = await Location.getLastKnownPositionAsync();
            if (last && !cancelled) push(last.coords.latitude, last.coords.longitude);

            watcherRef.current = await Location.watchPositionAsync(
                { accuracy: Location.Accuracy.Balanced, distanceInterval: 200 },
                (loc) => push(loc.coords.latitude, loc.coords.longitude),
            );

            interval = setInterval(async () => {
                const cur = await Location.getLastKnownPositionAsync();
                if (cur) push(cur.coords.latitude, cur.coords.longitude);
            }, FIVE_MIN_MS);
        })();

        const sub = AppState.addEventListener('change', async (state) => {
            if (state === 'active') {
                const cur = await Location.getLastKnownPositionAsync();
                if (cur) push(cur.coords.latitude, cur.coords.longitude);
            }
        });

        return () => {
            cancelled = true;
            sub.remove();
            if (interval) clearInterval(interval);
            watcherRef.current?.remove();
        };
    }, [token, userId]);

    return <Ctx.Provider value={{ coords }}>{children}</Ctx.Provider>;
}
