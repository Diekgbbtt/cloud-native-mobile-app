import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    ActivityIndicator,
    Alert,
    Image,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { authenticatedFetch } from '@/utils/apiClient';

const COLORS = {
    background: '#000000',
    surface: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    success: '#06A77D',
};

export default function CompleteProfileScreen() {
    const { user, updateUser, signOut } = useAuth();
    const { showToast } = useToast();
    const router = useRouter();

    const [username, setUsername] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [usernameError, setUsernameError] = useState('');

    useEffect(() => {
        // Pre-fill with email or name
        if (user?.first_name) {
            setUsername(user.first_name.toLowerCase());
        } else if (user?.email) {
            setUsername(user.email.split('@')[0].toLowerCase());
        }
    }, [user]);

    const validateUsername = (name: string): boolean => {
        if (!name || name.length < 3) {
            setUsernameError('Username must be at least 3 characters');
            return false;
        }
        if (name.length > 30) {
            setUsernameError('Username must be 30 characters or less');
            return false;
        }
        if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
            setUsernameError('Username can only contain letters, numbers, hyphens, and underscores');
            return false;
        }
        setUsernameError('');
        return true;
    };

    const handleUsernameChange = (text: string) => {
        setUsername(text);
        if (usernameError) {
            validateUsername(text);
        }
    };

    const handleContinue = async () => {
        if (!validateUsername(username)) {
            return;
        }

        setIsLoading(true);
        try {
            if (!user?.user_id || !user?.token) {
                throw new Error('User authentication data not available');
            }

            console.log('[FRONTEND: CompleteProfile] Updating user profile with username:', username);

            await authenticatedFetch(
                `/user/profile`,
                user.token,
                {
                    method: 'PUT',
                    body: JSON.stringify({
                        user_id: user.user_id,
                        username: username,
                        email: user.email,
                        first_name: user.first_name || '',
                        last_name: user.last_name || '',
                        profile_picture_url: user.profile_picture_url || '',
                        location_lat: 0,
                        location_lon: 0,
                        event_discovery_radius_km: 20,
                        account_type: 'NORMAL',
                    }),
                }
            );

            console.log('[FRONTEND: CompleteProfile] ✓ Profile updated, updating auth state');
            
            // Update the auth context to mark user as no longer new
            // This will trigger the routing guard in app/_layout.tsx to automatically redirect to feed
            updateUser({
                username,
                is_new_user: false,
            });
            
            showToast('Welcome to Bubble! 🫧', 'success');
            // Auto-navigate after a brief delay
            setTimeout(() => {
                router.replace('/(tabs)');
            }, 1000);
        } catch (error: any) {
            console.error('[FRONTEND: CompleteProfile] Profile update error:', error.message);
            showToast(error.message || 'Failed to update profile', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleSkip = () => {
        Alert.alert('Skip', 'You can set your username later in your profile settings.', [
            {
                text: 'Cancel',
                onPress: () => {},
            },
            {
                text: 'Continue Anyway',
                onPress: async () => {
                    if (!user?.user_id || !user?.token) {
                        router.replace('/(tabs)');
                        return;
                    }
                    const defaultUsername = `user_${Math.random().toString(36).substr(2, 9)}`;
                    try {
                        await authenticatedFetch(
                            `/user/profile`,
                            user.token,
                            {
                                method: 'PUT',
                                body: JSON.stringify({
                                    user_id: user.user_id,
                                    username: defaultUsername,
                                    email: user.email,
                                    first_name: user.first_name || '',
                                    last_name: user.last_name || '',
                                    profile_picture_url: user.profile_picture_url || '',
                                    location_lat: 0,
                                    location_lon: 0,
                                    event_discovery_radius_km: 20,
                                    account_type: 'NORMAL',
                                }),
                            }
                        );
                        updateUser({ username: defaultUsername, is_new_user: false });
                    } catch {
                        // Non-fatal: still proceed to app; user can fix username in settings
                    }
                    router.replace('/(tabs)');
                },
            },
        ]);
    };

    return (
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.container}
        >
            <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                <View style={styles.headerSection}>
                    {user?.profile_picture_url && (
                        <Image
                            source={{ uri: user.profile_picture_url }}
                            style={styles.profilePicture}
                        />
                    )}
                    <View style={styles.welcomeBox}>
                        <Text style={styles.welcomeTitle}>Welcome to Bubble!</Text>
                        <Text style={styles.welcomeSubtitle}>
                            {user?.first_name} {user?.last_name}
                        </Text>
                        <Text style={styles.instructions}>
                            Choose a unique @username to complete your profile
                        </Text>
                    </View>
                </View>

                <View style={styles.formSection}>
                    <View style={styles.inputContainer}>
                        <Text style={styles.label}>@Username</Text>
                        <TextInput
                            style={[
                                styles.input,
                                usernameError ? styles.inputError : {},
                            ]}
                            placeholder="Enter your username"
                            placeholderTextColor={COLORS.greyText}
                            value={username}
                            onChangeText={handleUsernameChange}
                            editable={!isLoading}
                            autoCapitalize="none"
                            autoComplete="off"
                            autoCorrect={false}
                        />
                        {usernameError ? (
                            <Text style={styles.errorText}>{usernameError}</Text>
                        ) : (
                            <Text style={styles.helperText}>3-30 characters, letters/numbers/hyphens/underscores</Text>
                        )}
                    </View>

                    <TouchableOpacity
                        style={[styles.continueButton, isLoading && styles.buttonDisabled]}
                        onPress={handleContinue}
                        disabled={isLoading}
                    >
                        {isLoading ? (
                            <ActivityIndicator color={COLORS.white} />
                        ) : (
                            <Text style={styles.continueButtonText}>Continue to Bubble</Text>
                        )}
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={styles.skipButton}
                        onPress={handleSkip}
                        disabled={isLoading}
                    >
                        <Text style={styles.skipButtonText}>Skip for now</Text>
                    </TouchableOpacity>
                </View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    scrollContent: {
        paddingHorizontal: 20,
        paddingVertical: 40,
    },
    headerSection: {
        alignItems: 'center',
        marginBottom: 40,
    },
    profilePicture: {
        width: 100,
        height: 100,
        borderRadius: 50,
        marginBottom: 20,
        borderWidth: 2,
        borderColor: COLORS.purple,
    },
    welcomeBox: {
        alignItems: 'center',
    },
    welcomeTitle: {
        fontSize: 28,
        fontWeight: '900',
        color: COLORS.white,
        marginBottom: 8,
    },
    welcomeSubtitle: {
        fontSize: 16,
        fontWeight: '600',
        color: COLORS.lightText,
        marginBottom: 12,
    },
    instructions: {
        fontSize: 14,
        color: COLORS.lightText,
        textAlign: 'center',
        lineHeight: 20,
    },
    formSection: {
        marginTop: 20,
    },
    inputContainer: {
        marginBottom: 30,
    },
    label: {
        fontSize: 14,
        fontWeight: '700',
        color: COLORS.white,
        marginBottom: 10,
    },
    input: {
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 20,
        paddingHorizontal: 16,
        paddingVertical: 14,
        fontSize: 16,
        color: COLORS.white,
        backgroundColor: COLORS.surface,
        height: 60,
    },
    inputError: {
        borderColor: '#D62828',
    },
    errorText: {
        fontSize: 12,
        color: '#D62828',
        marginTop: 8,
    },
    helperText: {
        fontSize: 12,
        color: COLORS.lightText,
        marginTop: 8,
    },
    continueButton: {
        backgroundColor: COLORS.purple,
        borderRadius: 20,
        paddingVertical: 16,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 12,
    },
    buttonDisabled: {
        opacity: 0.6,
    },
    continueButtonText: {
        fontSize: 16,
        fontWeight: '800',
        color: COLORS.white,
        letterSpacing: 0.5,
    },
    skipButton: {
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 20,
        paddingVertical: 14,
        alignItems: 'center',
    },
    skipButtonText: {
        fontSize: 14,
        fontWeight: '700',
        color: COLORS.lightText,
    },
});
