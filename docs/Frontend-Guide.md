# Frontend Guide

## Overview

The Bubble mobile app is built with **React Native** and **Expo 54**, using **Expo Router** (file-based routing) for navigation. The codebase is fully TypeScript.

---

## Project Structure

```
app/                         # All screens and layouts (Expo Router)
├── _layout.tsx              # Root layout: Auth + Notification providers
├── (tabs)/                  # Tab-based main navigation
│   ├── _layout.tsx          # Tab bar, notification bridge, event modal
│   ├── index.tsx            # Feed tab (main + inner-circle)
│   ├── Discover.tsx         # Discovery tab (spatial events)
│   ├── Newsletter.tsx       # Newsletter tab
│   └── search.tsx           # Search tab
├── login.tsx                # Sign-in screen
├── signup.tsx               # Sign-up screen
├── complete-profile.tsx     # Post-registration onboarding
├── forgot-password.tsx      # Password reset
├── create-event.tsx         # Event creation form
├── create-post.tsx          # Daily post creation
├── subscription.tsx         # Account upgrade
├── notifications.tsx        # Notification inbox
├── chat/
│   └── [chat_id].tsx        # Chat screen (E2E encrypted)
├── user/
│   ├── profile.tsx          # User profile
│   └── edit-profile.tsx     # Edit profile
├── settings/                # App settings
├── context/
│   ├── AuthContext.tsx       # Cognito auth state + token refresh
│   ├── NotificationContext.tsx  # WebSocket + push setup
│   ├── LocationContext.tsx   # Background location tracking
│   └── ToastContext.tsx      # Toast notification display
├── _hooks/
│   ├── useWebSocket.ts       # WebSocket connection lifecycle
│   └── usePushNotifications.ts  # Expo push token registration
└── utils/
    └── safeAsyncStorage.ts   # AsyncStorage wrapper with error handling

components/                  # Shared UI components
├── FeedView.tsx             # Reusable feed list renderer
├── EventDetailModal.tsx     # Event detail overlay (read-only)
├── PlaceAutocomplete.tsx    # Location autocomplete input
├── PostLockOverlay.tsx      # Daily post gate overlay
├── LocationGate.tsx         # Location permission gate
├── VoiceNoteBubble.tsx      # Voice note player in chat
├── EncryptedMessageImage.tsx # Decrypting image display
└── ui/                      # Base components (Collapsible, HapticTab, etc.)

utils/                       # Pure utility modules
├── cryptoKeys.ts            # RSA key generation, AES encryption, group encrypt
├── cryptoMedia.ts           # Media encryption/decryption
└── apiClient.ts             # Authenticated fetch with silent JWT refresh

constants/
├── theme.ts                 # Color palette, typography, border radii
└── apiUrl.ts                # API base URL from env vars
```

---

## Navigation

Expo Router uses the filesystem as the route map. Files in `app/` become routes automatically.

```
/               →  app/(tabs)/index.tsx     (Feed tab)
/Discover       →  app/(tabs)/Discover.tsx
/Newsletter     →  app/(tabs)/Newsletter.tsx
/search         →  app/(tabs)/search.tsx
/login          →  app/login.tsx
/chat/abc123    →  app/chat/[chat_id].tsx   (dynamic segment)
```

The root layout (`app/_layout.tsx`) wraps everything in:
- `AuthProvider` — Cognito auth state
- `NotificationProvider` — WebSocket + push
- `LocationProvider` — background location
- `ToastProvider` — toast overlay

---

## Authentication (`AuthContext`)

`app/context/AuthContext.tsx` exposes:

| Function | Description |
|---|---|
| `signIn(email, password)` | Cognito `USER_PASSWORD_AUTH` |
| `signUp(username, email, password)` | Cognito `SignUpCommand` |
| `confirmAndSignIn(email, password, code)` | Verify email code, then sign in |
| `signInWithGoogle()` | Google OAuth → backend `/auth/google` |
| `signOut()` | Clear RefreshToken from AsyncStorage, reset user state |
| `updateUser(partial)` | Merge partial update into user state |

`user` state shape:
```typescript
{
  user_id: string;
  email: string;
  username: string;
  token: string;            // Cognito IdToken (in-memory)
  is_new_user: boolean;
  profile_picture_url?: string;
  first_name?: string;
  last_name?: string;
}
```

### Silent token refresh

`utils/apiClient.ts` wraps `fetch` with automatic refresh logic:

