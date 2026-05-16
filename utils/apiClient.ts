import { Platform } from 'react-native';
import {
    CognitoIdentityProviderClient,
    InitiateAuthCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import storage from '@/app/utils/safeAsyncStorage';
import { getApiBaseUrl } from '@/constants/apiUrl';

/**
 * Prepend localhost replacement for Android emulator.
 * Android cannot reach host via 'localhost' — must use 10.0.2.2.
 */
function fixLocalhost(url: string): string {
    return Platform.OS === 'android' ? url.replace('localhost', '10.0.2.2') : url;
}

// ---------------------------------------------------------------------------
// Token-refresh callback registration
//
// AuthContext registers a callback on mount so that when authenticatedFetch
// silently refreshes the session it can push the new IdToken back into the
// React state tree without any caller needing to know.
// ---------------------------------------------------------------------------

type TokenRefreshCallback = (newIdToken: string) => void;
let _tokenRefreshCallback: TokenRefreshCallback | null = null;

/**
 * Register (or replace) the callback that receives a freshly-minted IdToken
 * after a silent Cognito refresh. AuthContext calls this in a useEffect with
 * [setUser] as the dependency array so the reference stays current.
 */
export function registerTokenRefreshCallback(cb: TokenRefreshCallback): void {
    _tokenRefreshCallback = cb;
}

// ---------------------------------------------------------------------------
// Cognito refresh client — mirrors the configuration in AuthContext.tsx
// ---------------------------------------------------------------------------

const _cognitoEndpoint = fixLocalhost(
    process.env.EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT ?? 'http://localhost:4566'
);

const _cognitoClient = new CognitoIdentityProviderClient({
    region: "eu-west-3",
    endpoint: _cognitoEndpoint,
    credentials: { accessKeyId: "test", secretAccessKey: "test" },
});

/**
 * Attempt a Cognito REFRESH_TOKEN_AUTH flow using the stored refresh token.
 * Returns the new IdToken string on success, or throws on failure.
 */
async function _refreshCognitoToken(): Promise<string> {
    const refreshToken = await storage.getItem('refresh_token');

    if (!refreshToken) {
        throw new Error('No refresh token available');
    }

    const command = new InitiateAuthCommand({
        AuthFlow: "REFRESH_TOKEN_AUTH",
        ClientId: process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID,
        AuthParameters: { REFRESH_TOKEN: refreshToken },
    });

    const result = await _cognitoClient.send(command);
    const newIdToken = result.AuthenticationResult?.IdToken;

    if (!newIdToken) {
        throw new Error('Cognito refresh did not return an IdToken');
    }

    return newIdToken;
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
 * - Automatic single-attempt token refresh on 401/403
 */
export async function authenticatedFetch(
    endpoint: string,
    token: string,
    options: ApiClientOptions = {}
): Promise<any> {
    const baseUrl = getApiBaseUrl();

    // Ensure endpoint starts with /
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const fullUrl = `${baseUrl}${cleanEndpoint}`;

    console.log(`[API_CLIENT] Fetching: ${fullUrl}`);

    if (!token) {
        console.warn('[API_CLIENT] ⚠️ Warning: No authentication token provided');
    }

    const buildHeaders = (activeToken: string): Record<string, string> => ({
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string>),
        ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
    });

    const executeRequest = async (activeToken: string): Promise<Response> =>
        fetch(fullUrl, { ...options, headers: buildHeaders(activeToken) });

    const parseResponse = async (response: Response): Promise<any> => {
        const responseText = await response.text();

        if (!response.ok) {
            let errorMessage = responseText;
            try {
                const errorData = JSON.parse(responseText);
                errorMessage = errorData.detail || errorData.message || responseText;
            } catch {
                // Response is not JSON, use raw text
            }

            if (response.status >= 500) {
                console.error(`[API_CLIENT] Server Error: HTTP ${response.status} - ${errorMessage}`);
            } else {
                console.debug(`[API_CLIENT] HTTP ${response.status}: ${errorMessage}`);
            }
            throw new Error(`HTTP ${response.status}: ${errorMessage}`);
        }

        let data;
        try {
            data = responseText ? JSON.parse(responseText) : {};
        } catch {
            console.warn('[API_CLIENT] Response is not JSON (might be empty or plain text)');
            data = {};
        }

        console.log('[API_CLIENT] ✓ Request successful');
        return data;
    };

    try {
        const firstResponse = await executeRequest(token);
        console.log(`[API_CLIENT] Response status: ${firstResponse.status}`);

        // 403 is NOT a token expiry — it means a routing mismatch ("Missing Authentication Token"
        // from API Gateway) or a backend authorization denial (AVP policy / business logic guard).
        // Attempting a refresh on a 403 would succeed (the token is fine) but the retry would
        // return another 403, causing a false "Session expired" logout. Surface 403s as-is.
        if (firstResponse.status === 403) {
            return parseResponse(firstResponse);
        }

        // Only attempt silent token refresh for genuine Cognito expiry (401).
        if (firstResponse.status === 401) {
            console.log('[API_CLIENT] Auth failure — attempting token refresh');

            let newIdToken: string;
            try {
                newIdToken = await _refreshCognitoToken();
            } catch (refreshError: any) {
                console.warn(`[API_CLIENT] Token refresh failed: ${refreshError.message}`);
                throw new Error('Session expired. Please sign in again.');
            }

            // Notify AuthContext so React state stays in sync
            if (_tokenRefreshCallback) {
                _tokenRefreshCallback(newIdToken);
            }

            // Single retry with the fresh token
            const retryResponse = await executeRequest(newIdToken);
            console.log(`[API_CLIENT] Retry response status: ${retryResponse.status}`);

            if (retryResponse.status === 401) {
                throw new Error('Session expired. Please sign in again.');
            }

            return parseResponse(retryResponse);
        }

        return parseResponse(firstResponse);
    } catch (error: any) {
        // Re-throw — errors are logged at their source
        throw error;
    }
}
