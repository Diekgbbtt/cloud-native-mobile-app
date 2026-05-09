import React, { createContext, useContext, useState, useEffect } from 'react';
import { Alert } from 'react-native';
import { getApiBaseUrl } from '@/constants/apiUrl';

export const AuthContext = createContext<any>({
    user: null,
    isLoading: false,
    signInWithGoogle: async () => ({ success: false }),
    signOut: () => {},
    updateUser: () => {},
});

export function useAuth() { return useContext(AuthContext); }

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<any>(null);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => { setIsLoading(false); }, []);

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
            if (!rawText || rawText.trim() === '') {
                throw new Error(`Backend returned empty response (Status: ${response.status}).`);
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

    const signOut = () => { setUser(null); };

    const updateUser = (updates: Partial<typeof user>) => {
        setUser((prevUser: any) => ({ ...prevUser, ...updates }));
    };

    return (
        <AuthContext.Provider value={{ user, isLoading, signInWithGoogle, signOut, updateUser }}>
            {children}
        </AuthContext.Provider>
    );
}

export default AuthProvider;
