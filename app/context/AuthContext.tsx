import 'react-native-get-random-values';
import React, { createContext, useContext, useState, useEffect } from 'react';
import { Alert, Platform } from 'react-native';
import {
    CognitoIdentityProviderClient,
    InitiateAuthCommand,
    SignUpCommand,
    AdminConfirmSignUpCommand
} from "@aws-sdk/client-cognito-identity-provider";
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import { getApiBaseUrl } from '@/constants/apiUrl';
import { initKeyInfrastructure } from '@/utils/cryptoKeys';

const isExpoGo = Constants.appOwnership === 'expo';

/** Decode a JWT payload without verifying the signature. */
function decodeJwtPayload(token: string): Record<string, any> {
    try {
        const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = base64 + '=='.slice(0, (4 - (base64.length % 4)) % 4);
        return JSON.parse(atob(padded));
    } catch {
        return {};
    }
}

const CLIENT_ID = process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID;
const USER_POOL_ID = process.env.EXPO_PUBLIC_COGNITO_USER_POOL_ID;

// Android emulator cannot reach the host machine via 'localhost' — must use 10.0.2.2.
// iOS simulator shares the host network so 'localhost' works as-is.
const fixLocalhost = (url: string) =>
    Platform.OS === 'android' ? url.replace('localhost', '10.0.2.2') : url;

const COGNITO_ENDPOINT = fixLocalhost(
    process.env.EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT ?? 'http://localhost:4566'
);

const cognitoClient = new CognitoIdentityProviderClient({
    region: "eu-west-3",
    endpoint: COGNITO_ENDPOINT,
    credentials: { accessKeyId: "test", secretAccessKey: "test" }
});

// Only configure Google Sign-in for native platforms (iOS, Android)
// Web support requires a sponsor license
if (!isExpoGo && Platform.OS !== 'web') {
    const { GoogleSignin } = require('@react-native-google-signin/google-signin');
    GoogleSignin.configure({
        webClientId: '***REDACTED***',
        iosClientId: '***REDACTED***',
        offlineAccess: false,
    });
}

export const AuthContext = createContext<any>({
    user: null,
    isLoading: false,
    signIn: async () => ({ success: false }),
    signUp: async () => false,
    verifyAndSignIn: async () => false,
    signInWithGoogle: async () => ({ success: false }),
    signOut: () => {},
    updateUser: () => {},
});

