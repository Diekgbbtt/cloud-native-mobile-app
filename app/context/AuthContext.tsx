import React, { createContext, useContext, useState, useEffect } from 'react';
import { Alert, Platform } from 'react-native';
import {
    CognitoIdentityProviderClient,
    InitiateAuthCommand,
    SignUpCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import Constants from 'expo-constants';
import { getApiBaseUrl } from '@/constants/apiUrl';
import { initKeyInfrastructure, deletePrivateKey } from '@/utils/cryptoKeys';
import storage from '@/app/utils/safeAsyncStorage';
import { registerTokenRefreshCallback } from '@/utils/apiClient';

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
    confirmAndSignIn: async () => ({ success: false }),
    signInWithGoogle: async () => ({ success: false }),
    signOut: () => {},
    updateUser: () => {},
});

export function useAuth() { return useContext(AuthContext); }

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<any>(null);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => { setIsLoading(false); }, []);

    // Re-register whenever setUser reference changes (stable in practice, but
    // this satisfies exhaustive-deps and keeps the closure fresh).
    useEffect(() => {
        registerTokenRefreshCallback((newIdToken: string) => {
            setUser((prev: any) => prev ? { ...prev, token: newIdToken } : prev);
        });
    }, [setUser]);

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
            const refreshToken = response.AuthenticationResult?.RefreshToken ?? '';
            const payload = decodeJwtPayload(token);
            const sub = payload.sub as string;

            // Persist refresh token for silent session renewal in apiClient
            if (refreshToken) {
                await storage.setItem('refresh_token', refreshToken);
            }

            let is_new_user = false;
            try {
                const profileRes = await fetch(
                    `${getApiBaseUrl()}/user/profile?user_id=${sub}`,
                    { headers: { Authorization: `Bearer ${token}` } }
                );
                is_new_user = !profileRes.ok;
            } catch {
                is_new_user = true;
            }

            setUser({
                user_id: sub,
                email: payload.email ?? usernameOrEmail,
                username: usernameOrEmail,
                token,
                is_new_user,
            });
            initKeyInfrastructure(sub, token).catch(err =>
                console.error('[E2EE] Key init failed (will retry next login):', err)
            );

            return { success: true, is_new_user };

        } catch (error: any) {
            // Expected: unconfirmed user — send code via backend then show verification screen
            if (
                error.name === "UserNotConfirmedException" ||
                (error.name === "NotAuthorizedException" && (
                    error.message?.toLowerCase().includes("unconfirmed") ||
                    error.message?.toLowerCase().includes("invalid status") ||
                    error.message?.toLowerCase().includes("not confirmed") ||
                    error.message?.toLowerCase().includes("not verified") ||
                    error.message?.toLowerCase().includes("email not verified")
                ))
            ) {
                try {
                    await fetch(`${getApiBaseUrl()}/user/send-verification-code`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ username: usernameOrEmail }),
                    });
                } catch (sendError: any) {
                    console.warn("Could not send verification code:", sendError.message);
                }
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

    const confirmAndSignIn = async (usernameOrEmail: string, password: string, code: string) => {
        setIsLoading(true);
        try {
            const res = await fetch(`${getApiBaseUrl()}/user/verify-code`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: usernameOrEmail, code }),
            });
            const data = await res.json();
            if (!res.ok) {
                Alert.alert("Verification Failed", data.detail || "Invalid code.");
                return { success: false, codeInvalid: true };
            }
            // Code was correct — attempt sign-in. Tag failures so the UI can
            // distinguish a bad code from a post-verification login failure.
            const result = await signIn(usernameOrEmail, password);
            if (!result.success) {
                return { ...result, codeInvalid: false };
            }
            return result;
        } catch (error: any) {
            console.error("Confirmation failed:", error);
            Alert.alert("Confirmation Failed", error.message);
            return { success: false, codeInvalid: true };
        } finally {
            setIsLoading(false);
        }
    };

    const signInWithGoogle = async () => {
        setIsLoading(true);
        try {
            const { GoogleSignin } = require('@react-native-google-signin/google-signin');
            GoogleSignin.configure({
                iosClientId: '***REDACTED***',
            });
            await GoogleSignin.hasPlayServices();
            const signInResult = await GoogleSignin.signIn();
            const idToken = signInResult.data?.idToken;

            if (!idToken) {
                return { success: false };
            }

            const API_BASE_URL = getApiBaseUrl();
            const response = await fetch(`${API_BASE_URL}/auth/google`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken }),
            });

            const rawText = await response.text();

            if (!rawText || rawText.trim() === "") {
                throw new Error(`Backend returned a completely empty 0-byte response (Status: ${response.status}). The Lambda may not be returning a body.`);
            }

            let data;
            try {
                data = JSON.parse(rawText);
            } catch {
                throw new Error(`Backend returned invalid JSON: ${rawText.substring(0, 200)}`);
            }

            if (!response.ok) {
                throw new Error(data.error || 'Google sign-in failed on the backend');
            }

            // Persist refresh token for silent session renewal in apiClient
            if (data.RefreshToken) {
                await storage.setItem('refresh_token', data.RefreshToken);
            }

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
            if (error.code !== 'SIGN_IN_CANCELLED' && error.code !== 'ERR_CANCELED') {
                Alert.alert('Google Sign-In Failed', error.message);
            }
            return { success: false };
        } finally {
            setIsLoading(false);
        }
    };

    const signOut = () => {
        storage.removeItem('refresh_token').catch((err: any) =>
            console.warn('[Auth] Failed to clear refresh_token from storage:', err)
        );
        // Keys are intentionally NOT wiped on sign-out.
        // The RSA private key lives in hardware-backed SecureStore
        // (WHEN_UNLOCKED_THIS_DEVICE_ONLY) — it already requires device
        // PIN/biometrics to access, making sign-out wiping security theatre.
        // Wiping here would permanently destroy the ability to read past messages
        // on re-login, which is worse than the marginal security gain.
        // Keys are only wiped on explicit account deletion.
        setUser(null);
    };

    const updateUser = (updates: Partial<typeof user>) => {
        setUser((prevUser: any) => ({ ...prevUser, ...updates }));
    };

    return (
        <AuthContext.Provider value={{ user, isLoading, signIn, signUp, confirmAndSignIn, signInWithGoogle, signOut, updateUser }}>
            {children}
        </AuthContext.Provider>
    );
}

export default AuthProvider;
