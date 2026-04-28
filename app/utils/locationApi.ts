import { getApiBaseUrl } from '@/constants/apiUrl';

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
    const url = `${getApiBaseUrl()}/user/location?user_id=${encodeURIComponent(user_id)}`;
    await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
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
    const r = await fetch(
        `${getApiBaseUrl()}/location/autocomplete?${params.toString()}`,
        { headers: { Authorization: `Bearer ${token}` }, signal },
    );
    if (!r.ok) throw new Error(`autocomplete ${r.status}`);
    return r.json();
}