export function useAuth() { return useContext(AuthContext); }

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<any>(null);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => { setIsLoading(false); }, []);

    const signIn = async (usernameOrEmail: string, password: string) => {
        setIsLoading(true);
        try {
            const command = new InitiateAuthCommand({
                AuthFlow: "USER_PASSWORD_AUTH",
                ClientId: CLIENT_ID,
                AuthParameters: { USERNAME: usernameOrEmail, PASSWORD: password },
            });
            const response = await cognitoClient.send(command);
            const token = response.AuthenticationResult?.IdToken ?? '';
            const payload = decodeJwtPayload(token);
            const sub = payload.sub as string;

            // Ensure profile exists for Cognito user (creates DISABLED stub if needed)
            let is_new_user = false;
            try {
                const ensureRes = await fetch(
                    `${getApiBaseUrl()}/user/ensure-profile?user_id=${sub}&email=${encodeURIComponent(usernameOrEmail)}`,
                    { 
                        method: 'POST',
                        headers: { Authorization: `Bearer ${token}` }
                    }
                );
                const ensureData = await ensureRes.json();
                is_new_user = ensureData.is_new_user || false;
            } catch (e) {
                // If profile initialization fails, check if profile exists
                try {
                    const profileRes = await fetch(
                        `${getApiBaseUrl()}/user/profile?user_id=${sub}`,
                        { headers: { Authorization: `Bearer ${token}` } }
                    );
                    is_new_user = !profileRes.ok;
                } catch {
                    is_new_user = true; // Assume new user if check fails
                }
            }

            setUser({
                user_id: sub,
                email: payload.email ?? usernameOrEmail,
                username: usernameOrEmail,
                token,
                is_new_user,
            });

            // Fire-and-forget: generate + register key pair on first login.
            // Runs in the background so it never delays navigation.
            // The private key is quarantined in the device's secure enclave;
            // only the public key is sent to the backend.
            initKeyInfrastructure(sub, token).catch(err =>
                console.error('[E2EE] Key init failed (will retry next login):', err)
            );

            return { success: true };

        } catch (error: any) {
            // Expected: unconfirmed user — handled silently, UI shows verification screen
            if (
                error.name === "UserNotConfirmedException" ||
                (error.name === "NotAuthorizedException" && (
                    error.message?.includes("UNCONFIRMED") ||
                    error.message?.includes("Invalid status")
                ))
            ) {
                return { success: false, needsVerification: true };
            }

            console.error("Login failed:", error);
            Alert.alert("Login Failed", error.message);
            return { success: false };
        } finally {
            setIsLoading(false);
        }
    };

    const signUp = async (username: string, email: string, password: string) => {
        setIsLoading(true);
        try {
            const command = new SignUpCommand({
                ClientId: CLIENT_ID,
                Username: username,
                Password: password,
                UserAttributes: [{ Name: "email", Value: email }]
            });
            await cognitoClient.send(command);
            Alert.alert("Success!", "Account created. Please log in to verify.");
            return true;
        } catch (error: any) {
            console.error("Signup failed:", error);
            Alert.alert("Signup Failed", error.message);
            return false;
        } finally {
            setIsLoading(false);
        }
    };

    const verifyAndSignIn = async (usernameOrEmail: string, password: string) => {
        setIsLoading(true);
        try {
            const confirmCmd = new AdminConfirmSignUpCommand({
                UserPoolId: USER_POOL_ID,
                Username: usernameOrEmail,
            });
            await cognitoClient.send(confirmCmd);

            // Re-run the sign in now that they are confirmed!
            await signIn(usernameOrEmail, password);
            return true;
        } catch (error: any) {
            console.error("Verification failed:", error);
            Alert.alert("Verification Failed", error.message);
            return false;
        } finally {
            setIsLoading(false);
        }
    };

    const signInWithGoogle = async () => {
        if (isExpoGo) {
            Alert.alert('Not Available', 'Google Sign-In requires a native build. Use email/password to sign in.');
            return { success: false };
        }
        if (Platform.OS === 'web') {
            Alert.alert('Not Available', 'Google Sign-In is not available on web. Please use email/password to sign in.');
            return { success: false };
        }
        
        setIsLoading(true);
        try {
            const { GoogleSignin } = require('@react-native-google-signin/google-signin');
            await GoogleSignin.hasPlayServices();
            const signInResult = await GoogleSignin.signIn();
            const idToken = signInResult.data?.idToken;
            
            if (!idToken) {
                throw new Error('No ID token received from Google');
            }

            let location_lat = 0;
            let location_lon = 0;
            try {
                const enabled = await Location.hasServicesEnabledAsync();
                if (enabled) {
                    const { status } = await Location.requestForegroundPermissionsAsync();
                    if (status === 'granted') {
                        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
                        location_lat = loc.coords.latitude;
                        location_lon = loc.coords.longitude;
                    }
                }
            } catch (_locationError) {
                // Default to 0, 0 if location services unavailable or permission denied
            }

            const API_BASE_URL = getApiBaseUrl();
            const response = await fetch(`${API_BASE_URL}/auth/google`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken, location_lat, location_lon }),
            });

            // ==========================================
            // FIX: FRONTEND SAFEGUARD LOGIC
            // ==========================================
            const rawText = await response.text();
            console.log("RAW BACKEND RESPONSE:", rawText);
            console.log("Response Status:", response.status);
            console.log("Response Headers:", response.headers);

            if (!rawText || rawText.trim() === "") {
                throw new Error(`Backend returned a completely empty 0-byte response (Status: ${response.status}). The Lambda may not be returning a body.`);
            }

            let data;
            try {
                data = JSON.parse(rawText);
            } catch (parseError) {
                const preview = rawText ? rawText.substring(0, 200) : "(null)";
                throw new Error(`Backend returned invalid JSON: ${preview}`);
            }

            if (!response.ok) {
                throw new Error(data.error || 'Google sign-in failed on the backend');
            }
            // ==========================================

            setUser({
                user_id: data.user_id,
                email: data.email,
                first_name: data.first_name,
                last_name: data.last_name,
                profile_picture_url: data.profile_picture_url,
                token: data.IdToken,
                accessToken: data.AccessToken,
                refreshToken: data.RefreshToken,
                is_new_user: data.is_new_user || false,
            });

            // Fire-and-forget: same key init as Cognito sign-in.
            initKeyInfrastructure(data.user_id, data.IdToken).catch(err =>
                console.error('[E2EE] Key init failed (will retry next login):', err)
            );

            return { success: true, is_new_user: data.is_new_user || false };

        } catch (error: any) {
            console.error('Google sign-in failed:', error);
            if (error.code !== 'SIGN_IN_CANCELLED' && error.code !== 'ERR_CANCELED') {
                Alert.alert('Google Sign-In Failed', error.message);
            }
            return { success: false };
        } finally {
            setIsLoading(false);
        }
    };

    const signOut = () => { setUser(null); };

    const updateUser = (updates: Partial<typeof user>) => {
        setUser((prevUser: any) => ({
            ...prevUser,
            ...updates,
        }));
    };

    return (
        <AuthContext.Provider value={{ user, isLoading, signIn, signUp, verifyAndSignIn, signInWithGoogle, signOut, updateUser }}>
            {children}
        </AuthContext.Provider>
    );
}

export default AuthProvider;