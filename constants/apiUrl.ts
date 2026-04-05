import { Platform } from 'react-native';

/**
 * Returns the API base URL with 'localhost' replaced by '10.0.2.2' on Android.
 * Android emulators cannot reach the host machine via 'localhost' — they use
 * 10.0.2.2 instead. iOS simulators share the host network so localhost works.
 */
export function getApiBaseUrl(): string {
    const url = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';
    return Platform.OS === 'android' ? url.replace('localhost', '10.0.2.2') : url;
}
