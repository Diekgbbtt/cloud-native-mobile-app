# Bubble — Full Codebase Walkthrough

*2026-03-21T19:45:58Z by Showboat 0.6.1*
<!-- showboat-id: 5ffa8674-b572-4283-ba40-d82a88cad5a4 -->

## 1. Project Overview

**Bubble** is a social media mobile application built with React Native (Expo) on the frontend and a microservices architecture on the backend. The app revolves around a close-friends-first social concept — 'your inner circle, unfiltered.' Users can view a personalised daily newsletter, browse a photo/post feed, discover nearby events, and chat in group threads.

### Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React Native via Expo SDK 54, TypeScript, expo-router (file-based routing) |
| Auth | AWS Cognito (User Pools) — emulated locally via LocalStack |
| Backend | 5 Python FastAPI microservices, each in its own Docker container |
| Database | Amazon DynamoDB (single-table design with PK/SK patterns) |
| Media Storage | Amazon S3 (two buckets: user-media and event-media) |
| API Gateway | AWS API Gateway REST v1 with Cognito authorizer |
| Container Orchestration | AWS ECS Fargate (tasks deployed per service) |
| Infrastructure as Code | Terraform with modular structure |
| Local Cloud Emulation | LocalStack (all AWS services run on localhost:4566) |

```bash
find /Users/diekgbbtt/ase_social_media -type f -not -path '*/.git/*' -not -path '*/node_modules/*' -not -path '*/.terraform/*' -not -path '*/localstack-data/*' -not -path '*/.claude/*' -not -path '*/.DS_Store' -not -path '*/.venv/*' -not -path '*/.idea/*' -not -path '*/terraform.tfstate*' -not -path '*/.gitattributes' -not -path '*/.gitignore' -not -path '*/expo-env.d.ts' -not -path '*/.terraform.lock.hcl' | sed 's|/Users/diekgbbtt/ase_social_media/||' | sort
```

```output
.env.local
.github/instructions/COPILOT.md
app.json
app/_layout.tsx
app/(tabs)/_layout.tsx
app/(tabs)/Chats.tsx
app/(tabs)/Create.tsx
app/(tabs)/Discover.tsx
app/(tabs)/Feed.tsx
app/(tabs)/index.tsx
app/context/AuthContext.tsx
app/login.tsx
app/modal.tsx
app/profile.tsx
app/signup.tsx
app/welcome.tsx
assets/images/android-icon-background.png
assets/images/android-icon-foreground.png
assets/images/android-icon-monochrome.png
assets/images/favicon.png
assets/images/icon.png
assets/images/partial-react-logo.png
assets/images/react-logo.png
assets/images/react-logo@2x.png
assets/images/react-logo@3x.png
assets/images/splash-icon.png
components/external-link.tsx
components/haptic-tab.tsx
components/hello-wave.tsx
components/parallax-scroll-view.tsx
components/themed-text.tsx
components/themed-view.tsx
components/ui/collapsible.tsx
components/ui/icon-symbol.ios.tsx
components/ui/icon-symbol.tsx
constants/theme.ts
data/chats.json
data/discover.json
data/feed.json
data/posts.json
data/profile.json
eslint.config.js
hooks/use-color-scheme.ts
hooks/use-color-scheme.web.ts
hooks/use-theme-color.ts
microservices/chat/Dockerfile
microservices/chat/dynamo.py
microservices/chat/main.py
microservices/chat/requirements.txt
microservices/event/Dockerfile
microservices/event/dynamo.py
microservices/event/main.py
microservices/event/requirements.txt
microservices/feed/Dockerfile
microservices/feed/dynamo.py
microservices/feed/main.py
microservices/feed/requirements.txt
microservices/newsletter/Dockerfile
microservices/newsletter/dynamo.py
microservices/newsletter/main.py
microservices/newsletter/requirements.txt
microservices/README.md
microservices/user/Dockerfile
microservices/user/dynamo.py
microservices/user/main.py
microservices/user/requirements.txt
package-lock.json
package.json
README.md
scripts/sync-frontend-env.sh
src/components/Button.js
src/components/PostCard.js
src/context/AuthContext.js
src/navigation/AppNavigator.js
src/screens/CreatePostScreen.js
src/screens/HomsScreen.js
src/screens/LoginScreen.js
src/screens/ProfileScreen.js
src/screens/SignupScreen.js
src/services/api.js
terraform/environments/dev/frontend_env_sync.tf
terraform/environments/dev/main.tf
terraform/environments/dev/seed.tf
terraform/environments/dev/seed/data/chats.json
terraform/environments/dev/seed/data/dailyplans.json
terraform/environments/dev/seed/data/events.json
terraform/environments/dev/seed/data/friendships.json
terraform/environments/dev/seed/data/users.json
terraform/environments/dev/seed/seed.sh
terraform/environments/prod/main.tf
terraform/modules/apigateway/apigateway.tf
terraform/modules/apigateway/main.tf
terraform/modules/apigateway/outputs.tf
terraform/modules/apigateway/README.md
terraform/modules/cognito/cognito.tf
terraform/modules/cognito/main.tf
terraform/modules/cognito/outputs.tf
terraform/modules/cognito/README.md
terraform/modules/cognito/variables.tf
terraform/modules/dynamodb/db_schema.mermaid
terraform/modules/dynamodb/dynamodb.tf
terraform/modules/dynamodb/main.tf
terraform/modules/dynamodb/README.md
terraform/modules/media_storage/main.tf
terraform/modules/media_storage/outputs.tf
terraform/modules/media_storage/README.md
terraform/modules/media_storage/variables.tf
terraform/modules/microservices/chat/main.tf
terraform/modules/microservices/chat/outputs.tf
terraform/modules/microservices/chat/variables.tf
terraform/modules/microservices/event/main.tf
terraform/modules/microservices/event/outputs.tf
terraform/modules/microservices/event/variables.tf
terraform/modules/microservices/feed/main.tf
terraform/modules/microservices/feed/outputs.tf
terraform/modules/microservices/feed/variables.tf
terraform/modules/microservices/newsletter/main.tf
terraform/modules/microservices/newsletter/outputs.tf
terraform/modules/microservices/newsletter/variables.tf
terraform/modules/microservices/user/main.tf
terraform/modules/microservices/user/outputs.tf
terraform/modules/microservices/user/variables.tf
terraform/README.md
tsconfig.json
walkthrough.md
```

The repository is organised into four main areas:

- **app/** — The Expo Router frontend (TypeScript/React Native). File-based routing: each file in `app/` becomes a route.
- **microservices/** — Five Python FastAPI backend services (user, feed, newsletter, event, chat), each with its own Dockerfile, `main.py`, and `dynamo.py`.
- **terraform/** — Infrastructure as Code. Modules for DynamoDB, Cognito, API Gateway, S3 media storage, and per-service ECS task definitions. The `environments/dev/` directory ties everything together for local development against LocalStack.
- **data/** — Static JSON payloads that drive the frontend UI during development (feed cards, posts, chat threads, event listings).

---

## 2. Frontend — Expo Router & React Native

### 2.1 App Entry Point: `app/_layout.tsx`

This is the root of the entire application. It sets up the authentication provider and the navigation guard.

```bash
cat -n /Users/diekgbbtt/ase_social_media/app/_layout.tsx
```

```output
     1	import { useEffect, useRef } from 'react';
     2	import { View, StyleSheet, Text, Animated } from 'react-native';
     3	// 1. IMPORT useRootNavigationState
     4	import { Stack, useRouter, useSegments, useRootNavigationState } from 'expo-router';
     5	import { LinearGradient } from 'expo-linear-gradient';
     6	
     7	import { AuthProvider, useAuth } from '@/app/context/AuthContext';
     8	
     9	// ==========================================
    10	// 1. THE BOUNCER (Handles Navigation & Loading)
    11	// ==========================================
    12	function RootLayoutNav() {
    13	    const { user, isLoading } = useAuth();
    14	    const segments = useSegments();
    15	    const router = useRouter();
    16	
    17	    // 2. INITIALIZE THE NAVIGATION STATE HOOK
    18	    const navigationState = useRootNavigationState();
    19	
    20	    const pulseAnim = useRef(new Animated.Value(1)).current;
    21	
    22	    useEffect(() => {
    23	        if (isLoading) {
    24	            Animated.loop(
    25	                Animated.sequence([
    26	                    Animated.timing(pulseAnim, {
    27	                        toValue: 0.4,
    28	                        duration: 800,
    29	                        useNativeDriver: true,
    30	                    }),
    31	                    Animated.timing(pulseAnim, {
    32	                        toValue: 1,
    33	                        duration: 800,
    34	                        useNativeDriver: true,
    35	                    })
    36	                ])
    37	            ).start();
    38	            return;
    39	        }
    40	
    41	        // 3. Stop right here if Expo Router isn't ready yet!
    42	        if (!navigationState?.key) return;
    43	
    44	        const inAuthGroup = segments[0] === 'login' || segments[0] === 'signup';
    45	
    46	        // 4. THE FIX: Wrap the routing in a setTimeout.
    47	        // This defers the navigation to the very next tick, guaranteeing
    48	        // that the Stack has physically mounted on the screen before moving.
    49	        setTimeout(() => {
    50	            if (!user && !inAuthGroup) {
    51	                router.replace('/login');
    52	            } else if (user && inAuthGroup) {
    53	                router.replace('/(tabs)');
    54	            }
    55	        }, 0); // 0 milliseconds = next available tick
    56	
    57	    }, [user, isLoading, segments, navigationState?.key]);
    58	
    59	    // ==========================================
    60	    // RENDER: Stack + Conditional Loading Overlay
    61	    // ==========================================
    62	    return (
    63	        <View style={{ flex: 1 }}>
    64	            {/* ALWAYS render the Stack so Expo Router mounts it instantly! */}
    65	            <Stack screenOptions={{ headerShown: false }}>
    66	                <Stack.Screen name="(tabs)" />
    67	                <Stack.Screen name="login" options={{ presentation: 'fullScreenModal' }} />
    68	                <Stack.Screen name="signup" options={{ presentation: 'fullScreenModal' }} />
    69	                <Stack.Screen name="create" options={{ presentation: 'modal' }} />
    70	                <Stack.Screen name="profile" options={{ presentation: 'modal' }} />
    71	            </Stack>
    72	
    73	            {/* Overlay the branded loading screen ON TOP of the Stack */}
    74	            {isLoading && (
    75	                <View style={[styles.loadingContainer, StyleSheet.absoluteFillObject]}>
    76	                    <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />
    77	
    78	                    <Animated.View style={{ opacity: pulseAnim, alignItems: 'center' }}>
    79	                        <Text style={styles.logoText}>Bubble</Text>
    80	                        <Text style={styles.logoSubtext}>YOUR INNER CIRCLE</Text>
    81	                    </Animated.View>
    82	                </View>
    83	            )}
    84	        </View>
    85	    );
    86	}
    87	
    88	// ==========================================
    89	// 2. THE ROOT PROVIDER
    90	// ==========================================
    91	export default function RootLayout() {
    92	    return (
    93	        <AuthProvider>
    94	            <RootLayoutNav />
    95	        </AuthProvider>
    96	    );
    97	}
    98	
    99	const styles = StyleSheet.create({
   100	    loadingContainer: {
   101	        flex: 1,
   102	        justifyContent: 'center',
   103	        alignItems: 'center',
   104	        backgroundColor: '#000',
   105	        zIndex: 999,
   106	    },
   107	    logoText: {
   108	        fontFamily: 'serif',
   109	        fontSize: 48,
   110	        fontWeight: 'bold',
   111	        color: '#FFFFFF',
   112	        letterSpacing: 2,
   113	    },
   114	    logoSubtext: {
   115	        color: 'rgba(255,255,255,0.5)',
   116	        fontSize: 12,
   117	        letterSpacing: 4,
   118	        marginTop: 8,
   119	        textTransform: 'uppercase',
   120	    }
   121	});```
```

**How it works:**

1. `RootLayout` (line 91) wraps the entire app in `<AuthProvider>`, making authentication state available everywhere via React Context.
2. `RootLayoutNav` (line 12) is the navigation guard — the 'bouncer.' It reads `user` and `isLoading` from the auth context.
3. **Loading state** (lines 22-38): While `isLoading` is true, a pulsing 'Bubble / YOUR INNER CIRCLE' branded splash screen is rendered as an absolute overlay (`zIndex: 999`) on top of the Stack navigator. The pulse is a looping `Animated.timing` that fades opacity between 1.0 and 0.4.
4. **Navigation guard** (lines 41-55): Once loading completes and the navigation state is ready (`navigationState?.key`), it checks:
   - If there is no `user` and we are NOT on login/signup → redirect to `/login`
   - If there IS a `user` and we ARE on login/signup → redirect to `/(tabs)` (the main app)
   - The `setTimeout(..., 0)` defers navigation to the next tick, preventing a race condition where the Stack hasn't physically mounted yet.
5. **Stack definition** (lines 65-71): Declares all top-level routes — the tab group, login, signup, create, and profile. Login and signup use `fullScreenModal` presentation; create and profile use standard `modal`.

---

### 2.2 Authentication Context: `app/context/AuthContext.tsx`

This is the single source of truth for all authentication logic. It talks directly to AWS Cognito (via LocalStack in dev).

```bash
cat -n /Users/diekgbbtt/ase_social_media/app/context/AuthContext.tsx
```

