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
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useAuth } from '@/app/context/AuthContext';
import { authenticatedFetch } from '@/utils/apiClient';

const COLORS = {
    background: '#000000',
    surface: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    error: '#D62828',
    purpleTransparent: 'rgba(139, 44, 255, 0.15)',
};

type AccountType = 'NORMAL' | 'INFLUENCER' | 'BUSINESS';
type Visibility = 'PUBLIC' | 'PRIVATE';

export default function CompleteProfileScreen() {
    const { user, updateUser } = useAuth();
    const router = useRouter();

    const [username, setUsername] = useState('');
    const [accountType, setAccountType] = useState<AccountType>('NORMAL');
    const [visibility, setVisibility] = useState<Visibility>('PUBLIC');
    const [profilePictureUri, setProfilePictureUri] = useState<string | null>(null);
    const [profilePicturePublicUrl, setProfilePicturePublicUrl] = useState<string | null>(null);
    const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [usernameError, setUsernameError] = useState('');
    const [usernameAvailable, setUsernameAvailable] = useState<boolean | null>(null);
    const [checkingUsername, setCheckingUsername] = useState(false);

    useEffect(() => {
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

    useEffect(() => {
        if (!username || username.length < 3 || !/^[a-zA-Z0-9_-]+$/.test(username)) {
            setUsernameAvailable(null);
            return;
        }
        setCheckingUsername(true);
        setUsernameAvailable(null);
        const timer = setTimeout(async () => {
            try {
                const data = await authenticatedFetch(
                    `/user/check-username?username=${encodeURIComponent(username)}`,
                    user?.token ?? ''
                );
                setUsernameAvailable(data.available);
            } catch {
                setUsernameAvailable(null);
            } finally {
                setCheckingUsername(false);
            }
        }, 500);
        return () => clearTimeout(timer);
    }, [username]);

    const handleUsernameChange = (text: string) => {
        setUsername(text);
        setUsernameAvailable(null);
        if (usernameError) validateUsername(text);
    };

    const handleAddPhoto = async () => {
        if (!user?.token || !user?.user_id) return;

        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            quality: 0.8,
        });

        if (result.canceled) return;

        const asset = result.assets[0];
        setIsUploadingPhoto(true);
        try {
            console.log('[COMPLETE_PROFILE] Step 1: Requesting presigned URL from backend');
            
            const uploadUrlResponse = await authenticatedFetch(
                '/user/media/profile-upload-url',
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        user_id: user.user_id,
                        file_name: 'profile.jpg',
                        content_type: 'image/jpeg',
                    }),
                }
            );

            console.log('[COMPLETE_PROFILE] Step 2: Got presigned URL response:', uploadUrlResponse);
            
            if (!uploadUrlResponse?.upload_url) {
                throw new Error('No upload_url in response from backend');
            }

            const { upload_url, public_url } = uploadUrlResponse;

            console.log('[COMPLETE_PROFILE] Step 3: Fetching image blob from URI:', asset.uri);
            
            const imageResponse = await fetch(asset.uri);
            if (!imageResponse.ok) {
                throw new Error(`Failed to fetch image: ${imageResponse.status}`);
            }
            
            const imageBlob = await imageResponse.blob();
            console.log('[COMPLETE_PROFILE] Step 4: Image blob size:', imageBlob.size, 'bytes');

            console.log('[COMPLETE_PROFILE] Step 5: Uploading to S3 presigned URL');
            
            const s3Response = await fetch(upload_url, {
                method: 'PUT',
                body: imageBlob,
                headers: { 'Content-Type': 'image/jpeg' },
            });

            if (!s3Response.ok) {
                throw new Error(`S3 upload failed: ${s3Response.status} ${s3Response.statusText}`);
            }

            console.log('[COMPLETE_PROFILE] Step 6: ✓ Upload successful');
            
            setProfilePictureUri(asset.uri);
            setProfilePicturePublicUrl(public_url);
        } catch (error: any) {
            console.error('[COMPLETE_PROFILE] Upload error:', error);
            Alert.alert('Upload Failed', error.message || 'Could not upload photo. You can continue without one.');
        } finally {
            setIsUploadingPhoto(false);
        }
    };

    const handleContinue = async () => {
        if (!validateUsername(username)) return;
        if (usernameAvailable === false) {
            setUsernameError('Username is already taken');
            return;
        }

        setIsLoading(true);
        try {
            if (!user?.user_id || !user?.token) {
                throw new Error('User authentication data not available');
            }

            // Location is optional at registration — Discovery will request it when first used.
            let location_lat: number | null = null;
            let location_lon: number | null = null;
            try {
                const { status } = await Location.requestForegroundPermissionsAsync();
                if (status === 'granted') {
                    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
                    location_lat = loc.coords.latitude;
                    location_lon = loc.coords.longitude;
                }
            } catch {
                // Location unavailable — proceed without it.
            }

            // PAYMENT GATE: For BUSINESS and INFLUENCER, require payment first
            if (accountType === 'INFLUENCER' || accountType === 'BUSINESS') {
                console.log('[CompleteProfile] User selected paid tier, routing to subscription...');
                router.push({
                    pathname: '/subscription',
                    params: {
                        user_id: user.user_id,
                        username,
                        account_type: accountType,
                        visibility: visibility.toLowerCase(),
                        location_lat: location_lat?.toString() || '',
                        location_lon: location_lon?.toString() || '',
                        ...(user?.first_name && { first_name: user.first_name }),
                        ...(user?.last_name && { last_name: user.last_name }),
                        ...(profilePicturePublicUrl ? { profile_picture_url: profilePicturePublicUrl } : {}),
                    },
                });
                return;
            }

            // NORMAL users: Create profile immediately
            console.log('[CompleteProfile] Creating profile for NORMAL user...');
            const body: Record<string, unknown> = {
                user_id: user.user_id,
                username,
                account_type: accountType,
                visibility: visibility.toLowerCase(),
                is_public: visibility === 'PUBLIC',
                location_lat,
                location_lon,
            };

            // Include first_name and last_name from Cognito auth
            if (user?.first_name) body.first_name = user.first_name;
            if (user?.last_name) body.last_name = user.last_name;
            if (profilePicturePublicUrl) body.profile_picture_url = profilePicturePublicUrl;

            await authenticatedFetch('/user/complete-registration', user.token, {
                method: 'POST',
                body: JSON.stringify(body),
            });

            console.log('[CompleteProfile] ✓ Profile created for NORMAL user');
            updateUser({
                is_new_user: false,
                account_type: accountType,
                is_public: visibility === 'PUBLIC',
                username,
            });
            router.replace('/(tabs)');
        } catch (error: any) {
            console.error('[CompleteProfile] Error:', error.message);
            Alert.alert('Error', error.message || 'Something went wrong. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.container}
        >
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
            >
                {/* Header */}
                <View style={styles.headerSection}>
                    <Text style={styles.welcomeTitle}>Complete Your Profile</Text>
                    <Text style={styles.welcomeSubtitle}>
                        {user?.first_name} {user?.last_name}
                    </Text>
                    <Text style={styles.instructions}>
                        Just a few details to get you started on Bubble
                    </Text>
                </View>

                {/* Profile Photo */}
                <View style={styles.photoSection}>
                    <TouchableOpacity
                        style={styles.photoButton}
                        onPress={handleAddPhoto}
                        disabled={isUploadingPhoto || isLoading}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                        {isUploadingPhoto ? (
                            <ActivityIndicator color={COLORS.purple} />
                        ) : profilePictureUri ? (
                            <Image
                                source={{ uri: profilePictureUri }}
                                style={styles.photoPreview}
                                contentFit="cover"
                            />
                        ) : (
                            <View style={styles.photoPlaceholder}>
                                <Text style={styles.photoPlaceholderIcon}>+</Text>
                                <Text style={styles.photoPlaceholderText}>Add Photo</Text>
                            </View>
                        )}
                    </TouchableOpacity>
                    {profilePictureUri && (
                        <Text style={styles.photoSuccessText}>Photo added</Text>
                    )}
                    <Text style={styles.photoOptionalText}>Optional</Text>
                </View>

                {/* Username */}
                <View style={styles.fieldSection}>
                    <Text style={styles.label}>@Username</Text>
                    <TextInput
                        style={[
                            styles.input,
                            usernameError || usernameAvailable === false ? styles.inputError : null,
                            !usernameError && usernameAvailable === true ? styles.inputAvailable : null,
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
                    ) : checkingUsername ? (
                        <Text style={styles.helperText}>Checking availability...</Text>
                    ) : usernameAvailable === true ? (
                        <Text style={styles.availableText}>✓ Username available</Text>
                    ) : usernameAvailable === false ? (
                        <Text style={styles.errorText}>Username already taken</Text>
                    ) : (
                        <Text style={styles.helperText}>3–30 characters, letters/numbers/hyphens/underscores</Text>
                    )}
                </View>

                {/* Account Type */}
                <View style={styles.fieldSection}>
                    <Text style={styles.label}>Account Type</Text>
                    <View style={styles.buttonRow}>
                        {(['NORMAL', 'INFLUENCER', 'BUSINESS'] as AccountType[]).map((type) => (
                            <TouchableOpacity
                                key={type}
                                style={[
                                    styles.selectorButton,
                                    accountType === type && styles.selectorButtonActive,
                                ]}
                                onPress={() => setAccountType(type)}
                                disabled={isLoading}
                                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                            >
                                <Text
                                    style={[
                                        styles.selectorButtonText,
                                        accountType === type && styles.selectorButtonTextActive,
                                    ]}
                                >
                                    {type}
                                </Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>

                {/* Visibility */}
                <View style={styles.fieldSection}>
                    <Text style={styles.label}>Profile Visibility</Text>
                    <View style={styles.buttonRow}>
                        {(['PUBLIC', 'PRIVATE'] as Visibility[]).map((v) => (
                            <TouchableOpacity
                                key={v}
                                style={[
                                    styles.selectorButton,
                                    styles.visibilityButton,
                                    visibility === v && styles.selectorButtonActive,
                                ]}
                                onPress={() => setVisibility(v)}
                                disabled={isLoading}
                                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                            >
                                <Text
                                    style={[
                                        styles.selectorButtonText,
                                        visibility === v && styles.selectorButtonTextActive,
                                    ]}
                                >
                                    {v}
                                </Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>

                {/* Submit */}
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
        paddingHorizontal: 24,
        paddingTop: 48,
        paddingBottom: 40,
    },
    headerSection: {
        alignItems: 'center',
        marginBottom: 32,
    },
    welcomeTitle: {
        fontSize: 28,
        fontWeight: '900',
        color: COLORS.white,
        marginBottom: 8,
        textAlign: 'center',
    },
    welcomeSubtitle: {
        fontSize: 16,
        fontWeight: '600',
        color: COLORS.lightText,
        marginBottom: 8,
    },
    instructions: {
        fontSize: 14,
        color: COLORS.lightText,
        textAlign: 'center',
        lineHeight: 20,
    },
    photoSection: {
        alignItems: 'center',
        marginBottom: 28,
    },
    photoButton: {
        width: 96,
        height: 96,
        borderRadius: 48,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: COLORS.surface,
    },
    photoPreview: {
        width: 96,
        height: 96,
        borderRadius: 48,
    },
    photoPlaceholder: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    photoPlaceholderIcon: {
        fontSize: 28,
        color: COLORS.purple,
        lineHeight: 32,
    },
    photoPlaceholderText: {
        fontSize: 11,
        color: COLORS.lightText,
        marginTop: 2,
    },
    photoSuccessText: {
        fontSize: 12,
        color: COLORS.purple,
        marginTop: 6,
        fontWeight: '600',
    },
    photoOptionalText: {
        fontSize: 11,
        color: COLORS.greyText,
        marginTop: 4,
    },
    fieldSection: {
        marginBottom: 24,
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
        height: 56,
    },
    inputError: {
        borderColor: COLORS.error,
    },
    inputAvailable: {
        borderColor: '#22C55E',
    },
    errorText: {
        fontSize: 12,
        color: COLORS.error,
        marginTop: 6,
    },
    helperText: {
        fontSize: 12,
        color: COLORS.lightText,
        marginTop: 6,
    },
    availableText: {
        fontSize: 12,
        color: '#22C55E',
        marginTop: 6,
        fontWeight: '700',
    },
    buttonRow: {
        flexDirection: 'row',
        gap: 10,
    },
    selectorButton: {
        flex: 1,
        paddingVertical: 12,
        borderRadius: 16,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.surface,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 44,
    },
    visibilityButton: {
        flex: 1,
    },
    selectorButtonActive: {
        borderColor: COLORS.purple,
        backgroundColor: COLORS.purpleTransparent,
    },
    selectorButtonText: {
        fontSize: 12,
        fontWeight: '700',
        color: COLORS.lightText,
        letterSpacing: 0.5,
    },
    selectorButtonTextActive: {
        color: COLORS.purple,
    },
    continueButton: {
        backgroundColor: COLORS.purple,
        borderRadius: 20,
        paddingVertical: 16,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 8,
        minHeight: 54,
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
});
