import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, KeyboardAvoidingView, Platform, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useAuth } from '@/app/context/AuthContext';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';

// ==========================================
// BUBBLE ELECTRIC BRAND PALETTE
// ==========================================
const COLORS = {
    background: '#000000',
    cardDark: '#111111',       
    purple: '#8B2CFF',         
    white: '#FFFFFF',
    greyText: '#444444', 
    lightText: '#A0A0A0',
    borderColor: '#333333', 
    danger: '#E53935',
    warning: '#F5A623',
    success: '#8B2CFF' 
};

export default function SignUpScreen() {
    const isNativeBuild = Constants.appOwnership !== 'expo';
    const router = useRouter();
    const { signUp, signInWithGoogle, isLoading } = useAuth();

    // Form State
    const [username, setUsername] = useState('');
    const [firstName, setFirstName] = useState('');
    const [surname, setSurname] = useState('');
    const [email, setEmail] = useState('');
    const [dob, setDob] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState('');

    const [agreed, setAgreed] = useState(false);
    const [showTermsModal, setShowTermsModal] = useState(false);
    const [visibility, setVisibility] = useState<'private' | 'public'>('private');
    const [image, setImage] = useState<string | null>(null);
    const [accountType, setAccountType] = useState('NORMAL');
    const [locationGranted, setLocationGranted] = useState(false);
    const [locationError, setLocationError] = useState('');

    const pickImage = async () => {
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            allowsEditing: true,
            aspect: [1, 1],
            quality: 0.7,
        });

        if (!result.canceled) {
            setImage(result.assets[0].uri);
        }
    };

    const requestLocationPermission = async () => {
        setLocationError('');

        const { status } = await Location.requestForegroundPermissionsAsync();

        if (status !== 'granted') {
            setLocationGranted(false);
            setLocationError('LOCATION PERMISSION REQUIRED.');
            return false;
        }

        try {
            const location = await Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.High,
            });

            console.log("📍 LOCATION:", location.coords);

            setLocationGranted(true);
            return location.coords;

        } catch (err) {
            console.log("❌ LOCATION ERROR:", err);
            setLocationError('FAILED TO GET LOCATION.');
            return false;
        }
    };

    // Password strength check
    const getPasswordStrength = () => {
        let strength = 0;
        if (password.length >= 8) strength++;
        if (/[A-Z]/.test(password)) strength++;
        if (/[0-9]/.test(password)) strength++;
        return strength;
    };

    const passwordStrength = getPasswordStrength();
    const isFormValid =
        username &&
        firstName &&
        surname &&
        email &&
        dob &&
        password &&
        passwordStrength === 3 &&
        agreed;

    const handleSignUp = async () => {
        setError('');
        setLocationError('');

        if (!isFormValid) {
            setError('COMPLETE ALL FIELDS & MEET PASSWORD SEC LEVEL.');
            return;
        }

        const hasLocation = await requestLocationPermission();
        if (!hasLocation) {
            setError('Location permission is required.');
            return;
        };

        const location = await Location.getCurrentPositionAsync({});

        if (accountType === 'INFLUENCER' || accountType === 'BUSINESS') {
                console.log("Redirecting to Subscription...");
                
                // Use push to keep the signup data in the background
                router.push({
                    pathname: '/subscription',
                    params: { 
                        role: accountType,
                        username,
                        email,
                        password,
                        firstName,
                        surname,
                        lat: location.coords.latitude,
                        lon: location.coords.longitude
                    }
                });

                return; // <--- THIS MUST BE HERE. Nothing below this line will execute.
            }

            // 5. This block ONLY runs for 'NORMAL' users
            try {
                await signUp(username, email, password, {
                    firstName,
                    surname,
                    accountType: 'NORMAL',
                    lat: location.coords.latitude,
                    lon: location.coords.longitude
                });
                router.replace('/login');
            } catch (err: any) {
                setError(err.message);
            }
        };


    return (
        <View style={styles.container}>
            <KeyboardAvoidingView 
                style={{ flex: 1 }} 
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            >
                <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                    
                    {/* Header */}
                    <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
                        <Ionicons name="arrow-back" size={32} color={COLORS.white} />
                    </TouchableOpacity>

                    {/* LOUD TITLE */}
                    <View style={styles.titleSection}>
                        <Text style={styles.title}>JOIN /</Text>
                        <Text style={styles.titleHighlight}>THE BUBBLE</Text>
                    </View>
                    <Text style={styles.subtitle}>INITIALIZE YOUR ACCOUNT.</Text>

                    {/* Brutalist Error Box */}
                    {error ? (
                        <View style={styles.errorBox}>
                            <Ionicons name="warning" size={20} color={COLORS.danger} />
                            <Text style={styles.errorText}>{error}</Text>
                        </View>
                    ) : null}

                    {/* Google Sign-In option — native builds only */}
                    {isNativeBuild && (
                        <>
                            {/* Google Sign-In button */}
                            <TouchableOpacity
                                onPress={signInWithGoogle}
                                style={styles.googleButton}
                                disabled={isLoading}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                                <Ionicons name="logo-google" size={20} color={COLORS.white} style={styles.googleIcon} />
                                <Text style={styles.googleButtonText}>CONTINUE WITH GOOGLE</Text>
                            </TouchableOpacity>

                            {/* OR divider */}
                            <View style={styles.orContainer}>
                                <View style={styles.orLine} />
                                <Text style={styles.orText}>OR</Text>
                                <View style={styles.orLine} />
                            </View>
                        </>
                    )}

                    {/* FORM SECTION */}
                    <View style={styles.formSection}>
                        
                        <View style={styles.fieldGroup}>
                            <Text style={styles.label}>USERNAME</Text>
                            <TextInput
                                placeholder="YOUR_HANDLE"
                                placeholderTextColor={COLORS.greyText}
                                style={styles.input}
                                value={username}
                                onChangeText={setUsername}
                                autoCapitalize="none"
                            />
                        </View>

                        <View style={styles.twoColumnRow}>
                            <View style={[styles.fieldGroup, { flex: 1, marginRight: 15 }]}>
                                <Text style={styles.label}>FIRST NAME</Text>
                                <TextInput
                                    placeholder="JOHN"
                                    placeholderTextColor={COLORS.greyText}
                                    style={styles.input}
                                    value={firstName}
                                    onChangeText={setFirstName}
                                />
                            </View>
                            <View style={[styles.fieldGroup, { flex: 1 }]}>
                                <Text style={styles.label}>LAST NAME</Text>
                                <TextInput
                                    placeholder="DOE"
                                    placeholderTextColor={COLORS.greyText}
                                    style={styles.input}
                                    value={surname}
                                    onChangeText={setSurname}
                                />
                            </View>
                        </View>

                        <View style={styles.fieldGroup}>
                            <Text style={styles.label}>EMAIL ADDRESS</Text>
                            <TextInput
                                placeholder="USER@NODE.COM"
                                placeholderTextColor={COLORS.greyText}
                                style={styles.input}
                                value={email}
                                onChangeText={setEmail}
                                autoCapitalize="none"
                                keyboardType="email-address"
                            />
                        </View>

                        <View style={styles.fieldGroup}>
                            <Text style={styles.label}>DATE OF BIRTH</Text>
                            <TextInput
                                placeholder="YYYY-MM-DD"
                                placeholderTextColor={COLORS.greyText}
                                style={styles.input}
                                value={dob}
                                onChangeText={setDob}
                            />
                        </View>

                        {/* IMAGE UPLOAD */}
                        <TouchableOpacity style={styles.imagePicker} onPress={pickImage}>
                            <Ionicons name="image-outline" size={22} color={COLORS.white} />
                            <Text style={styles.imageText}>
                                {image ? 'IMAGE SELECTED' : 'UPLOAD PROFILE IMAGE'}
                            </Text>
                        </TouchableOpacity>

                        <Text style={styles.sectionTitle}>PROFILE VISIBILITY</Text>

                        <View style={styles.visibilityContainer}>
                            <TouchableOpacity
                                style={[styles.visibilityOption, visibility === 'private' && styles.selectedOption]}
                                onPress={() => setVisibility('private')}
                            >
                                <Ionicons name="lock-closed" size={16} color={COLORS.white} />
                                <Text style={styles.visibilityText}>PRIVATE</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={[styles.visibilityOption, visibility === 'public' && styles.selectedOption]}
                                onPress={() => setVisibility('public')}
                            >
                                <Ionicons name="globe-outline" size={16} color={COLORS.white} />
                                <Text style={styles.visibilityText}>PUBLIC</Text>
                            </TouchableOpacity>
                        </View>

                        <Text style={styles.sectionTitle}>ACCOUNT TYPE</Text>
                        <View style={styles.roleContainer}>
                            {[
                                { label: 'USER', value: 'NORMAL', icon: 'person-outline' },
                                { label: 'INFLUENCER', value: 'INFLUENCER', icon: 'star-outline' },
                                { label: 'BUSINESS', value: 'BUSINESS', icon: 'briefcase-outline' }
                            ].map((role) => (
                                <TouchableOpacity
                                    key={role.value}
                                    style={[
                                        styles.roleButton,
                                        accountType === role.value && styles.selectedRoleButton
                                    ]}
                                    onPress={() => setAccountType(role.value)}
                                >
                                    <Ionicons 
                                        name={role.icon as any} 
                                        size={18} 
                                        color={accountType === role.value ? COLORS.white : COLORS.lightText} 
                                    />
                                    <Text style={[
                                        styles.roleButtonText,
                                        accountType === role.value && styles.selectedRoleText
                                    ]}>
                                        {role.label}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        <TouchableOpacity style={styles.checkboxRow} onPress={() => setAgreed(!agreed)}>
                            <Ionicons name={agreed ? 'checkbox' : 'square-outline'} size={22} color={COLORS.white} />
                            <Text style={styles.checkboxText}>
                                I AGREE TO{" "}
                                <Text style={styles.link} onPress={() => setShowTermsModal(true)}>
                                    Terms of Service, Privacy Policy & GDPR
                                </Text>
                            </Text>
                        </TouchableOpacity>

                        {/* BRUTALIST PASSWORD SECTION */}
                        <View style={styles.fieldGroup}>
                            <View style={styles.labelRow}>
                                <Text style={styles.label}>SECURITY KEY</Text>
                                <Text style={[
                                    styles.strengthText,
                                    { color: passwordStrength === 3 ? COLORS.success : passwordStrength === 2 ? COLORS.warning : COLORS.danger }
                                ]}>
                                    {passwordStrength === 0 ? 'STATUS: PENDING' : passwordStrength === 1 ? 'STATUS: WEAK' : passwordStrength === 2 ? 'STATUS: ACCEPTABLE' : 'STATUS: OPTIMAL'}
                                </Text>
                            </View>

                            <View style={styles.passwordContainer}>
                                <TextInput
                                    placeholder="8+ CHARS / UPPERCASE / NUMBER"
                                    placeholderTextColor={COLORS.greyText}
                                    style={styles.passwordInput}
                                    value={password}
                                    onChangeText={setPassword}
                                    secureTextEntry={!showPassword}
                                    autoCapitalize="none"
                                />
                                <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                                    <Ionicons name={showPassword ? 'eye-off' : 'eye'} size={24} color={COLORS.lightText} />
                                </TouchableOpacity>
                            </View>

                            {/* Segmented Strength Blocks */}
                            <View style={styles.strengthBlocksContainer}>
                                <View style={[styles.strengthBlock, passwordStrength >= 1 && { backgroundColor: COLORS.danger, borderColor: COLORS.danger }]} />
                                <View style={[styles.strengthBlock, passwordStrength >= 2 && { backgroundColor: COLORS.warning, borderColor: COLORS.warning }]} />
                                <View style={[styles.strengthBlock, passwordStrength >= 3 && { backgroundColor: COLORS.success, borderColor: COLORS.success }]} />
                            </View>
                        </View>
                    </View>

                    {/* HEAVY CTA BUTTON */}
                    <TouchableOpacity
                        style={[styles.button, !isFormValid && styles.buttonDisabled]}
                        disabled={!isFormValid || isLoading}
                        onPress={handleSignUp}
                    >
                        {isLoading ? (
                            <ActivityIndicator color={COLORS.background} size="small" />
                        ) : (
                            <Text style={styles.buttonText}>CREATE ACCOUNT</Text>
                        )}
                    </TouchableOpacity>

                    {/* LOGIN LINK */}
                    <View style={styles.loginLinkSection}>
                        <Text style={styles.loginLinkText}>ALREADY PART OF BUBBLE </Text>
                        <TouchableOpacity onPress={() => router.push('/login')}>
                            <Text style={styles.loginLink}>LOGIN</Text>
                        </TouchableOpacity>
                    </View>

                    <Modal visible={showTermsModal} animationType="slide" transparent>
                        <View style={styles.modalOverlay}>
                            <View style={styles.modalContent}>
                                <Text style={styles.modalTitle}>Terms of Service, Privacy Policy & GDPR</Text>

                                <ScrollView style={{ marginBottom: 20 }}>
                                    <Text style={styles.modalText}>
                                    <Text style={styles.highlight}>Terms of Service</Text>
                                    {"\n"}{"\n"}1. Acceptance of Terms
                                    {"\n"}By creating an account or using this application (“the App”), you agree to be bound by these Terms of Service. If you do not agree, you must not use the App.
                                    {"\n"}{"\n"}2. User Responsibilities
                                    {"\n"} - You must be 18+ and provide accurate information.
                                    {"\n"} - You are responsible for your account and activity.
                                    {"\n"} - You keep ownership of your content, but allow us to display it within the app.
                                    {"\n"} - Do not post illegal, harmful, or abusive content.
                                    {"\n"} - The app facilitates social interactions and events, but we are not responsible for user behavior or real-world outcomes.
                                    {"\n"} - We may suspend or terminate accounts that violate these rules.
                                    {"\n"} - The service is provided “as is” without guarantees.

                                    {"\n\n"}<Text style={styles.highlight}>Privacy Policy</Text>
                                    {"\n"}{"\n"}1. Information We Collect
                                    {"\n"} - Personal info (name, email) when you sign up.
                                    {"\n"} - Profile content you create.
                                    {"\n"} - Usage data (interactions, device info).
                                    {"\n"} - Location data if enabled.
                                    {"\n"}{"\n"}2. How We Use Your Data
                                    {"\n"} - Run and improve the app
                                    {"\n"} - Personalize your feed and newsletter
                                    {"\n"} - Enable event discovery
                                    {"\n"} - Messages are protected with end-to-end encryption. 
                                    {"\n"} - We only use limited metadata (e.g. timestamps, interactions).
                                    {"\n"} - We do not sell your personal data.
                                    {"\n"} - Data is stored only as long as needed (e.g. posts 24h, chats up to 30 days).
                                    {"\n"} - You can request access, correction, or deletion of your data.

                                    {"\n\n"}<Text style={styles.highlight}>GDPR Compliance</Text>

                                    {"\n"}{"\n"}Under the General Data Protection Regulation, you have the right to:
                                    {"\n"} - Access your data
                                    {"\n"} - Correct or delete your data
                                    {"\n"} - Restrict or object to processing
                                    {"\n"} - Request a copy of your data
                                    {"\n"}{"\n"}We process data based on:
                                    {"\n"} - Your consent
                                    {"\n"} - Providing the service
                                    {"\n"} - Legitimate app functionality
                                    {"\n"}{"\n"}We apply:
                                    {"\n"} - Data minimization
                                    {"\n"} - Encryption (including messages)
                                    {"\n"} - Secure systems
                                    </Text>
                                </ScrollView>

                                <TouchableOpacity onPress={() => setShowTermsModal(false)} style={styles.closeButton}>
                                    <Text style={styles.closeButtonText}>CLOSE</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </Modal>

                </ScrollView>
            </KeyboardAvoidingView>
        </View>
    );
}

// ==========================================
// BOLD & ROUNDED STYLES
// ==========================================
const styles = StyleSheet.create({

    sectionLabel: {
        color: COLORS.lightText,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 2,
        marginBottom: 10,
        marginTop: 10,
        paddingLeft: 4,
    },
    roleContainer: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 25,
    },
    roleButton: {
        flex: 1,
        backgroundColor: COLORS.cardDark,
        borderRadius: 12,
        paddingVertical: 12,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        gap: 4,
    },
    selectedRoleButton: {
        borderColor: COLORS.purple,
        backgroundColor: 'rgba(139, 44, 255, 0.1)',
    },
    roleButtonText: {
        color: COLORS.lightText,
        fontSize: 9,
        fontWeight: '900',
        letterSpacing: 0.5,
    },
    selectedRoleText: {
        color: COLORS.white,
    },

    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    content: {
        paddingHorizontal: 20,
        paddingTop: Platform.OS === 'ios' ? 60 : 40,
        paddingBottom: 50,
    },
    backButton: {
        marginBottom: 30,
        alignSelf: 'flex-start'
    },

    // LOUD TITLE
    titleSection: {
        marginBottom: 5,
    },
    title: {
        fontSize: 52,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -2,
    },
    titleHighlight: {
        fontSize: 52,
        fontWeight: '900',
        color: COLORS.purple,
        letterSpacing: -2,
        marginTop: -10
    },
    subtitle: {
        fontSize: 13,
        color: COLORS.lightText,
        fontWeight: '900',
        marginBottom: 30,
        letterSpacing: 2,
    },

    // Brutalist Error Box
    errorBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(229, 57, 53, 0.1)',
        borderWidth: 2,
        borderColor: COLORS.danger,
        paddingVertical: 14,
        paddingHorizontal: 16,
        borderRadius: 16,
        marginBottom: 25,
        gap: 12,
    },
    errorText: {
        color: COLORS.danger,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1,
        flex: 1,
        textTransform: 'uppercase'
    },

    formSection: {
        marginBottom: 30,
    },
    fieldGroup: {
        marginBottom: 20,
    },
    twoColumnRow: {
        flexDirection: 'row',
    },
    label: {
        fontSize: 12,
        fontWeight: '900',
        color: COLORS.white,
        marginBottom: 10,
        letterSpacing: 1.5,
    },
    
    // Squircle Inputs
    input: {
        backgroundColor: COLORS.cardDark,
        borderRadius: 20,
        paddingVertical: 18,
        paddingHorizontal: 20,
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '900',
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },

    // Password Specific
    labelRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 10,
    },
    strengthText: {
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 1,
    },
    passwordContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: COLORS.cardDark,
        borderRadius: 20,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        paddingRight: 10,
        marginBottom: 12,
    },
    passwordInput: {
        flex: 1,
        paddingVertical: 18,
        paddingHorizontal: 20,
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '900',
    },
    eyeIcon: {
        padding: 10,
    },

    // Segmented Password Blocks
    strengthBlocksContainer: {
        flexDirection: 'row',
        gap: 8,
    },
    strengthBlock: {
        flex: 1,
        height: 12,
        borderRadius: 6,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.background,
    },

    // Huge Pill Button
    button: {
        backgroundColor: COLORS.purple,
        borderRadius: 30,
        paddingVertical: 20,
        alignItems: 'center',
        marginBottom: 25,
    },
    buttonDisabled: {
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
    },
    buttonText: {
        color: COLORS.background, // Black text on purple button
        fontSize: 15,
        fontWeight: '900',
        letterSpacing: 2,
    },

    // OR divider
    orContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 25
    },
    orLine: {
        flex: 1,
        height: 2,
        backgroundColor: COLORS.borderColor
    },
    orText: {
        color: COLORS.lightText,
        marginHorizontal: 15,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 2
    },

    // Google Sign-In button
    googleButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: COLORS.cardDark,
        paddingVertical: 18,
        borderRadius: 30,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        marginBottom: 30,
        minHeight: 44,
    },
    googleIcon: { 
        marginRight: 10 
    },
    googleButtonText: {
        color: COLORS.white,
        fontSize: 15,
        fontWeight: '900',
        letterSpacing: 2
    },

    // Login Link
    loginLinkSection: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        flexWrap: 'wrap'
    },
    loginLinkText: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1,
    },
    loginLink: {
        color: COLORS.purple,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1,
        textDecorationLine: 'underline'
    },

    imagePicker: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 20,
    },
    imageText: {
        color: COLORS.white,
        fontSize: 12,
        fontWeight: '900',
    },

    sectionTitle: {
        color: COLORS.white,
        fontWeight: '900',
        marginBottom: 10,
    },

    visibilityContainer: {
        flexDirection: 'row',
        gap: 10,
        marginBottom: 20,
    },

    visibilityOption: {
        flex: 1,
        padding: 12,
        borderRadius: 12,
        backgroundColor: COLORS.cardDark,
        alignItems: 'center',
        flexDirection: 'row',
        justifyContent: 'center',
        gap: 6,
    },

    selectedOption: {
        backgroundColor: COLORS.purple,
    },

    visibilityText: {
        color: COLORS.white,
        fontSize: 11,
        fontWeight: '900',
    },

    checkboxRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 20,
    },

    checkboxText: {
        color: COLORS.lightText,
        fontSize: 11,
        fontWeight: '900',
        flex: 1,
    },

    link: {
        color: COLORS.purple,
        textDecorationLine: 'underline',
    },

    highlight: {fontWeight: 'bold',color: '#0de9d3', fontSize: 20},

    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.8)',
        justifyContent: 'center',
        padding: 20,
    },

    modalContent: {
        backgroundColor: COLORS.cardDark,
        borderRadius: 20,
        padding: 20,
        maxHeight: '80%',
    },

    modalTitle: {
        color: COLORS.white,
        fontSize: 18,
        fontWeight: '900',
        marginBottom: 10,
    },

    modalText: {
        color: COLORS.lightText,
        fontSize: 13,
        lineHeight: 20,
    },

    closeButton: {
        backgroundColor: COLORS.purple,
        padding: 14,
        borderRadius: 12,
        alignItems: 'center',
        marginTop: 10,
    },

    closeButtonText: {
        color: COLORS.background,
        fontWeight: '900',
    }
});