```output
     1	import 'react-native-get-random-values';
     2	import React, { createContext, useContext, useState, useEffect } from 'react';
     3	import { Alert } from 'react-native';
     4	import {
     5	    CognitoIdentityProviderClient,
     6	    InitiateAuthCommand,
     7	    SignUpCommand,
     8	    AdminConfirmSignUpCommand
     9	} from "@aws-sdk/client-cognito-identity-provider";
    10	
    11	const LOCAL_IP = "localhost";
    12	const CLIENT_ID = process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID;
    13	const USER_POOL_ID = process.env.EXPO_PUBLIC_COGNITO_USER_POOL_ID;
    14	
    15	const cognitoClient = new CognitoIdentityProviderClient({
    16	    region: "eu-west-3",
    17	    endpoint: `http://${LOCAL_IP}:4566`,
    18	    credentials: { accessKeyId: "test", secretAccessKey: "test" }
    19	});
    20	
    21	const AuthContext = createContext<any>(null);
    22	
    23	export function useAuth() { return useContext(AuthContext); }
    24	
    25	export function AuthProvider({ children }: { children: React.ReactNode }) {
    26	    const [user, setUser] = useState<any>(null);
    27	    const [isLoading, setIsLoading] = useState(false);
    28	
    29	    useEffect(() => { setIsLoading(false); }, []);
    30	
    31	    const signIn = async (usernameOrEmail: string, password: string) => {
    32	        setIsLoading(true);
    33	        try {
    34	            const command = new InitiateAuthCommand({
    35	                AuthFlow: "USER_PASSWORD_AUTH",
    36	                ClientId: CLIENT_ID,
    37	                AuthParameters: { USERNAME: usernameOrEmail, PASSWORD: password },
    38	            });
    39	            const response = await cognitoClient.send(command);
    40	            const token = response.AuthenticationResult?.IdToken;
    41	            setUser({ username: usernameOrEmail, token });
    42	            return { success: true };
    43	
    44	        } catch (error: any) {
    45	            console.error("Login failed:", error);
    46	
    47	            // THE FIX: Catch BOTH standard Cognito errors AND LocalStack's specific text
    48	            if (
    49	                error.name === "UserNotConfirmedException" ||
    50	                (error.name === "NotAuthorizedException" && error.message?.includes("UNCONFIRMED"))
    51	            ) {
    52	                return { success: false, needsVerification: true };
    53	            }
    54	
    55	            Alert.alert("Login Failed", error.message);
    56	            return { success: false };
    57	        } finally {
    58	            setIsLoading(false);
    59	        }
    60	    };
    61	
    62	    const signUp = async (username: string, email: string, password: string) => {
    63	        setIsLoading(true);
    64	        try {
    65	            const command = new SignUpCommand({
    66	                ClientId: CLIENT_ID,
    67	                Username: username,
    68	                Password: password,
    69	                UserAttributes: [{ Name: "email", Value: email }]
    70	            });
    71	            await cognitoClient.send(command);
    72	            Alert.alert("Success!", "Account created. Please log in to verify.");
    73	            return true;
    74	        } catch (error: any) {
    75	            console.error("Signup failed:", error);
    76	            Alert.alert("Signup Failed", error.message);
    77	            return false;
    78	        } finally {
    79	            setIsLoading(false);
    80	        }
    81	    };
    82	
    83	    const verifyAndSignIn = async (usernameOrEmail: string, password: string) => {
    84	        setIsLoading(true);
    85	        try {
    86	            const confirmCmd = new AdminConfirmSignUpCommand({
    87	                UserPoolId: USER_POOL_ID,
    88	                Username: usernameOrEmail,
    89	            });
    90	            await cognitoClient.send(confirmCmd);
    91	
    92	            // Re-run the sign in now that they are confirmed!
    93	            await signIn(usernameOrEmail, password);
    94	            return true;
    95	        } catch (error: any) {
    96	            console.error("Verification failed:", error);
    97	            Alert.alert("Verification Failed", error.message);
    98	            return false;
    99	        } finally {
   100	            setIsLoading(false);
   101	        }
   102	    };
   103	
   104	    const signOut = () => { setUser(null); };
   105	
   106	    return (
   107	        <AuthContext.Provider value={{ user, isLoading, signIn, signUp, verifyAndSignIn, signOut }}>
   108	            {children}
   109	        </AuthContext.Provider>
   110	    );
   111	}```
```

**Key details:**

