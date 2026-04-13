import { Platform } from 'react-native';

/**
 * Prepend localhost replacement for Android emulator.
 * Android cannot reach host via 'localhost' — must use 10.0.2.2.
 */
function fixLocalhost(url: string): string {
    return Platform.OS === 'android' ? url.replace('localhost', '10.0.2.2') : url;
}

interface ApiClientOptions extends RequestInit {
    body?: any;
}

/**
 * Centralized API client that handles:
 * - Base URL prefix
 * - Authorization header injection
 * - Automatic JSON parsing
 * - Error handling
 * - Console logging for debugging
 */
export async function authenticatedFetch(
    endpoint: string,
    token: string,
    options: ApiClientOptions = {}
): Promise<any> {
    const baseUrl = fixLocalhost(process.env.EXPO_PUBLIC_API_BASE_URL ?? '');
    
    // Ensure endpoint starts with /
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const fullUrl = `${baseUrl}${cleanEndpoint}`;

    console.log(`[API_CLIENT] Fetching: ${fullUrl}`);

    if (!token) {
        console.warn('[API_CLIENT] ⚠️ Warning: No authentication token provided');
    }

    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string>),
    };

    // Add authorization header
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    try {
        const response = await fetch(fullUrl, {
            ...options,
            headers,
        });

        console.log(`[API_CLIENT] Response status: ${response.status}`);

        const responseText = await response.text();

        if (!response.ok) {
            let errorMessage = responseText;
            try {
                const errorData = JSON.parse(responseText);
                errorMessage = errorData.detail || errorData.message || responseText;
            } catch (e) {
                // Response is not JSON, use raw text
            }

            // Only log 5xx errors as critical failures. 4xx are expected application-level errors.
            if (response.status >= 500) {
                console.error(`[API_CLIENT] Server Error: HTTP ${response.status} - ${errorMessage}`);
            } else {
                console.debug(`[API_CLIENT] HTTP ${response.status}: ${errorMessage}`);
            }
            throw new Error(`HTTP ${response.status}: ${errorMessage}`);
        }

        // Parse successful response
        let data;
        try {
            data = responseText ? JSON.parse(responseText) : {};
        } catch (e) {
            console.warn('[API_CLIENT] Response is not JSON (might be empty or plain text)');
            data = {};
        }

        console.log('[API_CLIENT] ✓ Request successful');
        return data;
    } catch (error: any) {
        // Don't double-log errors - they're already logged in the !response.ok check
        throw error;
    }
}