1. On 401 or 403 response, read `refresh_token` from AsyncStorage.
2. Call Cognito `REFRESH_TOKEN_AUTH` to get a new `IdToken`.
3. Update `AuthContext` with the new token.
4. Retry the original request once.
5. If the retry fails, throw `"Session expired. Please sign in again."`.

All API calls should use `authenticatedFetch` from `apiClient.ts`, not raw `fetch`.

---

## Location (`LocationContext`)

`app/context/LocationContext.tsx` tracks the user's location and pushes updates to the backend.

Update triggers:
- App comes to foreground.
- Every 5 minutes while the app is active.
- User moves more than 200 metres.

On each update, calls `PATCH /user/location` with the new lat/lon. The stored location is used by the feed service for spatial event discovery.

---

## Chat Screen (`app/chat/[chat_id].tsx`)

The chat screen handles:
- Fetching and displaying message history (`GET /chat/history`).
- Decrypting messages using the device's RSA private key and the `sealed_key_map`.
- Sending text, image, and voice note messages with E2E encryption.
- Optimistic UI — messages appear immediately on send, updated with server IDs on confirmation.
- Voice note recording with `expo-av`.

**Message rendering priority:**
1. If the message has a `decryptedPayload` (in-memory, sender's own messages), render it directly.
2. Otherwise, parse `encrypted_payload` and decrypt on the fly.
3. If decryption fails (no key, wrong key), render "Message unavailable".

---

## Voice Notes (`VoiceNoteBubble`)

`components/VoiceNoteBubble.tsx` handles playback of voice messages.

**Decryption order (critical — must not be changed):**

1. Check if the decrypted file already exists locally → play it.
2. If `audioUri` starts with `file://` → the message is the sender's own (optimistic send), play raw.
3. If `mediaPayload._gcmKey` exists → fetch ciphertext from S3, AES-decrypt, cache locally.
4. If `mediaPayload.aes_key` exists → legacy CBC path, same process.
5. Otherwise → show "Recording no longer available".

Step 2 must come before step 3. A local `file://` URI is raw audio — running AES decrypt on it crashes.

---

## Design System

Defined in `constants/theme.ts` and documented in `app/DESIGN_SYSTEM.md`.

### Colours

| Token | Value | Usage |
|---|---|---|
| `primary` | `#9D4EDD` | Brand purple — primary actions |
| `secondary` | `#3A86FF` | Accent blue |
| `success` | `#06A77D` | Positive states |
| `background` | `#0A0A0F` | App background |
| `surface` | `#1A1A2E` | Card backgrounds |
| `text` | `#FFFFFF` | Primary text |
| `textSecondary` | `#9CA3AF` | Secondary / muted text |

### Typography

| Style | Size | Weight |
|---|---|---|
| H1 | 28px | 700 |
| H2 | 22px | 600 |
| H3 | 18px | 600 |
| Body | 15px | 400 |
| Caption | 12px | 400 |

### Border radius

| Token | Value |
|---|---|
| Small | 12px |
| Medium | 20px |
| Large | 28px |
| XL | 36px |

---

## Key Dependencies

| Package | Version | Purpose |
|---|---|---|
| `expo` | 54.0.33 | Native platform APIs, build toolchain |
| `expo-router` | 6.0.23 | File-based navigation |
| `expo-av` | 16.0.8 | Audio recording and playback |
| `expo-secure-store` | 15.0.8 | Hardware-backed key storage |
| `expo-location` | 19.0.8 | Foreground/background location |
| `expo-image-picker` | 17.0.11 | Photo/video selection |
| `expo-notifications` | 0.32.16 | Push notifications |
| `@aws-sdk/client-cognito-identity-provider` | 3.1014.0 | Cognito auth |
| `@react-native-google-signin/google-signin` | 16.1.2 | Google OAuth (native only) |
| `crypto-js` | 4.2.0 | AES-256-CBC encryption |
| `react-native-rsa-native` | 2.0.5 | RSA-2048 key generation + encryption |
| `@react-native-async-storage/async-storage` | 2.2.0 | Local persistence |
| `react-native-maps` | 1.20.1 | Map views for event locations |
| `rn-emoji-keyboard` | 1.7.0 | Emoji picker in chat |

---

## Building for Device

Google Sign-In and push notifications require a native build (not Expo Go):

```bash
# iOS simulator
npm run ios

# Android emulator
npm run android

# Physical device (development build)
npx expo run:ios --device
npx expo run:android --device
```

Expo Go is supported only for features that don't use Google Sign-In or native push notification tokens.
