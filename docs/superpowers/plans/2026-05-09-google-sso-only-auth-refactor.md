# Google SSO-Only Auth Refactor — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove credential-based signup/login entirely, make Google SSO the sole auth path, move location permission to registration submit time, and establish a clean registration↔subscription payload contract.

**Architecture:** Delete credential screens and their Cognito SDK usage from AuthContext; rewrite welcome.tsx as a single Google SSO CTA; add a hard location-permission gate in complete-profile submit; prune subscription.tsx of its credential auth block; delete two dead backend endpoints. No new abstractions — this is a pure removal plus one behaviour move.

**Tech Stack:** React Native / Expo Router, AuthContext (React Context), FastAPI (user microservice), pytest + moto, Jest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-05-09-google-sso-only-auth-refactor.md`

---

## File Map

| File | Action |
|---|---|
| `microservices/user/main.py` | Remove `POST /register` and `POST /ensure-profile` route handlers |
| `microservices/test/test_user_service.py` | Delete `TestRegister`, `TestRegisterNewFields`, `TestEnsureProfile`; migrate `/register` setup calls to `/profile` PUT in surviving classes |
| `app/signup.tsx` | Deleted |
| `app/login.tsx` | Deleted |
| `app/__tests__/LoginScreen.test.tsx` | Deleted |
| `app/__tests__/LoginScreen.googleSignIn.test.tsx` | Deleted |
| `app/__tests__/LoginScreen.googleSignIn.expoGo.test.tsx` | Deleted |
| `app/__tests__/LoginScreen.googleSignIn.nullOwnership.test.tsx` | Deleted |
| `app/context/AuthContext.tsx` | Remove Cognito SDK, credential functions, location block, platform guards |
| `app/welcome.tsx` | Rewrite: single Google SSO CTA, same brutalist design |
| `app/_layout.tsx` | Remove login/signup segments and routing cases |
| `app/subscription.tsx` | Remove credential auth block |
| `app/profile.tsx` | Remove explicit post-logout navigate |
| `app/complete-profile.tsx` | Add location permission gate; pass real coords; drop `role` param |
| `app/__tests__/CompleteProfile.test.tsx` | Remove Cognito mock boilerplate; add location permission tests |
| `app/__tests__/test-utils.tsx` | Remove credential function mocks from shared context |
| `app/__tests__/NotificationContext.test.tsx` | Remove Cognito SDK stubs and credential function mocks |
| `app/__tests__/Subscription.test.tsx` | Remove credential auth block tests |
| `app/__tests__/AuthContext.signInWithGoogle.expoGo.test.tsx` | Rewrite: no Expo Go guard |
| `app/__tests__/AuthContext.signInWithGoogle.nullOwnership.test.tsx` | Rewrite: unified SSO path |
| `package.json` | Remove `@aws-sdk/client-cognito-identity-provider` |
| `scripts/sync-frontend-env.sh` | Remove three dead Cognito frontend env var writes |
| `README.md` | Update auth flow section |

---

## Task 1: Delete dead backend endpoints and migrate test setup

**Files:**
- Modify: `microservices/user/main.py`
- Modify: `microservices/test/test_user_service.py`

- [ ] **Step 1: Delete `TestRegister`, `TestRegisterNewFields`, `TestEnsureProfile` from the test file**

Open `microservices/test/test_user_service.py`. Delete the following class blocks entirely (use line numbers as guides — verify before deleting):
- `class TestRegister` (starts ~line 38) through the end of that class
- `class TestRegisterNewFields` (starts ~line 293) through the end of that class
- `class TestEnsureProfile` (starts ~line 499) through the end of that class

Also delete the `_register_payload` helper **only if** no surviving class still calls it. It IS still used by `TestProfile`, `TestSearch`, `TestUpdateProfile` as a data builder — **keep it**.

- [ ] **Step 2: Migrate `/user/register` setup calls in surviving test classes**

Search for `user_client.post("/user/register"` in the file. Every remaining occurrence is a test setup call (not a test of the endpoint itself) in a surviving class. Replace each with `user_client.put("/user/profile"`. The `_register_payload()` dict already includes `user_id`, so the PUT call is valid.

Example — before:
```python
user_client.post("/user/register", json=_register_payload())
```
After:
```python
user_client.put("/user/profile", json=_register_payload())
```

Apply this replacement to every remaining call.

- [ ] **Step 3: Run the test suite to verify all remaining tests pass**

```bash
cd microservices/test
source .venv/bin/activate   # or .venv312 if that's what exists
pytest test_user_service.py -v
```

Expected: all surviving tests pass. If any fail with `404 Not Found` on a `/user/register` path that you missed, apply the Step 2 migration to that call.

- [ ] **Step 4: Delete the two route handlers from `main.py`**

Open `microservices/user/main.py`. Delete the two decorated functions:

```python
@router.post("/register")
def register(req: RegisterRequest):
    ...  # delete this entire function
```

```python
@router.post("/ensure-profile")
def ensure_profile(user_id: str, email: str = "", first_name: str = "", last_name: str = ""):
    ...  # delete this entire function
```

Do **not** delete `RegisterRequest` — it is still used by `PUT /profile` and `POST /complete-registration`.

- [ ] **Step 5: Re-run tests to confirm nothing broke**

```bash
pytest test_user_service.py -v
```

Expected: same pass count as Step 3.

- [ ] **Step 6: Commit**

```bash
cd microservices
git add user/main.py test/test_user_service.py
git commit -m "feat(user): remove POST /register and POST /ensure-profile — credential auth path eliminated"
```

---

## Task 2: Delete credential screens and their test files

**Files:**
- Delete: `app/signup.tsx`
- Delete: `app/login.tsx`
- Delete: `app/__tests__/LoginScreen.test.tsx`
- Delete: `app/__tests__/LoginScreen.googleSignIn.test.tsx`
- Delete: `app/__tests__/LoginScreen.googleSignIn.expoGo.test.tsx`
- Delete: `app/__tests__/LoginScreen.googleSignIn.nullOwnership.test.tsx`

- [ ] **Step 1: Delete the six files**

```bash
rm app/signup.tsx app/login.tsx
rm app/__tests__/LoginScreen.test.tsx
rm app/__tests__/LoginScreen.googleSignIn.test.tsx
rm app/__tests__/LoginScreen.googleSignIn.expoGo.test.tsx
rm app/__tests__/LoginScreen.googleSignIn.nullOwnership.test.tsx
```

- [ ] **Step 2: Run the Jest suite to confirm the deletions cause no cascade failures**

```bash
npm test -- --passWithNoTests 2>&1 | tail -20
```

Expected: the four deleted test files are gone from the output; no other test failures introduced. If TypeScript errors appear referencing `login` or `signup` imports, those are in files addressed in later tasks.

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(auth): delete credential signup and login screens and their tests"
```

---

## Task 3: Prune AuthContext

**Files:**
- Modify: `app/context/AuthContext.tsx`

- [ ] **Step 1: Replace `AuthContext.tsx` with the pruned version**

Write the following as the complete new content of `app/context/AuthContext.tsx`:

```tsx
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
            await GoogleSignin.hasPlayServices();
            const signInResult = await GoogleSignin.signIn();
            const idToken = signInResult.data?.idToken;

            if (!idToken) {
                throw new Error('No ID token received from Google');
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
```

- [ ] **Step 2: Run lint**

```bash
npm run lint
```

Expected: no errors. If `expo-constants` or `expo-location` are flagged as unused elsewhere due to this change, they are addressed in later tasks.

- [ ] **Step 3: Commit**

```bash
git add app/context/AuthContext.tsx
git commit -m "feat(auth): remove credential auth functions and Cognito SDK from AuthContext"
```

---

## Task 4: Rewrite `welcome.tsx`

**Files:**
- Modify: `app/welcome.tsx`

- [ ] **Step 1: Replace `welcome.tsx` with the single-CTA version**

Write the following as the complete new content of `app/welcome.tsx`:

```tsx
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, SafeAreaView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/app/context/AuthContext';

const COLORS = {
    background: '#000000',
    cardDark: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    lightText: '#A0A0A0',
    borderColor: '#333333',
};

export default function WelcomeScreen() {
    const { signInWithGoogle, isLoading } = useAuth();

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.content}>

                <View style={styles.hero}>
                    <View style={styles.iconBox}>
                        <Ionicons name="planet" size={42} color={COLORS.purple} />
                    </View>
                    <Text style={styles.title}>YOUR /</Text>
                    <Text style={styles.titleHighlight}>BUBBLE</Text>
                    <View style={styles.subtitleContainer}>
                        <Text style={styles.subtitle}>1. REAL FRIENDS ONLY.</Text>
                        <Text style={styles.subtitle}>2. ONE UPDATE A DAY.</Text>
                        <Text style={styles.subtitle}>3. NO INFINITE SCROLLING.</Text>
                    </View>
                </View>

                <View style={styles.buttonGroup}>
                    <TouchableOpacity
                        style={styles.googleButton}
                        onPress={signInWithGoogle}
                        disabled={isLoading}
                    >
                        {isLoading ? (
                            <ActivityIndicator color={COLORS.white} />
                        ) : (
                            <>
                                <Ionicons name="logo-google" size={20} color={COLORS.white} style={{ marginRight: 10 }} />
                                <Text style={styles.googleButtonText}>CONTINUE WITH GOOGLE</Text>
                            </>
                        )}
                    </TouchableOpacity>
                </View>

            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    content: {
        flex: 1,
        justifyContent: 'space-between',
        paddingHorizontal: 24,
        paddingTop: 60,
        paddingBottom: 40,
    },
    hero: {
        alignItems: 'flex-start',
        marginTop: 40,
    },
    iconBox: {
        width: 80,
        height: 80,
        borderRadius: 24,
        backgroundColor: COLORS.cardDark,
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 40,
    },
    title: {
        fontSize: 64,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: -2.5,
        lineHeight: 64,
    },
    titleHighlight: {
        fontSize: 64,
        fontWeight: '900',
        color: COLORS.purple,
        letterSpacing: -2.5,
        lineHeight: 64,
        marginBottom: 24,
    },
    subtitleContainer: {
        borderLeftWidth: 2,
        borderLeftColor: COLORS.purple,
        paddingLeft: 12,
        marginTop: 10,
        gap: 6,
    },
    subtitle: {
        fontSize: 13,
        color: COLORS.lightText,
        fontWeight: '900',
        letterSpacing: 1.5,
        lineHeight: 22,
    },
    buttonGroup: {
        gap: 16,
    },
    googleButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: COLORS.purple,
        borderRadius: 30,
        paddingVertical: 20,
        paddingHorizontal: 32,
        borderWidth: 2,
        borderColor: COLORS.purple,
        minHeight: 60,
    },
    googleButtonText: {
        fontSize: 14,
        fontWeight: '900',
        color: COLORS.white,
        letterSpacing: 1.5,
    },
});
```

- [ ] **Step 2: Run lint**

```bash
npm run lint
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add app/welcome.tsx
git commit -m "feat(welcome): replace credential CTAs with single Google SSO button"
```

---

## Task 5: Prune `_layout.tsx`

**Files:**
- Modify: `app/_layout.tsx`

- [ ] **Step 1: Remove login/signup segment variables**

In `RootLayoutNav`, delete these two lines:
```js
const inLogin = segments[0] === 'login';
const inSignup = segments[0] === 'signup';
```

- [ ] **Step 2: Update `inAuthGroup`**

Change:
```js
const inAuthGroup = inWelcome || inLogin || inSignup || inSubscription;
```
To:
```js
const inAuthGroup = inWelcome || inSubscription;
```

- [ ] **Step 3: Remove Case 2 routing guard block**

Delete the entire block:
```js
// ========================================
// CASE 2: Authenticated user on LOGIN or SIGNUP screen
// TRAP PREVENTION: Never allow authenticated users to stay on login/signup
// ========================================
if (user && (inLogin || inSignup)) {
    console.warn('[FRONTEND] Routing: ⚠️ TRAP PREVENTION - Authenticated user on auth screen, redirecting');
    if (user.is_new_user) {
        console.log('[FRONTEND] Routing: User is new, going to complete-profile');
        router.replace('/complete-profile');
    } else {
        console.log('[FRONTEND] Routing: User is returning, going to feed');
        router.replace('/(tabs)');
    }
    return;
}
```

- [ ] **Step 4: Remove Stack.Screen entries for login and signup**

Delete:
```jsx
<Stack.Screen name="login" />
<Stack.Screen name="signup" />
```

- [ ] **Step 5: Run lint**

```bash
npm run lint
```

Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add app/_layout.tsx
git commit -m "feat(layout): remove login/signup from routing guard and stack"
```

---

## Task 6: Prune `subscription.tsx`

**Files:**
- Modify: `app/subscription.tsx`

- [ ] **Step 1: Remove `signIn` from the `useAuth` destructure**

Change:
```tsx
const { user, updateUser, signIn } = useAuth();
```
To:
```tsx
const { user, updateUser } = useAuth();
```

- [ ] **Step 2: Remove `email` and `password` param reads**

Find these two lines and delete them:
```tsx
const email = params.email as string;
const password = params.password as string;
```

- [ ] **Step 3: Remove `authError` state and `authenticateUser` function**

Delete:
```tsx
const [authError, setAuthError] = useState('');
```

Delete the entire `authenticateUser` function:
```tsx
const authenticateUser = async () => {
    setIsProcessing(true);
    setAuthError('');
    try {
        const result = await signIn(email, password);
        if (!result?.success) {
            setAuthError('AUTHENTICATION FAILED. PLEASE TRY AGAIN.');
        }
    } catch (error: any) {
        setAuthError(error.message || 'AUTHENTICATION FAILED.');
    } finally {
        setIsProcessing(false);
    }
};
```

- [ ] **Step 4: Remove the `useEffect` that auto-calls `authenticateUser`**

Delete:
```tsx
// Auto-authenticate on mount when arriving from signup flow.
useEffect(() => {
    if (!user?.user_id && email && password) {
        authenticateUser();
    }
}, [email, password, user?.user_id]);
```

- [ ] **Step 5: Remove the `VERIFY IDENTITY` render gate**

Delete the entire early-return block:
```tsx
if (!user?.user_id) {
    return (
        <SafeAreaView style={styles.container}>
            ...  {/* entire VERIFY IDENTITY JSX */}
        </SafeAreaView>
    );
}
```

This is the block that checks `!user?.user_id` and renders the "VERIFY / IDENTITY" screen with `authenticateUser`. Delete everything from `if (!user?.user_id) {` to its closing `}`.

- [ ] **Step 6: Run lint**

```bash
npm run lint
```

Expected: no errors. `useState` import may now have an unused import if `authError` was the only extra state — lint will catch this.

- [ ] **Step 7: Commit**

```bash
git add app/subscription.tsx
git commit -m "feat(subscription): remove credential auth block — user always arrives authenticated"
```

---

## Task 7: Prune `profile.tsx`

**Files:**
- Modify: `app/profile.tsx`

- [ ] **Step 1: Remove explicit post-logout navigation**

In `handleLogout`, find and delete the `router.replace('/login')` line:

```tsx
const handleLogout = async () => {
    try {
        await signOut();
        router.replace('/login');   // ← delete this line
    } catch (err) {
        console.error('Error signing out:', err);
    }
};
```

After the edit:
```tsx
const handleLogout = async () => {
    try {
        await signOut();
    } catch (err) {
        console.error('Error signing out:', err);
    }
};
```

The `_layout.tsx` routing guard (Case 1: `!user && !inAuthGroup`) fires automatically when `user` becomes `null` and redirects to `/welcome`.

- [ ] **Step 2: Check if `useRouter` is now unused in profile.tsx**

If `router` is only used in `handleLogout` and nowhere else in the file, remove the `useRouter` import and the `const router = useRouter()` line. If it's used elsewhere (e.g., navigation to other profiles, edit screen), leave it.

- [ ] **Step 3: Run lint**

```bash
npm run lint
```

Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add app/profile.tsx
git commit -m "feat(profile): remove explicit post-logout navigation — routing guard handles redirect"
```

---

## Task 8: Write failing location permission tests for `complete-profile` (RED)

**Files:**
- Modify: `app/__tests__/CompleteProfile.test.tsx`

- [ ] **Step 1: Remove dead Cognito SDK mock boilerplate from `CompleteProfile.test.tsx`**

Open `app/__tests__/CompleteProfile.test.tsx`. Remove these mock blocks — they were needed only because AuthContext imported the Cognito SDK, which it no longer does:

```tsx
jest.mock('react-native-get-random-values', () => {});
jest.mock('@aws-sdk/client-cognito-identity-provider', () => ({
    CognitoIdentityProviderClient: jest.fn().mockImplementation(() => ({ send: jest.fn() })),
    InitiateAuthCommand: jest.fn(),
    SignUpCommand: jest.fn(),
    AdminConfirmSignUpCommand: jest.fn(),
}));
```

- [ ] **Step 2: Add `expo-location` mock and location permission tests**

At the top of the file (after existing imports and mocks), add the `expo-location` mock:

```tsx
const mockRequestForegroundPermissionsAsync = jest.fn();
const mockGetCurrentPositionAsync = jest.fn();

jest.mock('expo-location', () => ({
    requestForegroundPermissionsAsync: () => mockRequestForegroundPermissionsAsync(),
    getCurrentPositionAsync: () => mockGetCurrentPositionAsync(),
    Accuracy: { Balanced: 3 },
}));
```

Then add a new describe block for location permission behaviour. Place it at the end of the existing test suite, before the closing of the outermost describe:

```tsx
describe('location permission', () => {
    beforeEach(() => {
        mockRequestForegroundPermissionsAsync.mockReset();
        mockGetCurrentPositionAsync.mockReset();
    });

    it('shows alert and navigates to /welcome when location permission is denied', async () => {
        mockRequestForegroundPermissionsAsync.mockResolvedValue({ status: 'denied' });

        // Render with a valid, available username already set so validation passes
        // (adjust the existing render helper or inline a render — match whatever
        //  pattern the file already uses for rendering CompleteProfileScreen)
        const { getByText } = render(<CompleteProfileScreen />, { wrapper: AuthWrapper });

        // Fill a valid username if the screen requires it before submit
        // (reuse the existing pattern in the file for setting username)

        fireEvent.press(getByText('Continue to Bubble'));

        await waitFor(() => {
            expect(Alert.alert).toHaveBeenCalledWith(
                'Location Required',
                'Location permission is required to join Bubble.',
                expect.any(Array)
            );
        });

        // Trigger the OK callback from the alert
        const alertCalls = (Alert.alert as jest.Mock).mock.calls;
        const lastCall = alertCalls[alertCalls.length - 1];
        const okButton = lastCall[2][0];
        okButton.onPress();

        expect(mockRouterReplace).toHaveBeenCalledWith('/welcome');
    });

    it('passes device coordinates to complete-registration when permission is granted', async () => {
        mockRequestForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' });
        mockGetCurrentPositionAsync.mockResolvedValue({
            coords: { latitude: 51.5074, longitude: -0.1278 },
        });
        mockAuthenticatedFetch.mockResolvedValue({ status: 'ENABLED' });

        const { getByText } = render(<CompleteProfileScreen />, { wrapper: AuthWrapper });

        fireEvent.press(getByText('Continue to Bubble'));

        await waitFor(() => {
            expect(mockAuthenticatedFetch).toHaveBeenCalledWith(
                '/user/complete-registration',
                expect.any(String),
                expect.objectContaining({
                    body: expect.stringContaining('"location_lat":51.5074'),
                })
            );
        });

        await waitFor(() => {
            expect(mockAuthenticatedFetch).toHaveBeenCalledWith(
                '/user/complete-registration',
                expect.any(String),
                expect.objectContaining({
                    body: expect.stringContaining('"location_lon":-0.1278'),
                })
            );
        });
    });
});
```

Note: `mockRouterReplace`, `mockAuthenticatedFetch`, and `AuthWrapper` must match whatever names the existing test file uses. If the file uses `mockPush` or a different mock name, use that.

- [ ] **Step 3: Run the new tests to confirm they FAIL**

```bash
npm test -- --testPathPattern="CompleteProfile" --no-coverage 2>&1 | tail -30
```

Expected: the two new tests FAIL — `requestForegroundPermissionsAsync` is not yet called in `handleContinue`.

- [ ] **Step 4: Commit the failing tests**

```bash
git add app/__tests__/CompleteProfile.test.tsx
git commit -m "test(complete-profile): add failing tests for location permission gate (RED)"
```

---

## Task 9: Implement location permission in `complete-profile.tsx` (GREEN)

**Files:**
- Modify: `app/complete-profile.tsx`

- [ ] **Step 1: Add `expo-location` import**

At the top of `app/complete-profile.tsx`, add:

```tsx
import * as Location from 'expo-location';
```

- [ ] **Step 2: Add location permission gate in `handleContinue`**

`handleContinue` currently begins with username validation. Add the location permission block immediately after the validation passes and before the `accountType` branch. The full updated `handleContinue`:

```tsx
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

        // Request location — hard gate: denial cancels registration
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
            setIsLoading(false);
            Alert.alert(
                'Location Required',
                'Location permission is required to join Bubble.',
                [{ text: 'OK', onPress: () => router.replace('/welcome') }]
            );
            return;
        }
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        const location_lat = loc.coords.latitude;
        const location_lon = loc.coords.longitude;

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
                    location_lat,
                    location_lon,
                    ...(profilePicturePublicUrl ? { profile_picture_url: profilePicturePublicUrl } : {}),
                },
            });
            return;
        }

        // NORMAL users: create profile immediately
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
```

- [ ] **Step 3: Run the location permission tests — they must now pass**

```bash
npm test -- --testPathPattern="CompleteProfile" --no-coverage 2>&1 | tail -30
```

Expected: both location permission tests PASS. The entire `CompleteProfile` suite must pass.

- [ ] **Step 4: Run lint**

```bash
npm run lint
```

Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add app/complete-profile.tsx
git commit -m "feat(complete-profile): add location permission gate at submit time with hard cancel on denial"
```

---

## Task 10: Repair shared test infrastructure and rewrite displaced AuthContext tests

**Files:**
- Modify: `app/__tests__/test-utils.tsx`
- Modify: `app/__tests__/NotificationContext.test.tsx`
- Modify: `app/__tests__/Subscription.test.tsx`
- Modify: `app/__tests__/AuthContext.signInWithGoogle.expoGo.test.tsx`
- Modify: `app/__tests__/AuthContext.signInWithGoogle.nullOwnership.test.tsx`

- [ ] **Step 1: Prune `test-utils.tsx`**

Open `app/__tests__/test-utils.tsx`. Remove `signIn`, `signUp`, and `verifyAndSignIn` from the mock `AuthContext` value. Before:

```tsx
signIn: mockSignIn,
signUp: mockSignUp,
verifyAndSignIn: mockVerifyAndSignIn,
```

Delete those three lines and their corresponding `jest.fn()` declarations at the top of the file (e.g., `const mockSignIn = jest.fn()` etc.).

- [ ] **Step 2: Prune `NotificationContext.test.tsx`**

Open `app/__tests__/NotificationContext.test.tsx`. Remove:
- The Cognito SDK mock block (`jest.mock('@aws-sdk/...', ...)` and `jest.mock('react-native-get-random-values', ...)`)
- `signIn: jest.fn()`, `signUp: jest.fn()`, `verifyAndSignIn: jest.fn()` from the auth context mock object in the file

- [ ] **Step 3: Prune `Subscription.test.tsx`**

Open `app/__tests__/Subscription.test.tsx`. Remove:
- The Cognito SDK mock block
- Any test that exercises `authenticateUser`, the `VERIFY IDENTITY` render gate, or the `email`/`password` params auto-auth flow

Keep all tests that cover the payment step, the card form, and the mock-pay API call.

- [ ] **Step 4: Rewrite `AuthContext.signInWithGoogle.expoGo.test.tsx`**

This file previously tested that Expo Go blocks Google SSO. The guard is removed. Rewrite it to verify that `signInWithGoogle` attempts the Google flow regardless of `appOwnership === 'expo'`:

```tsx
import React from 'react';
import { render, act } from '@testing-library/react-native';
import { AuthProvider, useAuth } from '@/app/context/AuthContext';
import { Alert } from 'react-native';

jest.mock('expo-constants', () => ({
    default: { appOwnership: 'expo' },
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
    GoogleSignin: {
        configure: jest.fn(),
        hasPlayServices: jest.fn().mockResolvedValue(true),
        signIn: jest.fn().mockResolvedValue({ data: { idToken: 'mock-token' } }),
    },
}));

global.fetch = jest.fn().mockResolvedValue({
    text: async () => JSON.stringify({
        user_id: 'u1', email: 'a@b.com', first_name: 'A', last_name: 'B',
        profile_picture_url: '', IdToken: 'id', AccessToken: 'acc',
        RefreshToken: 'ref', is_new_user: false,
    }),
    ok: true,
});

const TestHarness = ({ onMount }: { onMount: (ctx: any) => void }) => {
    const ctx = useAuth();
    React.useEffect(() => { onMount(ctx); }, []);
    return null;
};

describe('signInWithGoogle — Expo Go environment', () => {
    it('calls GoogleSignin.signIn() even when appOwnership is expo', async () => {
        const { GoogleSignin } = require('@react-native-google-signin/google-signin');
        let capturedCtx: any;

        render(
            <AuthProvider>
                <TestHarness onMount={(ctx) => { capturedCtx = ctx; }} />
            </AuthProvider>
        );

        await act(async () => { await capturedCtx.signInWithGoogle(); });

        expect(GoogleSignin.signIn).toHaveBeenCalled();
    });

    it('returns success when backend responds with valid tokens', async () => {
        let capturedCtx: any;

        render(
            <AuthProvider>
                <TestHarness onMount={(ctx) => { capturedCtx = ctx; }} />
            </AuthProvider>
        );

        let result: any;
        await act(async () => { result = await capturedCtx.signInWithGoogle(); });

        expect(result.success).toBe(true);
        expect(result.is_new_user).toBe(false);
    });
});
```

- [ ] **Step 5: Rewrite `AuthContext.signInWithGoogle.nullOwnership.test.tsx`**

This file previously tested native build behaviour (`appOwnership: null`). Rewrite it to verify error handling in the unified path:

```tsx
import React from 'react';
import { render, act } from '@testing-library/react-native';
import { AuthProvider, useAuth } from '@/app/context/AuthContext';
import { Alert } from 'react-native';

jest.spyOn(Alert, 'alert');

jest.mock('expo-constants', () => ({
    default: { appOwnership: null },
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
    GoogleSignin: {
        configure: jest.fn(),
        hasPlayServices: jest.fn().mockResolvedValue(true),
        signIn: jest.fn(),
    },
}));

const TestHarness = ({ onMount }: { onMount: (ctx: any) => void }) => {
    const ctx = useAuth();
    React.useEffect(() => { onMount(ctx); }, []);
    return null;
};

describe('signInWithGoogle — native build (appOwnership null)', () => {
    it('shows error alert when GoogleSignin.signIn throws a non-cancel error', async () => {
        const { GoogleSignin } = require('@react-native-google-signin/google-signin');
        GoogleSignin.signIn.mockRejectedValueOnce(new Error('Network error'));

        let capturedCtx: any;
        render(
            <AuthProvider>
                <TestHarness onMount={(ctx) => { capturedCtx = ctx; }} />
            </AuthProvider>
        );

        let result: any;
        await act(async () => { result = await capturedCtx.signInWithGoogle(); });

        expect(result.success).toBe(false);
        expect(Alert.alert).toHaveBeenCalledWith('Google Sign-In Failed', 'Network error');
    });

    it('returns failure silently when user cancels (SIGN_IN_CANCELLED)', async () => {
        const { GoogleSignin } = require('@react-native-google-signin/google-signin');
        const cancelError: any = new Error('Cancelled');
        cancelError.code = 'SIGN_IN_CANCELLED';
        GoogleSignin.signIn.mockRejectedValueOnce(cancelError);

        let capturedCtx: any;
        render(
            <AuthProvider>
                <TestHarness onMount={(ctx) => { capturedCtx = ctx; }} />
            </AuthProvider>
        );

        let result: any;
        await act(async () => { result = await capturedCtx.signInWithGoogle(); });

        expect(result.success).toBe(false);
        expect(Alert.alert).not.toHaveBeenCalled();
    });
});
```

- [ ] **Step 6: Run the full Jest suite**

```bash
npm test -- --no-coverage 2>&1 | tail -30
```

Expected: all tests pass. No remaining references to deleted mocks, deleted screens, or deleted auth functions.

- [ ] **Step 7: Commit**

```bash
git add app/__tests__/test-utils.tsx \
        app/__tests__/NotificationContext.test.tsx \
        app/__tests__/Subscription.test.tsx \
        app/__tests__/AuthContext.signInWithGoogle.expoGo.test.tsx \
        app/__tests__/AuthContext.signInWithGoogle.nullOwnership.test.tsx
git commit -m "test(auth): repair shared test infrastructure, rewrite displaced SSO tests"
```

---

## Task 11: Package cleanup, env var removal, README update

**Files:**
- Modify: `package.json`
- Modify: `scripts/sync-frontend-env.sh`
- Modify: `README.md`

- [ ] **Step 1: Remove `@aws-sdk/client-cognito-identity-provider` from `package.json`**

```bash
npm uninstall @aws-sdk/client-cognito-identity-provider
```

Verify it is gone from `package.json` dependencies. If `react-native-get-random-values` has no other callers (run `grep -r "react-native-get-random-values" app --include="*.ts" --include="*.tsx"` to confirm), uninstall it too:

```bash
npm uninstall react-native-get-random-values
```

- [ ] **Step 2: Run the full test suite to confirm no import errors from the removed package**

```bash
npm test -- --no-coverage 2>&1 | tail -20
```

Expected: all tests pass.

- [ ] **Step 3: Remove dead Cognito frontend env vars from `sync-frontend-env.sh`**

Open `scripts/sync-frontend-env.sh`. In the `cat > "${OUT_FILE}" <<EOF` heredoc block, delete these three lines:

```bash
EXPO_PUBLIC_COGNITO_CLIENT_ID=${COGNITO_CLIENT_ID}
EXPO_PUBLIC_COGNITO_USER_POOL_ID=${COGNITO_USER_POOL_ID}
EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT=${LOCALSTACK_ENDPOINT}
```

Also remove the two `get_value` calls that resolve those values (search for `COGNITO_CLIENT_ID=` and `COGNITO_USER_POOL_ID=` at the top of the resolution block — keep them only if they are used by any other remaining env var in the script). Checking the script: `COGNITO_DOMAIN_PREFIX` and `COGNITO_ISSUER` still use `COGNITO_USER_POOL_ID`, so keep the `get_value` resolution for `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` if `COGNITO_DOMAIN` still uses them. Remove only the three `.env.local` write lines listed above.

- [ ] **Step 4: Update `README.md` auth flow section**

In `README.md`, find the `## Auth flow` section. Replace the existing content with:

```markdown
## Auth flow

The app supports one sign-in method: **Google Sign-In**.

### Google Sign-In

Tapping "Continue with Google" calls `GoogleSignin.signIn()` (via `@react-native-google-signin/google-signin`) and POSTs the returned `idToken` to `POST /auth/google` on the API Gateway. The Lambda exchanges the Google token for Cognito tokens and returns Cognito tokens plus profile fields (`user_id`, `email`, `first_name`, `last_name`, `profile_picture_url`, `is_new_user`).

Google Sign-In requires a development build (`npm run ios` / `npm run android`). It does not work in Expo Go — the app officially requires a native build.

**Two-phase registration for new Google users (`is_new_user: true`):**

When the Lambda returns `is_new_user: true`, the app routes to `app/complete-profile.tsx` before entering the main tabs. This screen collects:

1. **Username** — 3–30 characters, `[a-zA-Z0-9_-]+`
2. **Account type** — `NORMAL` / `INFLUENCER` / `BUSINESS` (default: `NORMAL`)
3. **Profile visibility** — `PUBLIC` / `PRIVATE` (default: `PUBLIC`)
4. **Profile picture** — optional; uploaded via presigned S3 URL (`POST /user/media/profile-upload-url`)

On submit, the screen requests foreground location permission via `expo-location`. If denied, registration is cancelled and the user is returned to `/welcome` (the DISABLED stub is cleaned by DynamoDB TTL). If granted:
- `NORMAL` accounts: calls `POST /user/complete-registration` directly, then navigates to `/(tabs)`.
- `INFLUENCER` / `BUSINESS` accounts: navigates to `app/subscription.tsx` with all registration params; that screen handles simulated payment then navigates to `/(tabs)`.

Both paths set `updateUser({ is_new_user: false })` in auth state upon success.

**Env vars used:**
- `EXPO_PUBLIC_API_BASE_URL` — base URL for the `/auth/google` Lambda endpoint (auto-populated by `terraform apply`)
```

- [ ] **Step 5: Run lint one final time**

```bash
npm run lint
```

Expected: no errors.

- [ ] **Step 6: Final commit**

```bash
git add package.json package-lock.json scripts/sync-frontend-env.sh README.md
git commit -m "chore: remove Cognito SDK package, dead env vars, update README auth section"
```

---

## Self-review against spec

**Spec coverage check:**

| Spec requirement | Task |
|---|---|
| Delete `signup.tsx`, `login.tsx` | Task 2 |
| Prune `AuthContext` — remove Cognito SDK, credential functions, location block, platform guards | Task 3 |
| Rewrite `welcome.tsx` — single Google SSO CTA, brutalist design | Task 4 |
| Prune `_layout.tsx` — remove login/signup segments | Task 5 |
| Prune `subscription.tsx` — remove credential auth block | Task 6 |
| Prune `profile.tsx` — remove explicit post-logout navigate | Task 7 |
| `complete-profile.tsx` — location permission gate at submit, hard cancel on denial | Tasks 8–9 |
| `complete-profile.tsx` — real coords in both NORMAL and INFLUENCER/BUSINESS paths | Task 9 |
| `complete-profile.tsx` — drop `role` param in subscription push | Task 9 |
| Delete 4 `LoginScreen` test files | Task 2 |
| Prune `test-utils.tsx`, `NotificationContext.test.tsx`, `Subscription.test.tsx` | Task 10 |
| Rewrite `AuthContext.signInWithGoogle.expoGo/nullOwnership` tests | Task 10 |
| Add location permission tests to `CompleteProfile.test.tsx` | Tasks 8–9 |
| Delete `POST /user/register` and `POST /ensure-profile` + their tests | Task 1 |
| Migrate `/register` setup calls in surviving test classes to `PUT /profile` | Task 1 |
| Remove `@aws-sdk/client-cognito-identity-provider` from `package.json` | Task 11 |
| Remove dead Cognito env vars from `sync-frontend-env.sh` | Task 11 |
| Update `README.md` | Task 11 |