- **Line 1**: `react-native-get-random-values` is imported first — this polyfills `crypto.getRandomValues()` which the AWS SDK needs to generate request signatures on React Native.
- **Lines 11-18**: The Cognito client is configured to talk to LocalStack at `localhost:4566` with dummy credentials. The `CLIENT_ID` and `USER_POOL_ID` are read from environment variables prefixed with `EXPO_PUBLIC_` (set by Terraform's env sync script).
- **`signIn` (line 31)**: Uses Cognito's `USER_PASSWORD_AUTH` flow via `InitiateAuthCommand`. On success, it stores the username and IdToken in state. If the user is unconfirmed, it returns `needsVerification: true` so the login screen can show a verification UI. Note the dual error check on line 48-50: it catches both the standard Cognito `UserNotConfirmedException` AND LocalStack's variant where it comes as `NotAuthorizedException` with 'UNCONFIRMED' in the message body.
- **`signUp` (line 62)**: Creates a new user via `SignUpCommand` with username, password, and email attribute. On success, shows an alert prompting the user to log in.
- **`verifyAndSignIn` (line 83)**: A two-step flow — first confirms the user via `AdminConfirmSignUpCommand` (bypassing email verification for dev), then immediately calls `signIn` to log them in.
- **`signOut` (line 104)**: Simply clears the user state to `null`, which triggers the navigation guard in `_layout.tsx` to redirect to `/login`.
- **Provider** (line 106-110): Exposes `user`, `isLoading`, `signIn`, `signUp`, `verifyAndSignIn`, and `signOut` to the entire component tree.

---

### 2.3 Login Screen: `app/login.tsx`

```bash
sed -n '9,74p' /Users/diekgbbtt/ase_social_media/app/login.tsx | cat -n
```

```output
     1	export default function LoginScreen() {
     2	    const { signIn, verifyAndSignIn, isLoading } = useAuth();
     3	    const router = useRouter();
     4	
     5	    const [username, setUsername] = useState('');
     6	    const [password, setPassword] = useState('');
     7	
     8	    // UI State
     9	    const [showPassword, setShowPassword] = useState(false);
    10	    const [errorMessage, setErrorMessage] = useState('');
    11	    const [needsVerification, setNeedsVerification] = useState(false);
    12	
    13	    const handleSignIn = async () => {
    14	        // 1. Local Validation: Don't bother AWS if fields are empty
    15	        if (!username.trim() || !password.trim()) {
    16	            setErrorMessage("Please enter both your username and password.");
    17	            return;
    18	        }
    19	
    20	        // 2. Clear previous errors and attempt login
    21	        setErrorMessage('');
    22	        const result = await signIn(username, password);
    23	
    24	        // 3. Handle the response
    25	        if (result?.needsVerification) {
    26	            setNeedsVerification(true);
    27	        } else if (result?.success === false) {
    28	            setErrorMessage("Incorrect username or password. Please try again.");
    29	        }
    30	    };
    31	
    32	    const handleVerify = async () => {
    33	        setErrorMessage('');
    34	        const success = await verifyAndSignIn(username, password);
    35	        if (!success) {
    36	            setErrorMessage("Verification failed. Please check your connection.");
    37	        }
    38	    };
    39	
    40	    // ==========================================
    41	    // VERIFICATION UI
    42	    // ==========================================
    43	    if (needsVerification) {
    44	        return (
    45	            <View style={styles.container}>
    46	                <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />
    47	                <View style={styles.verifyContainer}>
    48	                    <Ionicons name="mail-unread-outline" size={80} color="#FFF" style={{ marginBottom: 20 }} />
    49	                    <Text style={styles.title}>Verify Account</Text>
    50	                    <Text style={styles.subtitle}>
    51	                        Your account is currently unconfirmed. Click below to verify {username} and enter Bubble.
    52	                    </Text>
    53	
    54	                    {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
    55	
    56	                    <TouchableOpacity
    57	                        style={[styles.button, { marginTop: 40, width: '100%' }]}
    58	                        onPress={handleVerify}
    59	                        disabled={isLoading}
    60	                    >
    61	                        {isLoading ? <ActivityIndicator color="#000" /> : <Text style={styles.buttonText}>Verify & Enter</Text>}
    62	                    </TouchableOpacity>
    63	                </View>
    64	            </View>
    65	        );
    66	    }
```

The login screen has **two render paths**:

1. **Normal login** (default): A glassmorphic card (`BlurView`) containing username and password fields with a toggle-visibility eye icon. Errors display inline in red. A 'Sign Up' link at the bottom navigates to `/signup`.
2. **Verification UI** (when `needsVerification` is true): Shown when Cognito reports the user is unconfirmed. Displays a mail icon and a single 'Verify & Enter' button that calls `verifyAndSignIn` — which confirms the user server-side and then immediately logs them in.

The flow: user types credentials → `handleSignIn` validates locally → calls `signIn` from AuthContext → Cognito returns either success (sets user, guard redirects to tabs), unconfirmed (shows verification UI), or failure (shows error).

---

### 2.4 Signup Screen: `app/signup.tsx`

```bash
sed -n '27,59p' /Users/diekgbbtt/ase_social_media/app/signup.tsx | cat -n
```

```output
     1	    const hasLength = password.length >= 8;
     2	    const hasUpper = /[A-Z]/.test(password);
     3	    const hasLower = /[a-z]/.test(password);
     4	    const hasNumber = /[0-9]/.test(password);
     5	    const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(password);
     6	
     7	    const isPasswordValid = hasLength && hasUpper && hasLower && hasNumber && hasSpecial;
     8	    const passwordsMatch = password !== '' && password === confirmPassword;
     9	
    10	    const handleSignUp = async () => {
    11	        // Prevent submission if passwords fail criteria
    12	        if (!isPasswordValid) {
    13	            Alert.alert("Invalid Password", "Please ensure your password meets all requirements.");
    14	            return;
    15	        }
    16	        if (!passwordsMatch) {
    17	            Alert.alert("Passwords Don't Match", "Please ensure both passwords are exactly the same.");
    18	            return;
    19	        }
    20	
    21	        const success = await signUp(username, email, password);
    22	        if (success) {
    23	            router.back();
    24	        }
    25	    };
    26	
    27	    // Helper component for rendering requirement checklist
    28	    const Requirement = ({ label, isValid }: { label: string, isValid: boolean }) => (
    29	        <View style={styles.requirementRow}>
    30	            <Ionicons name={isValid ? "checkmark-circle" : "ellipse-outline"} size={16} color={isValid ? "#4ade80" : "#777"} />
    31	            <Text style={[styles.requirementText, isValid && { color: '#4ade80' }]}>{label}</Text>
    32	        </View>
    33	    );
```

The signup screen collects username, first name, surname, email, date of birth, password (with confirmation), profile picture upload (placeholder), and a GDPR/Terms agreement checkbox. 

**Real-time password validation** is the highlight: five regex checks run on every keystroke (8+ chars, uppercase, lowercase, number, special char) and render as a green-checkmark checklist. The confirm-password field shows a live match/mismatch indicator. The submit button is disabled until all checks pass AND terms are agreed.

On success, `signUp` from AuthContext creates the Cognito user, shows an alert, and `router.back()` returns to the login screen.

---

### 2.5 Tab Navigator: `app/(tabs)/_layout.tsx`

```bash
cat -n /Users/diekgbbtt/ase_social_media/app/'(tabs)'/_layout.tsx
```

```output
     1	import {Tabs, useRouter} from "expo-router";
     2	import {Ionicons} from "@expo/vector-icons";
     3	
     4	export default function TabLayout() {
     5	    const router = useRouter();
     6	    return (
     7	        <Tabs
     8	            screenOptions={{
     9	                tabBarActiveTintColor: "#FFFFFF",
    10	                tabBarStyle: {
    11	                    backgroundColor: "#000000",
    12	                    borderTopWidth: 0,
    13	                    elevation: 0,
    14	                    shadowOpacity: 0,
    15	
    16	                },
    17	                headerShown: false,
    18	                headerShadowVisible: false,
    19	                headerTintColor: "#FFFFFF",
    20	                headerStyle: {
    21	                    backgroundColor: "#000000"
    22	                },
    23	            }}>
    24	            <Tabs.Screen name="index" options={{title: "Bubble", tabBarIcon: ({ color, focused }) => (
    25	                    <Ionicons name={focused ? 'home-sharp' : 'home-outline'} color={color} size={24} />
    26	                ),}} />
    27	            <Tabs.Screen name="Feed" options={{title: "Feed", tabBarIcon: ({ color, focused }) => (
    28	                    <Ionicons name={focused ? 'albums-sharp' : 'albums-outline'} color={color} size={24}/>
    29	                ),}} />
    30	            <Tabs.Screen name="Create" options={{title: "Create", tabBarIcon: ({ color, focused }) => (
    31	                    <Ionicons name={focused ? 'add-circle-sharp' : 'add-circle-outline'} color={color} size={24}/>
    32	                ),}} />
    33	            <Tabs.Screen name="Discover" options={{title: "Discover", tabBarIcon: ({ color, focused }) => (
    34	                    <Ionicons name={focused ? 'map-sharp' : 'map-outline'} color={color} size={24}/>
    35	                ),}} />
    36	            <Tabs.Screen name="Chats" options={{title: "Chats", tabBarIcon: ({ color, focused }) => (
    37	                    <Ionicons name={focused ? 'chatbubbles-sharp' : 'chatbubbles-outline'} color={color} size={24}/>
    38	                ),}} />
    39	
    40	        </Tabs>
    41	    )
    42	}
```

The tab bar has five tabs, all with a fully black background (`#000`) and white active tint, no borders or shadows — a clean, dark-mode-only design. Each tab icon uses Ionicons with a filled/outline variant depending on focus state:

| Tab | File | Icon |
|---|---|---|
| Bubble (Home) | `index.tsx` | home |
| Feed | `Feed.tsx` | albums |
| Create | `Create.tsx` | add-circle |
| Discover | `Discover.tsx` | map |
| Chats | `Chats.tsx` | chatbubbles |

---

### 2.6 Home Screen (Bubble): `app/(tabs)/index.tsx`

This is the 'morning recap' — the app's personalised daily newsletter view.

```bash
sed -n '134,171p' /Users/diekgbbtt/ase_social_media/app/'(tabs)'/index.tsx | cat -n
```

```output
     1	function FeedScreen() {
     2	  const router = useRouter(); // <-- 5. Initialized router here
     3	
     4	  const renderBlock = (block: any, index: any) => {
     5	    switch (block.type) {
     6	      case 'header':
     7	        // 6. Passed the router down to the HeaderTemplate
     8	        return <HeaderTemplate key={index} data={block.data} router={router} />;
     9	      case 'actions':
    10	        return <ActionsTemplate key={index} data={block.data}/>;
    11	      case 'newsletter':
    12	        return <DailyNewsletterTemplate key={index} data={block.data}/>;
    13	      case 'archive':
    14	        return <EventArchiveTemplate key={index} data={block.data}/>;
    15	      case 'footer':
    16	        return <FooterTemplate key={index} data={block.data}/>;
    17	      default:
    18	        return null;
    19	    }
    20	  };
    21	
    22	  return (
    23	      <View style={styles.container}>
    24	        {/* Background Gradient to make the glass look good */}
    25	        <LinearGradient
    26	            colors={['#0f172a', '#000000']}
    27	            style={StyleSheet.absoluteFillObject}
    28	        />
    29	
    30	        <ScrollView
    31	            contentContainerStyle={styles.contentContainer}
    32	            showsVerticalScrollIndicator={false}
    33	        >
    34	          {feedPayload.map((block, index) => renderBlock(block, index))}
    35	        </ScrollView>
    36	      </View>
    37	  );
    38	}
```

The home screen uses a **template-driven rendering pattern**. It imports `data/feed.json` — an array of typed blocks — and maps each to a class component:

- **`header`** → `HeaderTemplate`: Shows the title ('The Morning Recap'), date, subtitle, and a profile icon button that navigates to `/profile`.
- **`actions`** → `ActionsTemplate`: Friend action cards (e.g., 'Going to Bru tonight, wanna join?') with Accept/Decline buttons. Each card uses `BlurView` (expo-blur) for a glassmorphic effect.
- **`newsletter`** → `DailyNewsletterTemplate`: A large card with an image, article title, author avatar, and body text.
- **`archive`** → `EventArchiveTemplate`: Past event card with image, description, and attendees list.
- **`footer`** → `FooterTemplate`: Simple centered text.

All content is rendered inside a `ScrollView` on top of a dark `LinearGradient` background (`#0f172a` → `#000`). The entire UI uses a consistent 'glassmorphic' dark design with rounded corners (24-30px radii), semi-transparent borders, and blur effects.

---

### 2.7 Feed Screen: `app/(tabs)/Feed.tsx`

A social photo feed similar to Instagram.

```bash
sed -n '40,94p' /Users/diekgbbtt/ase_social_media/app/'(tabs)'/Feed.tsx | cat -n
```

```output
     1	const PostTemplate = ({ data }: { data: any }) => {
     2	
     3	    const [liked, setLiked] = useState(false);
     4	
     5	    return (
     6	        <View style={styles.postWrapper}>
     7	            <BlurView intensity={20} tint="dark" style={styles.glassCardLarge}>
     8	
     9	                {/* Header */}
    10	                <View style={styles.postHeader}>
    11	                    <Image source={{ uri: data.avatar }} style={styles.avatar} />
    12	                    <View>
    13	                        <Text style={styles.authorName}>{data.author}</Text>
    14	                        <Text style={styles.postTime}>{data.time}</Text>
    15	                    </View>
    16	                </View>
    17	
    18	                {/* Image */}
    19	                <Image source={{ uri: data.image }} style={styles.postImage} />
    20	
    21	                {/* Actions */}
    22	                <View style={styles.glassContent}>
    23	                    <View style={styles.postActions}>
    24	
    25	                        {/* ❤️ LIKE BUTTON */}
    26	                        <TouchableOpacity
    27	                            style={styles.actionIcon}
    28	                            onPress={() => setLiked(!liked)}
    29	                        >
    30	                            <Ionicons
    31	                                name={liked ? "heart" : "heart-outline"}
    32	                                size={26}
    33	                                color={liked ? "#ef4444" : "#FFF"} // red when liked
    34	                            />
    35	                        </TouchableOpacity>
    36	
    37	                        <TouchableOpacity style={styles.actionIcon}>
    38	                            <Ionicons name="chatbubble-outline" size={24} color="#FFF" />
    39	                        </TouchableOpacity>
    40	
    41	                    </View>
    42	
    43	                    {/* Caption */}
    44	                    <View style={styles.postCaptionContainer}>
    45	                        <Text style={styles.captionText}>
    46	                            <Text style={styles.captionAuthor}>{data.author} </Text>
    47	                            {data.caption}
    48	                        </Text>
    49	                    </View>
    50	
    51	                </View>
    52	            </BlurView>
    53	        </View>
    54	    );
    55	};
```

The Feed screen uses the same template-dispatch pattern, importing `data/posts.json`. Block types:

- **`feedHeader`** → `FeedHeaderTemplate`: Title, subtitle, profile button.
- **`post`** → `PostTemplate`: Each post is a glassmorphic card with author avatar, name, timestamp, a full-width image, like/comment action buttons, and a caption. The **like button** is locally stateful — toggling `liked` flips between a white outline heart and a red filled heart (`#ef4444`).
- **`loadMore`** → `LoadMoreTemplate`: A blurred pill button to load more posts.

The screen also implements **pull-to-refresh** via React Native's `RefreshControl` (lines 149-155 of Feed.tsx), simulating a 1.5-second API reload.

---

### 2.8 Discover Screen: `app/(tabs)/Discover.tsx`

Event discovery with two sub-tabs.

```bash
sed -n '73,138p' /Users/diekgbbtt/ase_social_media/app/'(tabs)'/Discover.tsx | cat -n
```

```output
     1	export default function Discover() {
     2	    const router = useRouter();
     3	    // State to toggle between the two tabs
     4	    const [activeTab, setActiveTab] = useState<'aroundYou' | 'beyondYou'>('aroundYou');
     5	
     6	    // Get the correct array based on the selected tab
     7	    const currentData = discoverPayload[activeTab];
     8	
     9	    const renderBlock = (block: any, index: number) => {
    10	        switch (block.type) {
    11	            case 'mapPlaceholder':
    12	                return <MapPlaceholderTemplate key={index} data={block.data} />;
    13	            case 'event':
    14	                return <EventTemplate key={index} data={block.data} />;
    15	            default:
    16	                return null;
    17	        }
    18	    };
    19	
    20	    return (
    21	        <View style={styles.container}>
    22	            {/* Glossy Background */}
    23	            <LinearGradient
    24	                colors={['#0f172a', '#000000']}
    25	                style={StyleSheet.absoluteFillObject}
    26	            />
    27	
    28	            <View style={styles.header}>
    29	                <View style={styles.titleRow}>
    30	                    <Text style={styles.mainTitle}>{discoverPayload.header.title}</Text>
    31	                    <TouchableOpacity style={styles.profileIcon} onPress={() => router.push('/profile')}>
    32	                        <Ionicons name="person" size={18} color="#FFF" />
    33	                    </TouchableOpacity>
    34	                </View>
    35	
    36	                {/* Custom Tab Bar */}
    37	                <View style={styles.tabContainer}>
    38	                    <TouchableOpacity
    39	                        style={[styles.tabButton, activeTab === 'aroundYou' && styles.activeTabButton]}
    40	                        onPress={() => setActiveTab('aroundYou')}
    41	                    >
    42	                        <Text style={[styles.tabText, activeTab === 'aroundYou' && styles.activeTabText]}>
    43	                            Around You
    44	                        </Text>
    45	                    </TouchableOpacity>
    46	
    47	                    <TouchableOpacity
    48	                        style={[styles.tabButton, activeTab === 'beyondYou' && styles.activeTabButton]}
    49	                        onPress={() => setActiveTab('beyondYou')}
    50	                    >
    51	                        <Text style={[styles.tabText, activeTab === 'beyondYou' && styles.activeTabText]}>
    52	                            Beyond You
    53	                        </Text>
    54	                    </TouchableOpacity>
    55	                </View>
    56	            </View>
    57	
    58	            <ScrollView
    59	                contentContainerStyle={styles.scrollContent}
    60	                showsVerticalScrollIndicator={false}
    61	            >
    62	                {/* Render the blocks for the currently selected tab */}
    63	                {currentData.map((block, index) => renderBlock(block, index))}
    64	            </ScrollView>
    65	        </View>
    66	    );
```

The Discover screen has a **custom sub-tab bar** with two options: 'Around You' and 'Beyond You.' The active tab state switches which array from `data/discover.json` is rendered. The JSON has a top-level `aroundYou` and `beyondYou` array, each containing blocks.

Block types:
- **`mapPlaceholder`** → `MapPlaceholderTemplate`: A dark rectangle simulating a map with dummy circular markers scattered at fixed positions and a pill badge showing '3 events nearby.'
- **`event`** → `EventTemplate`: Glassmorphic card with event image, title, distance badge (with location icon), time, date, and description.

The tab underline indicator is done with a 2px bottom border on the active button (`borderBottomWidth: 2, borderBottomColor: '#FFF'`).

---

### 2.9 Chats Screen: `app/(tabs)/Chats.tsx`

A full chat system with list view and thread detail view in a single component.

```bash
sed -n '10,67p' /Users/diekgbbtt/ase_social_media/app/'(tabs)'/Chats.tsx | cat -n
```

```output
     1	export default function Chats() {
     2	    // State to handle navigation between List and Detail view
     3	    const [activeChatId, setActiveChatId] = useState<string | null>(null);
     4	
     5	    // ==========================================
     6	    // VIEW 1: CHAT LIST
     7	    // ==========================================
     8	    if (!activeChatId) {
     9	        return (
    10	            <View style={styles.container}>
    11	                <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />
    12	
    13	                <ScrollView contentContainerStyle={styles.listScrollContent}>
    14	                    {/* Header */}
    15	                    <View style={styles.header}>
    16	                        <Text style={styles.mainTitle}>{chatsPayload.header.title}</Text>
    17	                        <Text style={styles.subtitleText}>{chatsPayload.header.subtitle}</Text>
    18	                    </View>
    19	
    20	                    {/* Chat Rows */}
    21	                    {chatsPayload.chatList.map((chat) => (
    22	                        <TouchableOpacity
    23	                            key={chat.id}
    24	                            style={styles.chatRow}
    25	                            // Set the active chat to trigger the detail view
    26	                            onPress={() => setActiveChatId(chat.id)}
    27	                        >
    28	                            <View style={styles.chatImageContainer}>
    29	                                <Image source={{ uri: chat.image }} style={styles.chatImage} />
    30	                                {chat.unread > 0 && (
    31	                                    <View style={styles.unreadBadge}>
    32	                                        <Text style={styles.unreadText}>{chat.unread}</Text>
    33	                                    </View>
    34	                                )}
    35	                            </View>
    36	
    37	                            <View style={styles.chatRowContent}>
    38	                                <View style={styles.chatRowHeader}>
    39	                                    <Text style={styles.chatTitle} numberOfLines={1}>{chat.title}</Text>
    40	                                    <Text style={styles.chatTime}>{chat.time}</Text>
    41	                                </View>
    42	
    43	                                <View style={styles.membersRow}>
    44	                                    <Ionicons name="people-outline" size={14} color="#888" />
    45	                                    <Text style={styles.membersText}>{chat.members} people</Text>
    46	                                </View>
    47	
    48	                                <Text style={styles.latestMessage} numberOfLines={1}>
    49	                                    <Text style={{ color: '#FFF', fontWeight: '600' }}>{chat.latestSender}: </Text>
    50	                                    {chat.latestMessage}
    51	                                </Text>
    52	                            </View>
    53	                        </TouchableOpacity>
    54	                    ))}
    55	                </ScrollView>
    56	            </View>
    57	        );
    58	    }
```

```bash
sed -n '96,173p' /Users/diekgbbtt/ase_social_media/app/'(tabs)'/Chats.tsx | cat -n
```

```output
     1	                <View style={styles.encryptionBadge}>
     2	                    <Ionicons name="lock-closed-outline" size={12} color="#888" />
     3	                    <Text style={styles.encryptionText}>End-to-end encrypted</Text>
     4	                </View>
     5	
     6	                <ScrollView contentContainerStyle={styles.threadScrollContent} showsVerticalScrollIndicator={false}>
     7	
     8	                    {/* Event Info Card (Glassmorphic) */}
     9	                    {chatDetails?.eventInfo && (
    10	                        <BlurView intensity={20} tint="dark" style={styles.eventInfoCard}>
    11	                            <View style={styles.eventInfoTop}>
    12	                                <Image source={{ uri: chatDetails.eventInfo.image }} style={styles.eventInfoImage} />
    13	                                <View style={styles.eventInfoDetails}>
    14	                                    <View style={styles.infoRow}>
    15	                                        <Ionicons name="location-outline" size={16} color="#aaa" />
    16	                                        <Text style={styles.infoText}>{chatDetails.eventInfo.location}</Text>
    17	                                    </View>
    18	                                    <View style={styles.infoRow}>
    19	                                        <Ionicons name="time-outline" size={16} color="#aaa" />
    20	                                        <Text style={styles.infoText}>{chatDetails.eventInfo.time}</Text>
    21	                                    </View>
    22	                                    <View style={styles.infoRow}>
    23	                                        <Ionicons name="people-outline" size={16} color="#aaa" />
    24	                                        <Text style={styles.infoText}>{chatDetails.eventInfo.going} going</Text>
    25	                                    </View>
    26	                                </View>
    27	                            </View>
    28	                            <TouchableOpacity style={styles.rsvpButton}>
    29	                                <Ionicons name="checkmark" size={16} color="#FFF" style={{marginRight: 6}} />
    30	                                <Text style={styles.rsvpButtonText}>{chatDetails.eventInfo.rsvpStatus}</Text>
    31	                            </TouchableOpacity>
    32	                        </BlurView>
    33	                    )}
    34	
    35	                    {/* Messages */}
    36	                    {chatDetails?.messages?.map((msg: any) => {
    37	                        if (msg.type === 'system') {
    38	                            return (
    39	                                <View key={msg.id} style={styles.systemMessageContainer}>
    40	                                    <Text style={styles.systemMessageSender}>system <Text style={styles.msgTime}>{msg.time}</Text></Text>
    41	                                    <BlurView intensity={15} tint="dark" style={styles.systemBubble}>
    42	                                        <Text style={styles.systemMessageText}>{msg.text}</Text>
    43	                                    </BlurView>
    44	                                </View>
    45	                            );
    46	                        }
    47	
    48	                        return (
    49	                            <View key={msg.id} style={styles.messageRow}>
    50	                                <Image source={{ uri: msg.avatar }} style={styles.msgAvatar} />
    51	                                <View style={styles.msgContent}>
    52	                                    <View style={styles.msgHeader}>
    53	                                        <Text style={styles.msgSenderName}>{msg.sender}</Text>
    54	                                        <Text style={styles.msgTime}>{msg.time}</Text>
    55	                                    </View>
    56	                                    <BlurView intensity={25} tint="dark" style={styles.userBubble}>
    57	                                        <Text style={styles.msgText}>{msg.text}</Text>
    58	                                    </BlurView>
    59	                                </View>
    60	                            </View>
    61	                        );
    62	                    })}
    63	                </ScrollView>
    64	
    65	                {/* Glassy Input Bar */}
    66	                <BlurView intensity={40} tint="dark" style={styles.inputContainer}>
    67	                    <View style={styles.inputWrapper}>
    68	                        <TextInput
    69	                            style={styles.textInput}
    70	                            placeholder="Type a message..."
    71	                            placeholderTextColor="rgba(255,255,255,0.4)"
    72	                        />
    73	                        <TouchableOpacity style={styles.sendButton}>
    74	                            <Ionicons name="send" size={18} color="#000" style={{marginLeft: 2}} />
    75	                        </TouchableOpacity>
    76	                    </View>
    77	                </BlurView>
    78	            </KeyboardAvoidingView>
```

The Chats screen manages **two views in a single component** using `activeChatId` state:

**View 1 — Chat List** (when `activeChatId` is null):
- Renders each chat from `chatsPayload.chatList` as a row: rounded group image, unread badge (white circle with count, positioned absolute at top-right), chat title, member count with people icon, latest message preview, and timestamp.
- Tapping a row sets `activeChatId`, triggering View 2.

**View 2 — Thread Detail** (when a chat is selected):
- **Back button** at top resets `activeChatId` to null.
- **End-to-end encrypted** badge with lock icon.
- **Event info card** (conditional): If the chat has associated event data, shows a glassmorphic card with event image, location, time, attendance count, and an RSVP button.
- **Messages**: Two types — `system` messages (lighter blur, labeled 'system') and user messages (avatar + name + blurred bubble). Each bubble uses `BlurView` for the glassmorphic effect.
- **Input bar**: A `BlurView` at the bottom with a text input and circular send button. Wrapped in `KeyboardAvoidingView` with platform-specific behavior (`padding` on iOS, `height` on Android).

---

### 2.10 Create Screen: `app/(tabs)/Create.tsx`

The post/event creation form with a toggle between 'Post' and 'Event' modes.

```bash
sed -n '8,121p' /Users/diekgbbtt/ase_social_media/app/'(tabs)'/Create.tsx | cat -n
```

```output
     1	export default function CreateScreen() {
     2	    const router = useRouter();
     3	    const [activeTab, setActiveTab] = useState<'post' | 'event'>('post');
     4	
     5	    return (
     6	        <View style={styles.container}>
     7	            {/* Background Gradient */}
     8	            <LinearGradient
     9	                colors={['#0f172a', '#000000']}
    10	                style={StyleSheet.absoluteFillObject}
    11	            />
    12	
    13	            <KeyboardAvoidingView
    14	                style={{ flex: 1 }}
    15	                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    16	            >
    17	                {/* Header */}
    18	                <View style={styles.header}>
    19	                    <TouchableOpacity onPress={() => router.back()} style={styles.headerButton}>
    20	                        <Text style={styles.cancelText}>Cancel</Text>
    21	                    </TouchableOpacity>
    22	                    <Text style={styles.headerTitle}>New {activeTab === 'post' ? 'Post' : 'Event'}</Text>
    23	                    <TouchableOpacity style={styles.headerButton}>
    24	                        <Text style={styles.shareText}>Share</Text>
    25	                    </TouchableOpacity>
    26	                </View>
    27	
    28	                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
    29	
    30	                    {/* Glassy Toggle Switch */}
    31	                    <BlurView intensity={30} tint="dark" style={styles.toggleContainer}>
    32	                        <TouchableOpacity
    33	                            style={[styles.toggleButton, activeTab === 'post' && styles.activeToggle]}
    34	                            onPress={() => setActiveTab('post')}
    35	                        >
    36	                            <Text style={[styles.toggleText, activeTab === 'post' && styles.activeToggleText]}>Post</Text>
    37	                        </TouchableOpacity>
    38	                        <TouchableOpacity
    39	                            style={[styles.toggleButton, activeTab === 'event' && styles.activeToggle]}
    40	                            onPress={() => setActiveTab('event')}
    41	                        >
    42	                            <Text style={[styles.toggleText, activeTab === 'event' && styles.activeToggleText]}>Event</Text>
    43	                        </TouchableOpacity>
    44	                    </BlurView>
    45	
    46	                    {/* Media Upload Placeholder */}
    47	                    <TouchableOpacity>
    48	                        <BlurView intensity={20} tint="dark" style={styles.mediaPlaceholder}>
    49	                            <Ionicons name="camera-outline" size={40} color="rgba(255,255,255,0.4)" />
    50	                            <Text style={styles.mediaText}>Tap to add photo or video</Text>
    51	                        </BlurView>
    52	                    </TouchableOpacity>
    53	
    54	                    {/* Standard Input: Caption */}
    55	                    <BlurView intensity={20} tint="dark" style={styles.inputCard}>
    56	                        <TextInput
    57	                            style={styles.textArea}
    58	                            placeholder="Write a caption..."
    59	                            placeholderTextColor="rgba(255,255,255,0.4)"
    60	                            multiline
    61	                            maxLength={300}
    62	                        />
    63	                    </BlurView>
    64	
    65	                    {/* Extra Inputs ONLY for Events */}
    66	                    {activeTab === 'event' && (
    67	                        <View style={styles.eventInputsContainer}>
    68	                            <Text style={styles.sectionLabel}>Event Details</Text>
    69	
    70	                            <BlurView intensity={20} tint="dark" style={styles.inputRow}>
    71	                                <Ionicons name="text-outline" size={20} color="rgba(255,255,255,0.5)" style={styles.inputIcon} />
    72	                                <TextInput
    73	                                    style={styles.textInput}
    74	                                    placeholder="Event Title"
    75	                                    placeholderTextColor="rgba(255,255,255,0.4)"
    76	                                />
    77	                            </BlurView>
    78	
    79	                            <BlurView intensity={20} tint="dark" style={styles.inputRow}>
    80	                                <Ionicons name="location-outline" size={20} color="rgba(255,255,255,0.5)" style={styles.inputIcon} />
    81	                                <TextInput
    82	                                    style={styles.textInput}
    83	                                    placeholder="Location (e.g., Blue Bottle Coffee)"
    84	                                    placeholderTextColor="rgba(255,255,255,0.4)"
    85	                                />
    86	                            </BlurView>
    87	
    88	                            <View style={styles.halfRow}>
    89	                                <BlurView intensity={20} tint="dark" style={[styles.inputRow, { flex: 1, marginRight: 10 }]}>
    90	                                    <Ionicons name="calendar-outline" size={20} color="rgba(255,255,255,0.5)" style={styles.inputIcon} />
    91	                                    <TextInput
    92	                                        style={styles.textInput}
    93	                                        placeholder="Today"
    94	                                        placeholderTextColor="rgba(255,255,255,0.4)"
    95	                                    />
    96	                                </BlurView>
    97	
    98	                                <BlurView intensity={20} tint="dark" style={[styles.inputRow, { flex: 1 }]}>
    99	                                    <Ionicons name="time-outline" size={20} color="rgba(255,255,255,0.5)" style={styles.inputIcon} />
   100	                                    <TextInput
   101	                                        style={styles.textInput}
   102	                                        placeholder="8:00 AM"
   103	                                        placeholderTextColor="rgba(255,255,255,0.4)"
   104	                                    />
   105	                                </BlurView>
   106	                            </View>
   107	                        </View>
   108	                    )}
   109	
   110	                </ScrollView>
   111	            </KeyboardAvoidingView>
   112	        </View>
   113	    );
   114	}
```

The Create screen has:

- **Header**: Cancel (goes back) | dynamic title ('New Post' or 'New Event') | Share button (blue, `#4da6ff`).
- **Glassmorphic toggle**: A `BlurView` pill with 'Post' and 'Event' buttons. The active one gets a lighter background (`rgba(255,255,255,0.15)`).
- **Media upload placeholder**: Dashed-border area with camera icon — 280px tall.
- **Caption input**: Multiline `TextInput` inside a `BlurView` card, 300-char max.
- **Event-only fields** (conditionally rendered when `activeTab === 'event'`): Event title, location, and a side-by-side date/time row — each in its own `BlurView` with a leading icon.

All wrapped in `KeyboardAvoidingView` for proper keyboard handling.

---

### 2.11 Profile Screen: `app/profile.tsx`

```bash
cat -n /Users/diekgbbtt/ase_social_media/app/profile.tsx
```

```output
     1	import React from 'react';
     2	import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
     3	import { Ionicons } from '@expo/vector-icons';
     4	import { BlurView } from 'expo-blur';
     5	import { LinearGradient } from 'expo-linear-gradient';
     6	import { useAuth } from '@/app/context/AuthContext'; // Make sure this path is correct!
     7	import { useRouter } from 'expo-router';
     8	
     9	export default function ProfileScreen() {
    10	    const { user, signOut } = useAuth();
    11	    const router = useRouter();
    12	
    13	    // Custom logout handler to clear state AND force the router to move
    14	    const handleLogout = () => {
    15	        signOut();
    16	        router.replace('/login');
    17	    };
    18	
    19	    return (
    20	        <View style={styles.container}>
    21	            <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />
    22	
    23	            <View style={styles.header}>
    24	                <TouchableOpacity onPress={() => router.back()} style={styles.closeBtn}>
    25	                    <Ionicons name="close" size={28} color="#FFF" />
    26	                </TouchableOpacity>
    27	                <Text style={styles.headerTitle}>Profile</Text>
    28	                <View style={{ width: 28 }} />
    29	            </View>
    30	
    31	            <View style={styles.content}>
    32	                <BlurView intensity={20} tint="dark" style={styles.profileCard}>
    33	                    <Image source={{ uri: user?.avatar || 'https://i.pravatar.cc/150' }} style={styles.avatar} />
    34	                    <Text style={styles.name}>{user?.name || 'User'}</Text>
    35	                    {/* Updated to use the actual email from your JSON */}
    36	                    <Text style={styles.email}>{user?.email || 'user@example.com'}</Text>
    37	                </BlurView>
    38	
    39	                {/* Updated to use the handleLogout function */}
    40	                <TouchableOpacity onPress={handleLogout}>
    41	                    <BlurView intensity={30} tint="dark" style={styles.logoutButton}>
    42	                        <Text style={styles.logoutText}>Log Out</Text>
    43	                    </BlurView>
    44	                </TouchableOpacity>
    45	            </View>
    46	        </View>
    47	    );
    48	}
    49	
    50	const styles = StyleSheet.create({
    51	    container: { flex: 1, backgroundColor: '#000' },
    52	    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 60, paddingHorizontal: 20, paddingBottom: 20 },
    53	    closeBtn: { padding: 5 },
    54	    headerTitle: { fontSize: 18, fontWeight: '700', color: '#FFF' },
    55	    content: { flex: 1, paddingHorizontal: 20, paddingTop: 20 },
    56	    profileCard: { borderRadius: 24, padding: 30, alignItems: 'center', marginBottom: 30, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
    57	    avatar: { width: 100, height: 100, borderRadius: 50, marginBottom: 15 },
    58	    name: { fontSize: 24, fontWeight: '700', color: '#FFF', marginBottom: 5 },
    59	    email: { fontSize: 15, color: 'rgba(255,255,255,0.5)' },
    60	    logoutButton: { borderRadius: 20, paddingVertical: 18, alignItems: 'center', borderWidth: 1, borderColor: '#ff4d4d33', backgroundColor: 'rgba(255,77,77,0.1)' },
    61	    logoutText: { color: '#ff4d4d', fontSize: 16, fontWeight: '700' }
    62	});```
```

The profile screen is a modal (presented from the root Stack). It shows:
- Close button (X icon) that calls `router.back()`
- A glassmorphic profile card with avatar (100px circle), name, and email — all pulled from `useAuth()`'s user object, with fallbacks.
- A **red-tinted logout button** (`rgba(255,77,77,0.1)` background, `#ff4d4d` text). `handleLogout` calls `signOut()` (clears user state) then `router.replace('/login')` to force navigation to the login screen.

---

## 3. Data Layer — Static JSON Payloads

During development, the frontend renders from static JSON files in `data/`. This decouples UI development from the backend.

```bash
echo '=== data/feed.json (home screen) ===' && head -5 /Users/diekgbbtt/ase_social_media/data/feed.json && echo '...' && echo '' && echo '=== data/posts.json (feed screen) ===' && head -5 /Users/diekgbbtt/ase_social_media/data/posts.json && echo '...' && echo '' && echo '=== data/discover.json (discover screen) ===' && head -5 /Users/diekgbbtt/ase_social_media/data/discover.json && echo '...' && echo '' && echo '=== data/chats.json (chats screen) ===' && head -5 /Users/diekgbbtt/ase_social_media/data/chats.json && echo '...'
```

```output
=== data/feed.json (home screen) ===
[
  {
    "type": "header",
    "data": {
      "title": "The Morning Recap",
...

=== data/posts.json (feed screen) ===
[
  {
    "type": "feedHeader",
    "data": {
      "title": "Feed",
...

=== data/discover.json (discover screen) ===
{
  "header": {
    "title": "Discover"
  },
  "aroundYou": [
...

=== data/chats.json (chats screen) ===
{
  "header": {
    "title": "Chats",
    "subtitle": "Event conversations"
  },
...
```

Each JSON file follows a **typed-block protocol**. Every block has a `type` string that the screen's `renderBlock` switch statement uses to select the right template component, and a `data` object containing the props for that template.

| File | Screen | Block Types |
|---|---|---|
| `data/feed.json` | Home (index.tsx) | header, actions, newsletter, archive, footer |
| `data/posts.json` | Feed (Feed.tsx) | feedHeader, post, loadMore |
| `data/discover.json` | Discover | mapPlaceholder, event (grouped under aroundYou/beyondYou) |
| `data/chats.json` | Chats | Uses chatList array + chatDetails object (keyed by chat ID) |
| `data/profile.json` | Profile | User profile data |

This pattern means you can reshape the UI entirely by editing JSON — no code changes needed for content.

---

## 4. Backend Microservices

Five Python FastAPI services, each handling a specific domain. Every service follows an identical structure: `main.py` (routes + FastAPI app), `dynamo.py` (DynamoDB/S3 client setup), `Dockerfile`, and `requirements.txt`.

### 4.1 User Service — `microservices/user/`

The most feature-rich service. Handles registration, profile lookup, user search, social graph management, and media upload URLs.

```bash
sed -n '85,155p' /Users/diekgbbtt/ase_social_media/microservices/user/main.py | cat -n
```

```output
     1	@router.post("/register")
     2	def register(req: RegisterRequest):
     3	    """
     4	    Register a user profile.
     5	    PK = USER#<user_id>
     6	    SK = PROFILE
     7	    """
     8	    existing = users_table.get_item(
     9	        Key={"PK": f"USER#{req.user_id}", "SK": "PROFILE"}
    10	    ).get("Item")
    11	    if existing:
    12	        raise HTTPException(status_code=409, detail="User profile already exists")
    13	
    14	    created_at = req.created_at or datetime.now(timezone.utc).isoformat()
    15	
    16	    item = {
    17	        "PK": f"USER#{req.user_id}",
    18	        "SK": "PROFILE",
    19	        "username": req.username,
    20	        "email": req.email,
    21	        "location_lat": Decimal(str(req.location_lat)),
    22	        "location_lon": Decimal(str(req.location_lon)),
    23	        "event_discovery_radius_km": req.event_discovery_radius_km,
    24	        "account_type": req.account_type,
    25	        "profile_picture_url": _normalize_media_url(req.profile_picture_url),
    26	        "phone": req.phone,
    27	        "created_at": created_at,
    28	    }
    29	
    30	    users_table.put_item(Item=item)
    31	    return item
    32	
    33	
    34	@router.get("/profile")
    35	def profile(user_id: str):
    36	    """
    37	    Fetch a user's profile.
    38	    """
    39	    resp = users_table.get_item(
    40	        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
    41	    )
    42	    item = resp.get("Item")
    43	    if not item:
    44	        raise HTTPException(status_code=404, detail="User profile not found")
    45	    if "profile_picture_url" in item:
    46	        item["profile_picture_url"] = _normalize_media_url(item["profile_picture_url"])
    47	    return item
    48	
    49	
    50	@router.post("/media/profile-upload-url")
    51	def profile_upload_url(req: ProfileMediaUploadUrlRequest):
    52	    object_key = f"{req.user_id}/{req.file_name}"
    53	
    54	    upload_url = s3.generate_presigned_url(
    55	        ClientMethod="put_object",
    56	        Params={
    57	            "Bucket": user_media_bucket,
    58	            "Key": object_key,
    59	            "ContentType": req.content_type,
    60	        },
    61	        ExpiresIn=900,
    62	    )
    63	
    64	    return {
    65	        "bucket": user_media_bucket,
    66	        "object_key": object_key,
    67	        "upload_url": upload_url,
    68	        "public_url": _public_media_url(user_media_bucket, object_key),
    69	        "expires_in_seconds": 900,
    70	    }
    71	
```

```bash
sed -n '202,256p' /Users/diekgbbtt/ase_social_media/microservices/user/main.py | cat -n
```

```output
     1	@router.post("/social")
     2	def social(req: SocialRequest):
     3	    """
     4	    Manage friendship relation items in SocialGraph table.
     5	    Supported actions: create, delete, update_close_friend.
     6	    """
     7	    pk = f"USER#{req.user_id}"
     8	    sk = f"FRIEND#{req.friend_id}"
     9	
    10	    if req.action == "create":
    11	        item = {
    12	            "PK": pk,
    13	            "SK": sk,
    14	            "status": req.status,
    15	            "is_close_friend": req.is_close_friend,
    16	            "created_at": datetime.now(timezone.utc).isoformat(),
    17	        }
    18	        try:
    19	            social_graph_table.put_item(
    20	                Item=item,
    21	                ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)",
    22	            )
    23	        except ClientError as err:
    24	            if err.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
    25	                raise HTTPException(status_code=409, detail="Friendship already exists") from err
    26	            raise
    27	        return item
    28	
    29	    if req.action == "delete":
    30	        existing = social_graph_table.get_item(Key={"PK": pk, "SK": sk}).get("Item")
    31	        if not existing:
    32	            raise HTTPException(status_code=404, detail="Friendship not found")
    33	
    34	        social_graph_table.delete_item(Key={"PK": pk, "SK": sk})
    35	        return {"deleted": True, "PK": pk, "SK": sk}
    36	
    37	    if req.action == "update_close_friend":
    38	        existing = social_graph_table.get_item(Key={"PK": pk, "SK": sk}).get("Item")
    39	        if not existing:
    40	            raise HTTPException(status_code=404, detail="Friendship not found")
    41	
    42	        social_graph_table.update_item(
    43	            Key={"PK": pk, "SK": sk},
    44	            UpdateExpression="SET is_close_friend = :close_friend",
    45	            ExpressionAttributeValues={":close_friend": req.is_close_friend},
    46	        )
    47	
    48	        updated = social_graph_table.get_item(Key={"PK": pk, "SK": sk}).get("Item")
    49	        return updated
    50	
    51	    raise HTTPException(
    52	        status_code=400,
    53	        detail="Unsupported action. Use create, delete, or update_close_friend",
    54	    )
    55	
```

**User Service Endpoints:**

| Endpoint | Method | Description |
|---|---|---|
| `/user/register` | POST | Creates a user profile. Checks for duplicates (409 if exists). Stores with `PK=USER#<id>`, `SK=PROFILE`. Normalises `s3://` URLs to public HTTP URLs via `_normalize_media_url`. |
| `/user/profile` | GET | Fetches profile by user_id. Returns 404 if not found. |
| `/user/search` | GET | Flexible search — accepts any combination of query params (username, account_type, etc.). Builds a DynamoDB `FilterExpression` dynamically using `scan`. Supports pagination via `LastEvaluatedKey`. |
| `/user/media/profile-upload-url` | POST | Generates a 15-minute presigned S3 PUT URL for profile picture upload. Returns both the upload URL and the eventual public URL. |
| `/user/social` | POST | Manages the SocialGraph table. Three actions: **create** (with conditional write to prevent duplicates), **delete**, and **update_close_friend** (toggles the is_close_friend flag). |

**DynamoDB client setup** (`dynamo.py`): Connects to LocalStack via `DYNAMODB_ENDPOINT` env var. Also sets up an S3 client for presigned URL generation. Tables used: `Users`, `SocialGraph`. S3 bucket: `user-media`.

---

### 4.2 Feed Service — `microservices/feed/`

```bash
cat -n /Users/diekgbbtt/ase_social_media/microservices/feed/main.py
```

```output
     1	from fastapi import FastAPI, APIRouter
     2	from pydantic import BaseModel
     3	from boto3.dynamodb.conditions import Key
     4	from dynamo import users_table, content_table
     5	
     6	
     7	# ---------------------------------------------------------
     8	# Models
     9	# ---------------------------------------------------------
    10	
    11	class LikeRequest(BaseModel):
    12	    content_id: str
    13	    user_id: str
    14	
    15	
    16	class CommentRequest(BaseModel):
    17	    content_id: str
    18	    user_id: str
    19	    text: str
    20	
    21	
    22	# ---------------------------------------------------------
    23	# Router
    24	# ---------------------------------------------------------
    25	
    26	router = APIRouter(prefix="/feed")
    27	
    28	
    29	@router.get("/main")
    30	def main_feed(user_id: str):
    31	    """
    32	    Fetch all content posted by this user.
    33	    Equivalent to: PK = USER#<user_id>
    34	    """
    35	    resp = content_table.query(
    36	        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}")
    37	    )
    38	    return resp.get("Items", [])
    39	
    40	
    41	@router.get("/search")
    42	def search(username: str):
    43	    """
    44	    Fetch a user profile by username.
    45	    PK = USER#<username>, SK = PROFILE
    46	    """
    47	    resp = users_table.get_item(
    48	        Key={"PK": f"USER#{username}", "SK": "PROFILE"}
    49	    )
    50	    return resp.get("Item")
    51	
    52	
    53	# ---------------------------------------------------------
    54	# FastAPI App
    55	# ---------------------------------------------------------
    56	
    57	app = FastAPI(title="Feed Service")
    58	app.include_router(router)
    59	
    60	
    61	@app.get("/")
    62	def root():
    63	    return {"service": "feed", "status": "running"}
    64	
    65	
    66	@app.get("/health")
    67	def health():
    68	    return {"ok": True}
```

The Feed Service is lightweight. Two active endpoints:

- `/feed/main?user_id=X` — queries the `Content` table for all items with `PK=USER#<user_id>`, returning the user's posted content.
- `/feed/search?username=X` — fetches a user's profile from the `Users` table by username.

It also defines Pydantic models for `LikeRequest` and `CommentRequest`, suggesting future like/comment endpoints. Tables used: `Users`, `Content`.

---

### 4.3 Newsletter Service — `microservices/newsletter/`

```bash
cat -n /Users/diekgbbtt/ase_social_media/microservices/newsletter/main.py
```

```output
     1	from fastapi import FastAPI, APIRouter
     2	from pydantic import BaseModel
     3	from boto3.dynamodb.conditions import Key
     4	from dynamo import users_table, social_graph_table
     5	
     6	
     7	# ---------------------------------------------------------
     8	# Models
     9	# ---------------------------------------------------------
    10	
    11	class NewsletterSelection(BaseModel):
    12	    user_id: str
    13	    friend_ids: list[str]
    14	
    15	
    16	# ---------------------------------------------------------
    17	# Router
    18	# ---------------------------------------------------------
    19	
    20	router = APIRouter(prefix="/newsletter")
    21	
    22	
    23	@router.get("/daily")
    24	def daily(user_id: str):
    25	    """
    26	    Return the user's profile + their social graph (friends).
    27	    """
    28	    profile_resp = users_table.get_item(
    29	        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
    30	    )
    31	    profile = profile_resp.get("Item")
    32	
    33	    friends_resp = social_graph_table.query(
    34	        KeyConditionExpression=Key("PK").eq(f"USER#{user_id}")
    35	    )
    36	    friends = friends_resp.get("Items", [])
    37	
    38	    return {"profile": profile, "friends": friends}
    39	
    40	
    41	@router.post("/select-friends")
    42	def select_friends(req: NewsletterSelection):
    43	    """
    44	    Store selected friends for newsletter preferences.
    45	    """
    46	    item = {
    47	        "PK": f"USER#{req.user_id}",
    48	        "SK": "NEWSLETTER_SELECTION",
    49	        "friends": req.friend_ids,
    50	    }
    51	
    52	    users_table.put_item(Item=item)
    53	    return item
    54	
    55	
    56	@router.get("/settings")
    57	def settings(user_id: str):
    58	    """
    59	    Fetch stored newsletter friend selection.
    60	    """
    61	    resp = users_table.get_item(
    62	        Key={"PK": f"USER#{user_id}", "SK": "NEWSLETTER_SELECTION"}
    63	    )
    64	    return resp.get("Item")
    65	
    66	
    67	# ---------------------------------------------------------
    68	# FastAPI App
    69	# ---------------------------------------------------------
    70	
    71	app = FastAPI(title="Newsletter Service")
    72	app.include_router(router)
    73	
    74	
    75	@app.get("/")
    76	def root():
    77	    return {"service": "newsletter", "status": "running"}
    78	
    79	
    80	@app.get("/health")
    81	def health():
    82	    return {"ok": True}
```

The Newsletter Service powers the 'Morning Recap' on the home screen:

- `/newsletter/daily?user_id=X` — Returns the user's profile and their entire social graph (friends list from `SocialGraph` table). This data feeds the personalised newsletter.
- `/newsletter/select-friends` (POST) — Stores which friends the user has selected for newsletter inclusion, saved as `SK=NEWSLETTER_SELECTION` in the Users table.
- `/newsletter/settings?user_id=X` — Retrieves the stored friend selection.

Tables used: `Users`, `SocialGraph`.

---

### 4.4 Event Service — `microservices/event/`

```bash
sed -n '57,112p' /Users/diekgbbtt/ase_social_media/microservices/event/main.py | cat -n
```

```output
     1	@router.post("/create")
     2	def create_event(req: EventCreateRequest):
     3	    """
     4	    Create an event with basic metadata.
     5	    PK = EVENT#<event_id>
     6	    SK = METADATA
     7	    """
     8	    item = {
     9	        "PK": f"EVENT#{req.event_id}",
    10	        "SK": "METADATA",
    11	        "event_scope": req.scope,
    12	        "start_time": req.start_time,
    13	        "cover_image_url": _normalize_media_url(req.cover_image_url),
    14	    }
    15	
    16	    events_table.put_item(Item=item)
    17	    return item
    18	
    19	
    20	@router.get("/details")
    21	def event_details(event_id: str):
    22	    """
    23	    Fetch event details.
    24	    PK = EVENT#<event_id>
    25	    SK = METADATA
    26	    """
    27	    resp = events_table.get_item(
    28	        Key={"PK": f"EVENT#{event_id}", "SK": "METADATA"}
    29	    )
    30	    item = resp.get("Item")
    31	    if item and "cover_image_url" in item:
    32	        item["cover_image_url"] = _normalize_media_url(item["cover_image_url"])
    33	    return item
    34	
    35	
    36	@router.post("/media/upload-url")
    37	def event_upload_url(req: EventMediaUploadUrlRequest):
    38	    object_key = f"{req.event_id}/{req.file_name}"
    39	
    40	    upload_url = s3.generate_presigned_url(
    41	        ClientMethod="put_object",
    42	        Params={
    43	            "Bucket": event_media_bucket,
    44	            "Key": object_key,
    45	            "ContentType": req.content_type,
    46	        },
    47	        ExpiresIn=900,
    48	    )
    49	
    50	    return {
    51	        "bucket": event_media_bucket,
    52	        "object_key": object_key,
    53	        "upload_url": upload_url,
    54	        "public_url": _public_media_url(event_media_bucket, object_key),
    55	        "expires_in_seconds": 900,
    56	    }
```

The Event Service manages event lifecycle:

- `/event/create` (POST) — Creates an event with `PK=EVENT#<id>`, `SK=METADATA`, scope (e.g., public/friends-only), start time, and optional cover image. S3 URLs are normalised.
- `/event/details?event_id=X` — Fetches event metadata.
- `/event/media/upload-url` (POST) — Generates a 15-minute presigned S3 PUT URL for event cover images in the `event-media` bucket.

Tables used: `Users`, `SocialGraph`, `Events`. S3 bucket: `event-media`.

Both the User and Event services share the same media URL normalisation pattern: if a stored URL starts with `s3://`, it's converted to a public HTTP URL pointing at LocalStack (`http://localhost:4566/<bucket>/<key>`).

---

### 4.5 Chat Service — `microservices/chat/`

```bash
cat -n /Users/diekgbbtt/ase_social_media/microservices/chat/main.py
```

```output
     1	from fastapi import FastAPI, APIRouter
     2	from pydantic import BaseModel
     3	from boto3.dynamodb.conditions import Key
     4	from dynamo import users_table, chat_table
     5	
     6	
     7	# ---------------------------------------------------------
     8	# Models
     9	# ---------------------------------------------------------
    10	
    11	class ChatMessage(BaseModel):
    12	    chat_id: str
    13	    sender: str
    14	    text: str
    15	
    16	
    17	# ---------------------------------------------------------
    18	# Router 
    19	# ---------------------------------------------------------
    20	
    21	router = APIRouter(prefix="/chat")
    22	
    23	
    24	@router.post("/send")
    25	def send_message(msg: ChatMessage):
    26	    """
    27	    Send a message in a chat.
    28	    PK = CHAT#<chat_id>
    29	    SK = MSG#<sender>
    30	    """
    31	    item = {
    32	        "PK": f"CHAT#{msg.chat_id}",
    33	        "SK": f"MSG#{msg.sender}",
    34	        "text": msg.text,
    35	    }
    36	
    37	    chat_table.put_item(Item=item)
    38	    return item
    39	
    40	
    41	@router.get("/history")
    42	def chat_history(chat_id: str):
    43	    """
    44	    Fetch all messages in a chat.
    45	    PK = CHAT#<chat_id>
    46	    """
    47	    resp = chat_table.query(
    48	        KeyConditionExpression=Key("PK").eq(f"CHAT#{chat_id}")
    49	    )
    50	    return resp.get("Items", [])
    51	
    52	
    53	# ---------------------------------------------------------
    54	# FastAPI App
    55	# ---------------------------------------------------------
    56	
    57	app = FastAPI(title="Chat Service")
    58	app.include_router(router)
    59	
    60	
    61	@app.get("/")
    62	def root():
    63	    return {"service": "chat", "status": "running"}
    64	
    65	
    66	@app.get("/health")
    67	def health():
    68	    return {"ok": True}
```

The simplest service — two endpoints:

- `/chat/send` (POST) — Stores a message with `PK=CHAT#<chat_id>`, `SK=MSG#<sender>`. Note: the current SK design means each sender can only have one message per chat (last write wins). This is a development simplification.
- `/chat/history?chat_id=X` — Queries all messages in a chat by partition key.

Tables used: `Users`, `Chat`.

### 4.6 Shared Service Pattern — Dockerfile

```bash
cat -n /Users/diekgbbtt/ase_social_media/microservices/chat/Dockerfile
```

```output
     1	FROM python:3.11
     2	
     3	WORKDIR /app
     4	
     5	COPY requirements.txt /tmp/requirements.txt
     6	RUN pip install --no-cache-dir -r /tmp/requirements.txt
     7	
     8	COPY . .
     9	
    10	CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${SERVICE_PORT:-8000}"]
```

Every microservice uses the same Dockerfile: Python 3.11 base, install requirements, copy source, run uvicorn on the port specified by the `SERVICE_PORT` env var (defaulting to 8000). The port is set per-service by Terraform (3001-3005).

---

## 5. Infrastructure — Terraform

The infrastructure is fully codified in Terraform with a modular structure. Everything runs against LocalStack on `localhost:4566`.

### 5.1 DynamoDB Tables — `terraform/modules/dynamodb/dynamodb.tf`

```bash
cat -n /Users/diekgbbtt/ase_social_media/terraform/modules/dynamodb/dynamodb.tf
```

```output
     1	resource "aws_dynamodb_table" "users" {
     2	  name         = "Users"
     3	  billing_mode = "PAY_PER_REQUEST"
     4	
     5	  hash_key  = "PK"
     6	  range_key = "SK"
     7	
     8	  attribute {
     9	    name = "PK"
    10	    type = "S"
    11	  }
    12	
    13	  attribute {
    14	    name = "SK"
    15	    type = "S"
    16	  }
    17	}
    18	resource "aws_dynamodb_table" "social_graph" {
    19	  name         = "SocialGraph"
    20	  billing_mode = "PAY_PER_REQUEST"
    21	
    22	  hash_key  = "PK"
    23	  range_key = "SK"
    24	
    25	  attribute {
    26	    name = "PK"
    27	    type = "S"
    28	  }
    29	
    30	  attribute {
    31	    name = "SK"
    32	    type = "S"
    33	  }
    34	}
    35	resource "aws_dynamodb_table" "events" {
    36	  name         = "Events"
    37	  billing_mode = "PAY_PER_REQUEST"
    38	
    39	  hash_key  = "PK"
    40	  range_key = "SK"
    41	
    42	  attribute {
    43	    name = "PK"
    44	    type = "S"
    45	  }
    46	
    47	  attribute {
    48	    name = "SK"
    49	    type = "S"
    50	  }
    51	
    52	  attribute {
    53	    name = "event_scope"
    54	    type = "S"
    55	  }
    56	
    57	  attribute {
    58	    name = "start_time"
    59	    type = "S"
    60	  }
    61	
    62	  global_secondary_index {
    63	    name            = "EventScopeStartIndex"
    64	    hash_key        = "event_scope"
    65	    range_key       = "start_time"
    66	    projection_type = "ALL"
    67	  }
    68	}
    69	resource "aws_dynamodb_table" "content" {
    70	  name         = "Content"
    71	  billing_mode = "PAY_PER_REQUEST"
    72	
    73	  hash_key  = "PK"
    74	  range_key = "SK"
    75	
    76	  attribute {
    77	    name = "PK"
    78	    type = "S"
    79	  }
    80	
    81	  attribute {
    82	    name = "SK"
    83	    type = "S"
    84	  }
    85	}
    86	resource "aws_dynamodb_table" "chat" {
    87	  name         = "Chat"
    88	  billing_mode = "PAY_PER_REQUEST"
    89	
    90	  hash_key  = "PK"
    91	  range_key = "SK"
    92	
    93	  attribute {
    94	    name = "PK"
    95	    type = "S"
    96	  }
    97	
    98	  attribute {
    99	    name = "SK"
   100	    type = "S"
   101	  }
   102	}
   103	resource "aws_dynamodb_table" "notifications" {
   104	  name         = "Notifications"
   105	  billing_mode = "PAY_PER_REQUEST"
   106	
   107	  hash_key  = "PK"
   108	  range_key = "SK"
   109	
   110	  attribute {
   111	    name = "PK"
   112	    type = "S"
   113	  }
   114	
   115	  attribute {
   116	    name = "SK"
   117	    type = "S"
   118	  }
   119	}```
```

Six DynamoDB tables, all using **single-table design** with string PK/SK (partition key / sort key) and PAY_PER_REQUEST billing:

| Table | PK Pattern | SK Pattern | Purpose |
|---|---|---|---|
| **Users** | `USER#<id>` | `PROFILE`, `NEWSLETTER_SELECTION` | User profiles and preferences |
| **SocialGraph** | `USER#<id>` | `FRIEND#<friend_id>` | Friendship relations |
| **Events** | `EVENT#<id>` | `METADATA` | Event details |
| **Content** | `USER#<id>` | (varies) | User-generated content/posts |
| **Chat** | `CHAT#<id>` | `MSG#<sender>` | Chat messages |
| **Notifications** | `USER#<id>` | (varies) | Notifications (table created but not yet used) |

The **Events** table has a GSI (`EventScopeStartIndex`) with `event_scope` as hash key and `start_time` as range key, enabling efficient queries like 'all public events sorted by start time.'

---

### 5.2 Cognito — `terraform/modules/cognito/cognito.tf`

```bash
sed -n '5,52p' /Users/diekgbbtt/ase_social_media/terraform/modules/cognito/cognito.tf | cat -n
```

```output
     1	resource "aws_cognito_user_pool" "users_pool" {
     2	  name = "mvp-users-pool"
     3	
     4	  # Keep user pool ID stable across applies unless explicitly tainted/replaced.
     5	  lifecycle {
     6	    prevent_destroy = true
     7	  }
     8	
     9	  password_policy {
    10	    minimum_length    = 8
    11	    require_uppercase = true
    12	    require_lowercase = true
    13	    require_numbers   = true
    14	    require_symbols   = false
    15	  }
    16	
    17	  auto_verified_attributes = ["email"]
    18	
    19	  # Enable email verification
    20	  email_configuration {
    21	    email_sending_account = "COGNITO_DEFAULT"
    22	  }
    23	
    24	  # Enable MFA (optional but recommended)
    25	  mfa_configuration = "OPTIONAL"
    26	
    27	  # Custom attributes
    28	  schema {
    29	    attribute_data_type = "String"
    30	    name                = "email"
    31	    required            = true
    32	    mutable             = true
    33	  }
    34	
    35	  schema {
    36	    attribute_data_type = "String"
    37	    name                = "name"
    38	    required            = false
    39	    mutable             = true
    40	  }
    41	
    42	  schema {
    43	    attribute_data_type = "String"
    44	    name                = "picture"
    45	    required            = false
    46	    mutable             = true
    47	  }
    48	}
```

```bash
sed -n '58,107p' /Users/diekgbbtt/ase_social_media/terraform/modules/cognito/cognito.tf | cat -n
```

```output
     1	resource "aws_cognito_user_pool_client" "users_client" {
     2	  name                                 = "mvp-users-client"
     3	  user_pool_id                         = aws_cognito_user_pool.users_pool.id
     4	  generate_secret                      = false
     5	
     6	  # Keep app client ID stable across applies unless explicitly tainted/replaced.
     7	  lifecycle {
     8	    prevent_destroy = true
     9	  }
    10	  
    11	  # Authentication flows
    12	  explicit_auth_flows = [
    13	    "ALLOW_USER_PASSWORD_AUTH",
    14	    "ALLOW_REFRESH_TOKEN_AUTH",
    15	    "ALLOW_USER_SRP_AUTH"
    16	  ]
    17	
    18	  # OAuth configuration
    19	  allowed_oauth_flows          = ["code", "implicit"]
    20	  allowed_oauth_scopes         = ["openid", "email", "profile"]
    21	  allowed_oauth_flows_user_pool_client = true
    22	  supported_identity_providers = ["COGNITO", "Google"]
    23	  
    24	  # Callback URLs for OAuth flow
    25	  callback_urls = [
    26	    "http://localhost:3000/callback",
    27	    "http://localhost:8000/callback",
    28	    "http://localhost:3000/auth/callback",
    29	    "exp://localhost:19000/--/callback"  # For Expo
    30	  ]
    31	
    32	  # Logout URLs
    33	  logout_urls = [
    34	    "http://localhost:3000/logout",
    35	    "http://localhost:8000/logout"
    36	  ]
    37	
    38	  # Token validity
    39	  access_token_validity  = 1
    40	  id_token_validity      = 1
    41	  refresh_token_validity = 30
    42	  token_validity_units {
    43	    access_token  = "hours"
    44	    id_token      = "hours"
    45	    refresh_token = "days"
    46	  }
    47	
    48	  # Prevent user existence errors (security best practice)
    49	  prevent_user_existence_errors = "ENABLED"
    50	}
```

**Cognito User Pool** (`mvp-users-pool`):
- Password policy: 8+ chars, uppercase, lowercase, numbers required; symbols optional. Note the frontend signup enforces a stricter policy (requiring special chars) than the backend.
- Email is auto-verified. MFA is optional.
- Custom attributes: email (required), name, picture.
- `lifecycle { prevent_destroy = true }` — protects the pool from accidental deletion during `terraform destroy`.

**Cognito Client** (`mvp-users-client`):
- No client secret (public client for mobile app).
- Auth flows: USER_PASSWORD_AUTH (used by the app), REFRESH_TOKEN, SRP.
- OAuth: code + implicit flows, openid/email/profile scopes, Google as identity provider.
- Callback URLs include Expo's deep link scheme (`exp://localhost:19000/--/callback`).
- Tokens: 1-hour access/ID tokens, 30-day refresh tokens.
- `prevent_user_existence_errors` — prevents attackers from enumerating valid usernames via error messages.

**Google OAuth Provider** (lines 114-133): Configured with Google OAuth client credentials and attribute mapping (email, name, picture, given_name, family_name).

**Hosted UI Domain** (line 139): `simpleauth-asesocialmedia-users-000000000000` — used for the OAuth hosted UI login page.

---

### 5.3 API Gateway — `terraform/modules/apigateway/apigateway.tf`

The most complex Terraform module — it dynamically generates REST API resources, methods, and integrations from a local map of all microservice endpoints.

```bash
sed -n '6,131p' /Users/diekgbbtt/ase_social_media/terraform/modules/apigateway/apigateway.tf | cat -n
```

```output
     1	  microservices = {
     2	    user = {
     3	      path = "user"
     4	      endpoints = {
     5	        register = {
     6	          path    = "register"
     7	          methods = ["POST"]
     8	        }
     9	        search = {
    10	          path    = "search"
    11	          methods = ["GET"]
    12	        }
    13	        social = {
    14	          path    = "social"
    15	          methods = ["POST"]
    16	        }
    17	        media_profile_upload_url = {
    18	          path    = "media/profile-upload-url"
    19	          methods = ["POST"]
    20	        }
    21	        profile = {
    22	          path    = "profile"
    23	          methods = ["GET"]
    24	        }
    25	      }
    26	    }
    27	    feed = {
    28	      path = "feed"
    29	      endpoints = {
    30	        main = {
    31	          path    = "main"
    32	          methods = ["GET"]
    33	        }
    34	        search = {
    35	          path    = "search"
    36	          methods = ["GET"]
    37	        }
    38	        like = {
    39	          path    = "like"
    40	          methods = ["POST"]
    41	        }
    42	        comment = {
    43	          path    = "comment"
    44	          methods = ["POST"]
    45	        }
    46	      }
    47	    }
    48	    newsletter = {
    49	      path = "newsletter"
    50	      endpoints = {
    51	        daily = {
    52	          path    = "daily"
    53	          methods = ["GET"]
    54	        }
    55	        select_friends = {
    56	          path    = "select-friends"
    57	          methods = ["POST"]
    58	        }
    59	        settings = {
    60	          path    = "settings"
    61	          methods = ["GET"]
    62	        }
    63	      }
    64	    }
    65	    event = {
    66	      path = "event"
    67	      endpoints = {
    68	        create = {
    69	          path    = "create"
    70	          methods = ["POST"]
    71	        }
    72	        media_upload_url = {
    73	          path    = "media/upload-url"
    74	          methods = ["POST"]
    75	        }
    76	        detail = {
    77	          path    = "details"
    78	          methods = ["GET"]
    79	        }
    80	      }
    81	    }
    82	    chat = {
    83	      path = "chat"
    84	      endpoints = {
    85	        send = {
    86	          path    = "send"
    87	          methods = ["POST"]
    88	        }
    89	        history = {
    90	          path    = "history"
    91	          methods = ["GET"]
    92	        }
    93	      }
    94	    }
    95	  }
    96	
    97	  method_definitions = {
    98	    for combo in flatten([
    99	      for service_key, service in local.microservices : [
   100	        for endpoint_key, endpoint in service.endpoints : [
   101	          for method in endpoint.methods : {
   102	            key           = "${service_key}/${endpoint_key}/${method}"
   103	            service_name  = service_key
   104	            service_path  = service.path
   105	            endpoint_path = endpoint.path
   106	            method        = method
   107	            route_path    = "/${service.path}/${endpoint.path}"
   108	          }
   109	        ]
   110	      ]
   111	    ]) : combo.key => combo
   112	  }
   113	
   114	  # Endpoints that must remain public in dev/test bootstrap flows.
   115	  public_method_keys = toset([
   116	    "user/register/POST",
   117	    "user/media_profile_upload_url/POST"
   118	  ])
   119	
   120	  integration_base_urls = merge(
   121	    {
   122	      for service_key, service in local.microservices : service_key => "http://localhost:4566"
   123	    },
   124	    var.service_integration_base_urls
   125	  )
   126	}
```

**How the API Gateway is built dynamically:**

1. **`local.microservices`** defines every service and its endpoints as a nested map (service → endpoints → methods).
2. **`local.method_definitions`** (line 97) uses a triple-nested `for` comprehension with `flatten` to produce a flat map keyed by `service/endpoint/METHOD` (e.g., `user/register/POST`). Each entry contains the route path, service name, and HTTP method.
3. **`local.public_method_keys`** (line 115) — two endpoints bypass the Cognito authorizer: user registration and profile picture upload URL generation. Everything else requires a valid JWT in the `Authorization` header.
4. **Resources are generated via `for_each`**:
   - `aws_api_gateway_resource.microservice_root` — creates `/user`, `/feed`, `/newsletter`, `/event`, `/chat` path segments.
   - `aws_api_gateway_resource.endpoint_resource` — creates leaf path segments (e.g., `/register`, `/send`).
   - `aws_api_gateway_resource.endpoint_sub_resource` — handles nested paths like `/media/profile-upload-url`.
   - `aws_api_gateway_method.endpoint_method` — creates the HTTP method with either `COGNITO_USER_POOLS` authorization or `NONE` for public endpoints.
   - `aws_api_gateway_integration.endpoint_integration` — `HTTP_PROXY` integration pointing at each microservice's host port (via `host.docker.internal` so the LocalStack container can reach host-published Docker ports).
5. **Deployment** uses a hash-based trigger so it redeploys automatically when methods or integrations change.

---

### 5.4 S3 Media Storage — `terraform/modules/media_storage/main.tf`

```bash
sed -n '10,58p' /Users/diekgbbtt/ase_social_media/terraform/modules/media_storage/main.tf | cat -n
```

```output
     1	resource "aws_s3_bucket" "user_media" {
     2	  bucket = var.user_media_bucket
     3	}
     4	
     5	resource "aws_s3_bucket" "event_media" {
     6	  bucket = var.event_media_bucket
     7	}
     8	
     9	resource "aws_s3_bucket_public_access_block" "user_media" {
    10	  bucket = aws_s3_bucket.user_media.id
    11	
    12	  block_public_acls       = false
    13	  block_public_policy     = false
    14	  ignore_public_acls      = false
    15	  restrict_public_buckets = false
    16	}
    17	
    18	resource "aws_s3_bucket_public_access_block" "event_media" {
    19	  bucket = aws_s3_bucket.event_media.id
    20	
    21	  block_public_acls       = false
    22	  block_public_policy     = false
    23	  ignore_public_acls      = false
    24	  restrict_public_buckets = false
    25	}
    26	
    27	resource "aws_s3_bucket_cors_configuration" "user_media" {
    28	  bucket = aws_s3_bucket.user_media.id
    29	
    30	  cors_rule {
    31	    allowed_headers = ["*"]
    32	    allowed_methods = ["GET", "PUT", "HEAD"]
    33	    allowed_origins = ["*"]
    34	    expose_headers  = ["ETag"]
    35	    max_age_seconds = 3000
    36	  }
    37	}
    38	
    39	resource "aws_s3_bucket_cors_configuration" "event_media" {
    40	  bucket = aws_s3_bucket.event_media.id
    41	
    42	  cors_rule {
    43	    allowed_headers = ["*"]
    44	    allowed_methods = ["GET", "PUT", "HEAD"]
    45	    allowed_origins = ["*"]
    46	    expose_headers  = ["ETag"]
    47	    max_age_seconds = 3000
    48	  }
    49	}
```

Two S3 buckets: `user-media` and `event-media`. Each has:
- **Public access unblocked** — all four public access block settings set to `false`.
- **CORS** — allows GET, PUT, HEAD from any origin with all headers. Exposes ETag for upload verification.
- **Public read policy** — allows `s3:GetObject` for all principals (`*`) on all objects in the bucket. This means uploaded images are publicly accessible via HTTP.

The public base URL defaults to `http://localhost:4566`, so a user's profile picture at S3 key `100/photo1.jpg` is accessible at `http://localhost:4566/user-media/100/photo1.jpg`.

---

### 5.5 ECS Microservice Module — `terraform/modules/microservices/user/main.tf`

```bash
cat -n /Users/diekgbbtt/ase_social_media/terraform/modules/microservices/user/main.tf
```

```output
     1	terraform {
     2	  required_providers {
     3	    aws = {
     4	      source  = "hashicorp/aws"
     5	      version = "~> 5.0"
     6	    }
     7	  }
     8	}
     9	
    10	
    11	resource "aws_ecs_task_definition" "service" {
    12	  family                   = var.service_name
    13	  requires_compatibilities = ["FARGATE"]
    14	  network_mode             = "awsvpc"
    15	
    16	  cpu    = "256"
    17	  memory = "512"
    18	
    19	  container_definitions = jsonencode([
    20	    {
    21	      name  = var.service_name
    22	      image = var.image
    23	
    24	      portMappings = [
    25	        {
    26	          containerPort = var.port
    27	          hostPort      = var.port
    28	        }
    29	      ]
    30	
    31	      environment = [
    32	        for key, value in var.environment :
    33	        {
    34	          name  = key
    35	          value = value
    36	        }
    37	      ]
    38	    }
    39	  ])
    40	}
    41	
    42	resource "aws_ecs_service" "service" {
    43	  name            = var.service_name
    44	  cluster         = var.cluster_id
    45	  task_definition = aws_ecs_task_definition.service.arn
    46	  desired_count   = 1
    47	  launch_type     = "FARGATE"
    48	
    49	  wait_for_steady_state = false
    50	
    51	  dynamic "service_registries" {
    52	    for_each = var.service_registry_arn == null ? [] : [var.service_registry_arn]
    53	    content {
    54	      registry_arn = service_registries.value
    55	      port         = var.port
    56	    }
    57	  }
    58	
    59	  network_configuration {
    60	    subnets         = var.subnets
    61	    security_groups = var.security_groups
    62	    assign_public_ip = true
    63	  }
    64	}```
```

Each microservice is deployed as a Fargate task (256 CPU / 512 MB memory) with:
- A single container running the Docker image (e.g., `user:dev`).
- Environment variables injected from the Terraform configuration (DynamoDB endpoint, table names, S3 endpoints, etc.).
- Host port = container port (3001-3005) for direct access.
- `awsvpc` network mode with public IP assignment.
- Optional service registry support (for service discovery).
- `wait_for_steady_state = false` to avoid blocking Terraform on LocalStack.

All five services use identical copies of this module (user, feed, newsletter, event, chat), just with different variables.

---

### 5.6 Dev Environment Orchestration — `terraform/environments/dev/main.tf`

```bash
sed -n '38,73p' /Users/diekgbbtt/ase_social_media/terraform/environments/dev/main.tf | cat -n
```

```output
     1	locals {
     2	  # Simple dev defaults to keep all service wiring consistent in one place.
     3	  microservice_network = {
     4	    vpc_cidr        = "10.20.0.0/16"
     5	    subnet_a_cidr   = "10.20.1.0/24"
     6	    subnet_b_cidr   = "10.20.2.0/24"
     7	  }
     8	
     9	  microservices = {
    10	    user = {
    11	      service_name = "user"
    12	      image        = "user:dev"
    13	      port         = 3001
    14	    }
    15	    feed = {
    16	      service_name = "feed"
    17	      image        = "feed:dev"
    18	      port         = 3002
    19	    }
    20	    newsletter = {
    21	      service_name = "newsletter"
    22	      image        = "newsletter:dev"
    23	      port         = 3003
    24	    }
    25	    event = {
    26	      service_name = "event"
    27	      image        = "event:dev"
    28	      port         = 3004
    29	    }
    30	    chat = {
    31	      service_name = "chat"
    32	      image        = "chat:dev"
    33	      port         = 3005
    34	    }
    35	  }
    36	}
```

The dev `main.tf` is the **orchestration hub** that ties all modules together:

1. **Provider**: AWS provider pointed at LocalStack (`localhost:4566`) for all services (DynamoDB, API Gateway, Cognito, ECS, EC2, S3). Credentials validation is skipped.
2. **Docker image builds**: A `null_resource` with `local-exec` provisioner runs `docker build` for all five microservices. Triggers are content-hash based (`filemd5` of main.py, dynamo.py, Dockerfile, requirements.txt) so images only rebuild when source changes.
3. **Module calls**:
   - `module.dynamodb` — creates all six DynamoDB tables
   - `module.media_storage` — creates S3 buckets
   - `module.cognito` — creates user pool, client, Google OAuth provider, hosted UI domain
   - `module.apigateway` — creates REST API with all routes, passes the Cognito user pool ARN for authorisation and `host.docker.internal` integration URLs
4. **Networking**: VPC (`10.20.0.0/16`), two subnets in eu-west-3a/3b, security group allowing all TCP ingress and all egress.
5. **Five ECS service modules** — each passes the Docker image, port, cluster, subnets, security groups, and a full set of environment variables (DynamoDB endpoint, table names, S3 config).
6. **Outputs**: Cognito pool/client IDs, API Gateway URL, media URLs — consumed by the frontend env sync script.

---

### 5.7 Database Seeding — `terraform/environments/dev/seed.tf`

```bash
cat -n /Users/diekgbbtt/ase_social_media/terraform/environments/dev/seed.tf
```

```output
     1	resource "null_resource" "seed_database" {  
     2	  triggers = {
     3	    force_run = timestamp()
     4	  }
     5	
     6	  provisioner "local-exec" {
     7	    interpreter = ["bash", "-c"]
     8	    working_dir = path.module
     9	    command = "docker cp seed/. localstack-main:/seed && docker exec localstack-main bash /seed/seed.sh"
    10	}
    11	
    12	  depends_on = [
    13	    null_resource.serialization_barrier,
    14	    null_resource.build_microservice_images,
    15	    module.dynamodb,
    16	    module.media_storage
    17	  ]
    18	}
    19	
    20	resource "null_resource" "seed_cognito_test_user" {
    21	  triggers = {
    22	    force_run = timestamp()
    23	  }
    24	
    25	  provisioner "local-exec" {
    26	    interpreter = ["bash", "-c"]
    27	    command = <<-EOT
    28	  docker exec localstack-main bash -lc '
    29	    set -euo pipefail
    30	
    31	    POOL_ID="${module.cognito.cognito_user_pool_id}"
    32	    TEST_USERNAME="test.user@example.com"
    33	    TEST_PASSWORD="TestPass123A"
    34	
    35	    awslocal cognito-idp admin-create-user \
    36	      --region eu-west-3 \
    37	      --user-pool-id "$POOL_ID" \
    38	      --username "$TEST_USERNAME" \
    39	      --user-attributes Name=email,Value="$TEST_USERNAME" Name=email_verified,Value=true \
    40	      --temporary-password TempPass123A \
    41	      --message-action SUPPRESS >/dev/null 2>&1 || true
    42	
    43	    awslocal cognito-idp admin-set-user-password \
    44	      --region eu-west-3 \
    45	      --user-pool-id "$POOL_ID" \
    46	      --username "$TEST_USERNAME" \
    47	      --password "$TEST_PASSWORD" \
    48	      --permanent >/dev/null
    49	
    50	    awslocal dynamodb put-item \
    51	      --region eu-west-3 \
    52	      --table-name Users \
    53	      --item "{\"PK\":{\"S\":\"USER#999\"},\"SK\":{\"S\":\"PROFILE\"},\"username\":{\"S\":\"test.user\"},\"email\":{\"S\":\"$TEST_USERNAME\"},\"location_lat\":{\"N\":\"47.3769\"},\"location_lon\":{\"N\":\"8.5417\"},\"event_discovery_radius_km\":{\"N\":\"20\"},\"account_type\":{\"S\":\"USER\"},\"profile_picture_url\":{\"S\":\"http://localhost:4566/user-media/999/photo1.jpg\"},\"phone\":{\"S\":\"+41 999-999-9997\"},\"created_at\":{\"S\":\"2026-03-18T00:00:00Z\"}}" >/dev/null
    54	  '
    55	EOT
    56	  }
    57	
    58	  depends_on = [
    59	    module.cognito,
    60	    null_resource.seed_database
    61	  ]
    62	}```
```

Two seeding steps run on every `terraform apply` (triggered by `timestamp()`):

**1. `seed_database`**: Copies the `seed/` directory into the LocalStack container and runs `seed.sh`. The shell script:
- Creates placeholder S3 objects (empty files with `image/jpeg` content type) so seeded profile/event image URLs return HTTP 200.
- Reads each line of the JSON seed files and inserts them into DynamoDB using `aws dynamodb put-item`.
- Seeds 5 tables: Users, SocialGraph, Events, Content, Chat.

**2. `seed_cognito_test_user`**: Creates a test user in Cognito inside the LocalStack container:
- Creates user `test.user@example.com` with a temporary password.
- Immediately sets a permanent password (`TestPass123A`) using `admin-set-user-password`.
- Creates a matching Users table entry (`USER#999`) so the test user has a profile in the database.

This ensures you can log in immediately after running `terraform apply`.

---

### 5.8 Frontend Environment Sync — `terraform/environments/dev/frontend_env_sync.tf` + `scripts/sync-frontend-env.sh`

```bash
cat -n /Users/diekgbbtt/ase_social_media/scripts/sync-frontend-env.sh
```

```output
     1	#!/usr/bin/env bash
     2	set -euo pipefail
     3	
     4	# Sync auth/runtime values from Terraform outputs into a local frontend env file.
     5	ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
     6	TF_DIR="${ROOT_DIR}/terraform/environments/dev"
     7	OUT_FILE="${ROOT_DIR}/.env.local"
     8	
     9	if ! command -v terraform >/dev/null 2>&1; then
    10	  echo "terraform command not found in PATH" >&2
    11	  exit 1
    12	fi
    13	
    14	if [[ ! -d "${TF_DIR}" ]]; then
    15	  echo "Terraform directory not found: ${TF_DIR}" >&2
    16	  exit 1
    17	fi
    18	
    19	get_output() {
    20	  local key="$1"
    21	  (cd "${TF_DIR}" && terraform output -raw "$key")
    22	}
    23	
    24	COGNITO_CLIENT_ID="$(get_output cognito_client_id)"
    25	COGNITO_USER_POOL_ID="$(get_output cognito_user_pool_id)"
    26	COGNITO_DOMAIN_PREFIX="$(get_output cognito_domain)"
    27	API_BASE_URL="$(get_output api_gateway_url)"
    28	
    29	# Keep region aligned with terraform/environments/dev/main.tf provider region.
    30	AWS_REGION="eu-west-3"
    31	COGNITO_DOMAIN="${COGNITO_DOMAIN_PREFIX}.auth.${AWS_REGION}.amazoncognito.com"
    32	COGNITO_ISSUER="https://cognito-idp.${AWS_REGION}.amazonaws.com/${COGNITO_USER_POOL_ID}"
    33	COGNITO_HOSTED_UI_BASE_URL="https://${COGNITO_DOMAIN}"
    34	COGNITO_REDIRECT_URI="http://localhost:3000/callback"
    35	
    36	cat > "${OUT_FILE}" <<EOF
    37	# Generated by scripts/sync-frontend-env.sh
    38	# Do not edit by hand.
    39	
    40	EXPO_PUBLIC_API_BASE_URL=${API_BASE_URL}
    41	EXPO_PUBLIC_COGNITO_CLIENT_ID=${COGNITO_CLIENT_ID}
    42	EXPO_PUBLIC_COGNITO_USER_POOL_ID=${COGNITO_USER_POOL_ID}
    43	EXPO_PUBLIC_COGNITO_REGION=${AWS_REGION}
    44	EXPO_PUBLIC_COGNITO_DOMAIN=${COGNITO_DOMAIN}
    45	EXPO_PUBLIC_COGNITO_ISSUER=${COGNITO_ISSUER}
    46	EXPO_PUBLIC_COGNITO_HOSTED_UI_BASE_URL=${COGNITO_HOSTED_UI_BASE_URL}
    47	EXPO_PUBLIC_COGNITO_REDIRECT_URI=${COGNITO_REDIRECT_URI}
    48	EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT=http://localhost:4566
    49	EOF
    50	
    51	echo "Wrote ${OUT_FILE}"
```

This is the **bridge between Terraform and Expo**. The Terraform `null_resource.sync_frontend_env` triggers the bash script after all infrastructure is provisioned. The script:

1. Reads Terraform outputs: Cognito client ID, user pool ID, domain, and API Gateway URL.
2. Derives additional values: full Cognito domain, issuer URL, hosted UI URL.
3. Writes them all to `.env.local` at the project root, prefixed with `EXPO_PUBLIC_` so Expo makes them available at runtime via `process.env`.

The resulting `.env.local` looks like:

```bash
cat -n /Users/diekgbbtt/ase_social_media/.env.local
```

```output
     1	# Generated by scripts/sync-frontend-env.sh
     2	# Do not edit by hand.
     3	
     4	EXPO_PUBLIC_API_BASE_URL=http://localhost:4566/rest
     5	EXPO_PUBLIC_COGNITO_CLIENT_ID=sv3zpzcgj05k006hvyhy77xzne
     6	EXPO_PUBLIC_COGNITO_USER_POOL_ID=eu-west-3_2f28470b93de49a89ff19f5b091b62bd
     7	EXPO_PUBLIC_COGNITO_REGION=eu-west-3
     8	EXPO_PUBLIC_COGNITO_DOMAIN=simpleauth-asesocialmedia-users-000000000000.auth.eu-west-3.amazoncognito.com
     9	EXPO_PUBLIC_COGNITO_ISSUER=https://cognito-idp.eu-west-3.amazonaws.com/eu-west-3_2f28470b93de49a89ff19f5b091b62bd
    10	EXPO_PUBLIC_COGNITO_HOSTED_UI_BASE_URL=https://simpleauth-asesocialmedia-users-000000000000.auth.eu-west-3.amazoncognito.com
    11	EXPO_PUBLIC_COGNITO_REDIRECT_URI=http://localhost:3000/callback
    12	EXPO_PUBLIC_COGNITO_AUTH_ENDPOINT=http://localhost:4566
```

These values are consumed by the AuthContext (`process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID` and `process.env.EXPO_PUBLIC_COGNITO_USER_POOL_ID`) to configure the Cognito SDK client. The flow is fully automated: `terraform apply` → infrastructure provisioned → env file generated → Expo reads it at startup.

---

## 6. End-to-End Data Flow

Here is the complete request path for a user logging in and viewing their home screen:

1. **User opens the app** → `_layout.tsx` renders the branded splash screen (`isLoading` overlay).
2. **No user in state** → navigation guard redirects to `/login`.
3. **User enters credentials** → `login.tsx` calls `signIn()` in AuthContext.
4. **AuthContext sends `InitiateAuthCommand`** to Cognito (LocalStack at `localhost:4566`) → receives IdToken.
5. **`setUser({ username, token })`** → React state update triggers navigation guard useEffect → user exists and we're on login → `router.replace('/(tabs)')`.
6. **Home screen (`index.tsx`) mounts** → reads `data/feed.json` → renders typed blocks (header, actions, newsletter, archive, footer) through the template dispatch pattern.
7. **(Future) API calls** would use the IdToken as `Authorization: Bearer <token>` header → API Gateway validates it against Cognito → proxies to the correct microservice → microservice queries DynamoDB → response flows back.

---

## 7. Design System

The entire UI follows a consistent **dark glassmorphic** design language:

- **Background**: `LinearGradient` from `#0f172a` (dark slate) to `#000000` (pure black) on every screen.
- **Cards**: `BlurView` (expo-blur) with `intensity` 15-40, `tint="dark"`, semi-transparent borders (`rgba(255,255,255,0.1)`), and large corner radii (20-30px).
- **Typography**: White text on dark backgrounds. Titles at 34px/800 weight, body at 15-16px/400, labels at 12-13px uppercase with letter spacing.
- **Colour palette**: Monochrome white-on-black with green (`#22c55e`) for accept/success, red (`#ef4444`) for decline/error/logout, blue (`#4da6ff`) for share/link actions.
- **Icons**: Ionicons throughout, with filled/outline variants for focus state.
- **Tab bar**: Pure black, no borders, no shadows, no elevation.

---

## 8. Summary

Bubble is a full-stack social media MVP with a clean separation of concerns: a React Native/Expo frontend consuming static JSON data (ready to swap in API calls), five domain-specific Python microservices backed by DynamoDB and S3, Cognito for auth, API Gateway as the unified entry point, and Terraform managing all infrastructure with LocalStack for local development. The codebase is structured for rapid iteration — the template-dispatch UI pattern, modular Terraform, and automated env sync mean changes in one layer propagate cleanly to the others.
