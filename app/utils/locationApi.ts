import { authenticatedFetch } from '@/utils/apiClient';

export type AutocompleteResult = {
    place_id: string;
    name: string;
    formatted_address: string;
    city: string | null;
    country: string | null;
    lat: number;
    lon: number;
};

export async function patchUserLocation(
    token: string,
    user_id: string,
    lat: number,
    lon: number,
): Promise<void> {
    await authenticatedFetch(`/user/location?user_id=${encodeURIComponent(user_id)}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ lat, lon, captured_at: new Date().toISOString() }),
    });
}

export async function autocompletePlaces(
    token: string,
    text: string,
    bias?: { lat: number; lon: number },
    signal?: AbortSignal,
): Promise<AutocompleteResult[]> {
    const params = new URLSearchParams({ text });
    if (bias) {
        params.set('lat', String(bias.lat));
        params.set('lon', String(bias.lon));
    }
    return authenticatedFetch(`/location/autocomplete?${params.toString()}`, token, { signal });
}
