import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    TextInput,
    Image,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    Alert,
    Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '@/app/context/AuthContext';
import { useToast } from '@/app/context/ToastContext';
import { authenticatedFetch } from '@/utils/apiClient';
import { BubbleColors } from '@/constants/theme';

const COLORS = {
    background: BubbleColors.background || '#000000',
    cardDark: BubbleColors.surface || '#111111',
    purple: BubbleColors.primary || '#8B2CFF',
    white: BubbleColors.text || '#FFFFFF',
    greyText: BubbleColors.textSecondary || '#444444',
    lightText: '#A0A0A0',
    borderColor: BubbleColors.border || '#333333',
    red: BubbleColors.danger || '#E53935',
    success: '#06A77D',
};

interface EditableProfile {
    firstName: string;
    lastName: string;
    bio: string;
    eventDiscoveryRadiusKm: number;
    profilePictureUrl: string | null;
    imageChanged: boolean;
    newImageUri: string | null;
    isPublic: boolean;
}

export default function EditProfileScreen() {
    const router = useRouter();
    const { user, updateUser } = useAuth();
    const { showToast } = useToast();

    // Form state
    const [profile, setProfile] = useState<EditableProfile>({
        firstName: user?.first_name || '',
        lastName: user?.last_name || '',
        bio: (user as any)?.bio || '',
        eventDiscoveryRadiusKm: (user as any)?.event_discovery_radius_km || 20,
        profilePictureUrl: user?.profile_picture_url || null,
        imageChanged: false,
        newImageUri: null,
        isPublic: (user as any)?.is_public || false,
    });

    const [saving, setSaving] = useState(false);
    const [uploadingImage, setUploadingImage] = useState(false);

    // Fetch the real profile from the API so is_public reflects the stored value,
    // not the stale AuthContext (which never persists is_public after registration).
    useEffect(() => {
        if (!user?.user_id || !user?.token) return;
        authenticatedFetch(`/user/profile?user_id=${user.user_id}`, user.token)
            .then((data) => {
                setProfile(prev => ({ ...prev, isPublic: data.is_public ?? false }));
            })
            .catch(() => {});
    }, [user?.user_id]);

    // Determine if form has changes
    const hasChanges = 
        profile.firstName !== (user?.first_name || '') ||
        profile.lastName !== (user?.last_name || '') ||
        profile.bio !== ((user as any)?.bio || '') ||
        profile.eventDiscoveryRadiusKm !== ((user as any)?.event_discovery_radius_km || 20) ||
        profile.isPublic !== ((user as any)?.is_public || false) ||
        profile.imageChanged;

    // Handle image picker
    const handlePickImage = async () => {
        try {
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.8,
            });

            if (!result.canceled && result.assets[0]) {
                const asset = result.assets[0];
                console.log('[FRONTEND: EditProfile] Image selected:', asset.uri);
                setProfile(prev => ({
                    ...prev,
                    newImageUri: asset.uri,
                    imageChanged: true,
                }));
                showToast('Image selected. Hit save to upload.', 'success');
            }
        } catch (error: any) {
            console.error('[FRONTEND: EditProfile] Image picker error:', error);
            showToast('Failed to pick image', 'error');
        }
    };

    // Upload image to S3 via presigned URL
    const uploadImageToS3 = async (imageUri: string): Promise<string | null> => {
        if (!user?.user_id || !user?.token) {
            throw new Error('User authentication data not available');
        }

        setUploadingImage(true);
        try {
            console.log('[FRONTEND: EditProfile] Starting S3 image upload');

            // Step 1: Get presigned URL from backend
            console.log('[FRONTEND: EditProfile] Requesting presigned URL from backend');
            const timestamp = Date.now();
            const fileName = `profile_${user.user_id}_${timestamp}.jpg`;

            const presignedResponse = await authenticatedFetch(
                `/user/media/profile-upload-url`,
                user.token,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        user_id: user.user_id,
                        file_name: fileName,
                        content_type: 'image/jpeg',
                    }),
                }
            );

            const { upload_url: presignedUrl, public_url: publicUrl } = presignedResponse;
            console.log('[FRONTEND: EditProfile] Got presigned URL, uploading to S3');

            // Step 2: Read image and convert to blob
            const response = await fetch(imageUri);
            const blob = await response.blob();
            console.log('[FRONTEND: EditProfile] Image blob created, size:', blob.size);

            // Step 3: Upload to S3 using presigned URL (NO auth token needed for S3!)
            console.log('[FRONTEND: EditProfile] Uploading blob to S3');
            const uploadResponse = await fetch(presignedUrl, {
                method: 'PUT',
                body: blob,
                headers: {
                    'Content-Type': 'image/jpeg',
                },
            });

            if (!uploadResponse.ok) {
                throw new Error(`S3 upload failed: HTTP ${uploadResponse.status}`);
            }

            console.log('[FRONTEND: EditProfile] ✓ Image uploaded to S3 successfully');
            return publicUrl;
        } catch (error: any) {
            console.error('[FRONTEND: EditProfile] S3 upload error:', error);
            throw new Error(`Image upload failed: ${error.message}`);
        } finally {
            setUploadingImage(false);
        }
    };

    // Save profile changes
    const handleSave = async () => {
        if (!hasChanges) {
            showToast('No changes to save', 'info');
            return;
        }

        if (!user?.user_id || !user?.token) {
            showToast('User authentication data not available', 'error');
            return;
        }

        setSaving(true);
        try {
            console.log('[FRONTEND: EditProfile] Starting save process');

            // Build patch payload - only include changed fields
            const patchPayload: any = {};

            if (profile.firstName !== (user?.first_name || '')) {
                patchPayload.first_name = profile.firstName;
            }
            if (profile.lastName !== (user?.last_name || '')) {
                patchPayload.last_name = profile.lastName;
            }
            if (profile.bio !== ((user as any)?.bio || '')) {
                patchPayload.bio = profile.bio;
            }
            if (profile.eventDiscoveryRadiusKm !== ((user as any)?.event_discovery_radius_km || 20)) {
                patchPayload.event_discovery_radius_km = profile.eventDiscoveryRadiusKm;
            }

            if (profile.isPublic !== ((user as any)?.is_public || false)) {
                patchPayload.is_public = profile.isPublic;
            }

            // Upload image if changed
            let finalProfilePictureUrl = null;
            if (profile.imageChanged && profile.newImageUri) {
                console.log('[FRONTEND: EditProfile] Uploading new profile picture');
                finalProfilePictureUrl = await uploadImageToS3(profile.newImageUri);
                patchPayload.profile_picture_url = finalProfilePictureUrl;
            }

            console.log('[FRONTEND: EditProfile] Sending PATCH request with payload:', patchPayload);

            // Send PATCH request
            const response = await authenticatedFetch(
                `/user/profile?user_id=${user.user_id}`,
                user.token,
                {
                    method: 'PATCH',
                    body: JSON.stringify(patchPayload),
                }
            );

            console.log('[FRONTEND: EditProfile] ✓ Profile updated successfully');

            // Update auth context with new data
            const contextUpdates: any = {
                first_name: profile.firstName,
                last_name: profile.lastName,
            };

            if (profile.bio) {
                (contextUpdates as any).bio = profile.bio;
            }
            if (profile.eventDiscoveryRadiusKm) {
                (contextUpdates as any).event_discovery_radius_km = profile.eventDiscoveryRadiusKm;
            }
            (contextUpdates as any).is_public = profile.isPublic;
            if (finalProfilePictureUrl) {
                contextUpdates.profile_picture_url = finalProfilePictureUrl;
            }

            updateUser(contextUpdates);
            showToast('Profile updated successfully! 🎉', 'success');

            // Navigate back to profile
            setTimeout(() => {
                router.back();
            }, 500);
        } catch (error: any) {
            console.error('[FRONTEND: EditProfile] Save error:', error.message);
            showToast(error.message || 'Failed to save profile', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleCancel = () => {
        if (hasChanges) {
            Alert.alert(
                'Discard Changes?',
                'You have unsaved changes. Are you sure you want to discard them?',
                [
                    { text: 'Keep Editing', onPress: () => {} },
                    { text: 'Discard', onPress: () => router.back(), style: 'destructive' },
                ],
                { cancelable: false }
            );
        } else {
            router.back();
        }
    };

    const displayAvatarUri = profile.newImageUri || profile.profilePictureUrl || 'https://i.pravatar.cc/150?img=11';

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }} edges={['top', 'left', 'right']}>
            {/* ---- FIXED HEADER ---- */}
            <View style={[styles.header, { zIndex: 10 }]}>
                <TouchableOpacity onPress={handleCancel} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                    <Ionicons name="chevron-back" size={28} color={COLORS.white} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>EDIT PROFILE</Text>
                <View style={{ width: 28 }} />
            </View>

            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={{ flex: 1 }}
            >
                <ScrollView
                    style={styles.scrollView}
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={false}
                >

                {/* ---- AVATAR SECTION ---- */}
                <View style={styles.avatarSection}>
                    <TouchableOpacity
                        style={styles.avatarContainer}
                        onPress={handlePickImage}
                        disabled={uploadingImage}
                    >
                        <Image
                            source={{ uri: displayAvatarUri }}
                            style={styles.avatarImage}
                        />
                        <View style={styles.avatarOverlay}>
                            {uploadingImage ? (
                                <ActivityIndicator color={COLORS.white} size="small" />
                            ) : (
                                <>
                                    <Ionicons name="camera" size={24} color={COLORS.white} />
                                    <Text style={styles.avatarLabel}>CHANGE</Text>
                                </>
                            )}
                        </View>
                    </TouchableOpacity>
                    <Text style={styles.avatarHint}>TAP TO CHANGE PHOTO</Text>
                </View>

                {/* ---- FORM SECTION ---- */}
                <View style={styles.formSection}>
                    {/* First Name */}
                    <View style={styles.formGroup}>
                        <Text style={styles.label}>FIRST NAME</Text>
                        <TextInput
                            style={styles.input}
                            placeholder="First name"
                            placeholderTextColor={COLORS.greyText}
                            value={profile.firstName}
                            onChangeText={(text) => setProfile(prev => ({ ...prev, firstName: text }))}
                            maxLength={50}
                            editable={!saving}
                        />
                    </View>

                    {/* Last Name */}
                    <View style={styles.formGroup}>
                        <Text style={styles.label}>LAST NAME</Text>
                        <TextInput
                            style={styles.input}
                            placeholder="Last name"
                            placeholderTextColor={COLORS.greyText}
                            value={profile.lastName}
                            onChangeText={(text) => setProfile(prev => ({ ...prev, lastName: text }))}
                            maxLength={50}
                            editable={!saving}
                        />
                    </View>

                    {/* Bio */}
                    <View style={styles.formGroup}>
                        <Text style={styles.label}>BIO</Text>
                        <TextInput
                            style={[styles.input, styles.bioInput]}
                            placeholder="Tell us about yourself..."
                            placeholderTextColor={COLORS.greyText}
                            value={profile.bio}
                            onChangeText={(text) => setProfile(prev => ({ ...prev, bio: text.slice(0, 500) }))}
                            maxLength={500}
                            multiline={true}
                            numberOfLines={4}
                            editable={!saving}
                        />
                        <Text style={styles.charCount}>{profile.bio.length}/500</Text>
                    </View>

                    {/* Event Discovery Radius */}
                    <View style={styles.formGroup}>
                        <Text style={styles.label}>EVENT DISCOVERY RADIUS</Text>
                        <View style={styles.radiusContainer}>
                            <TextInput
                                style={styles.radiusInput}
                                placeholder="20"
                                placeholderTextColor={COLORS.greyText}
                                value={profile.eventDiscoveryRadiusKm.toString()}
                                onChangeText={(text) => {
                                    const num = parseInt(text) || 20;
                                    const clamped = Math.max(1, Math.min(num, 500));
                                    setProfile(prev => ({ ...prev, eventDiscoveryRadiusKm: clamped }));
                                }}
                                keyboardType="number-pad"
                                editable={!saving}
                            />
                            <Text style={styles.radiusUnit}>KM</Text>
                        </View>
                        <Text style={styles.hint}>Search radius for nearby events (1-500 km)</Text>
                    </View>

                    {/* Public Profile Toggle */}
                    <View style={styles.privacySection}>
                        <View style={styles.privacyContent}>
                            <Text style={styles.label}>PUBLIC PROFILE</Text>
                            <Text style={styles.privacySubtitle}>Allow non-friends to see your daily posts</Text>
                        </View>
                        <Switch
                            value={profile.isPublic}
                            onValueChange={(value) => setProfile(prev => ({ ...prev, isPublic: value }))}
                            trackColor={{ false: COLORS.greyText, true: COLORS.purple }}
                            thumbColor={profile.isPublic ? COLORS.white : COLORS.lightText}
                            disabled={saving}
                        />
                    </View>
                </View>

                {/* ---- ACTION BUTTONS ---- */}
                <View style={styles.actionButtons}>
                    {/* Save Button */}
                    <TouchableOpacity
                        style={[styles.saveButton, (!hasChanges || saving) && { opacity: 0.5 }]}
                        onPress={handleSave}
                        disabled={!hasChanges || saving}
                    >
                        {saving ? (
                            <ActivityIndicator color={COLORS.white} size="small" />
                        ) : (
                            <>
                                <Ionicons name="checkmark" size={18} color={COLORS.white} style={{ marginRight: 8 }} />
                                <Text style={styles.saveButtonText}>SAVE CHANGES</Text>
                            </>
                        )}
                    </TouchableOpacity>

                    {/* Cancel Button */}
                    <TouchableOpacity
                        style={styles.cancelButton}
                        onPress={handleCancel}
                        disabled={saving}
                    >
                        <Ionicons name="close" size={18} color={COLORS.lightText} style={{ marginRight: 8 }} />
                        <Text style={styles.cancelButtonText}>CANCEL</Text>
                    </TouchableOpacity>
                </View>

                <View style={{ height: 40 }} />
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    scrollView: {
        flex: 1,
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 20,
    },

    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderBottomWidth: 2,
        borderBottomColor: COLORS.borderColor,
    },
    headerTitle: {
        fontSize: 20,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 1,
    },

    avatarSection: {
        alignItems: 'center',
        marginVertical: 32,
    },
    avatarContainer: {
        position: 'relative',
        marginBottom: 16,
    },
    avatarImage: {
        width: 140,
        height: 140,
        borderRadius: 70,
        borderWidth: 3,
        borderColor: COLORS.purple,
        backgroundColor: COLORS.cardDark,
    },
    avatarOverlay: {
        position: 'absolute',
        inset: 0,
        borderRadius: 70,
        backgroundColor: 'rgba(139, 44, 255, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 3,
        borderColor: COLORS.purple,
    },
    avatarLabel: {
        color: COLORS.white,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 1.5,
        marginTop: 6,
    },
    avatarHint: {
        color: COLORS.lightText,
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 1,
        textAlign: 'center',
    },

    formSection: {
        marginBottom: 24,
    },
    formGroup: {
        marginBottom: 20,
    },
    label: {
        color: COLORS.lightText,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.5,
        marginBottom: 8,
    },
    input: {
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 16,
        paddingHorizontal: 16,
        paddingVertical: 14,
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '600',
        backgroundColor: COLORS.cardDark,
    },
    bioInput: {
        textAlignVertical: 'top',
        paddingVertical: 14,
    },
    charCount: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.5,
        marginTop: 6,
        textAlign: 'right',
    },

    radiusContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    radiusInput: {
        flex: 1,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 16,
        paddingHorizontal: 16,
        paddingVertical: 14,
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '600',
        backgroundColor: COLORS.cardDark,
    },
    radiusUnit: {
        color: COLORS.purple,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1,
    },
    hint: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.5,
        marginTop: 6,
    },

    privacySection: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        borderRadius: 16,
        paddingHorizontal: 16,
        paddingVertical: 14,
        backgroundColor: COLORS.cardDark,
        marginTop: 24,
    },
    privacyContent: {
        flex: 1,
    },
    privacySubtitle: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '600',
        letterSpacing: 0.3,
        marginTop: 4,
    },

    actionButtons: {
        gap: 12,
        marginTop: 32,
    },
    saveButton: {
        borderRadius: 30,
        paddingVertical: 18,
        paddingHorizontal: 24,
        backgroundColor: COLORS.purple,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: COLORS.purple,
    },
    saveButtonText: {
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 2,
    },

    cancelButton: {
        borderRadius: 30,
        paddingVertical: 18,
        paddingHorizontal: 24,
        backgroundColor: 'transparent',
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    cancelButtonText: {
        color: COLORS.lightText,
        fontSize: 14,
        fontWeight: '900',
        letterSpacing: 2,
    },
});
