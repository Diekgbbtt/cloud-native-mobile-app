import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { getApiBaseUrl } from '@/constants/apiUrl';

const isExpoGo = Constants.appOwnership === 'expo';

// ============================================================================
// SAFE MODULE LOAD: Handle missing native module at app startup
// ============================================================================
let Notifications: any;
let isNotificationsAvailable = false;

try {
  // Try to require the native module
  // In Expo Go or when native binary hasn't been rebuilt, this throws
  Notifications = require('expo-notifications');
  isNotificationsAvailable = true;
  console.debug('[usePushNotifications] ✓ expo-notifications native module loaded');
} catch (error: any) {
  console.warn(
    '[usePushNotifications] expo-notifications native module not available.\n' +
    'Reason: ' + error.message + '\n' +
    'Solution: Native modules require a development build (npx expo run:ios/android).\n' +
    '          For Expo Go, push notifications will be disabled.'
  );
  
  // Provide safe fallback mocks so the rest of the app doesn't crash
  Notifications = {
    setNotificationHandler: () => {
      console.debug('[usePushNotifications] setNotificationHandler (mock) - noop');
    },
    getPermissionsAsync: async () => {
      console.debug('[usePushNotifications] getPermissionsAsync (mock) - returning undetermined');
      return { status: 'undetermined' };
    },
    requestPermissionsAsync: async () => {
      console.debug('[usePushNotifications] requestPermissionsAsync (mock) - returning undetermined');
      return { status: 'undetermined' };
    },
    getExpoPushTokenAsync: async () => {
      console.debug('[usePushNotifications] getExpoPushTokenAsync (mock) - returning mock token');
      return { data: 'mock-token-native-unavailable' };
    },
  };
  isNotificationsAvailable = false;
}

/**
 * Requests push notification permissions, obtains the Expo push token,
 * and registers it with the backend via POST /user/device-token.
 *
 * Requires a valid Cognito access token (`authToken`) to call the backend.
 * Gracefully handles permission denied — returns null token without crashing.
 *
 * Physical device required for a real Expo push token; simulator/emulator
 * returns null from getExpoPushTokenAsync in practice.
 *
 * In Expo Go or when native modules are unavailable, this hook is a no-op
 * since native notification services are not available.
 */
export function usePushNotifications(authToken: string | null) {
  const [expoPushToken, setExpoPushToken] = useState<string | null>(null);

  useEffect(() => {
    // Guard 1: Skip if no auth token
    if (!authToken) {
      console.debug('[usePushNotifications] No auth token, skipping registration');
      return;
    }

    // Guard 2: Skip in Expo Go (native modules unavailable)
    if (isExpoGo) {
      console.debug('[usePushNotifications] Running in Expo Go, push notifications disabled');
      return;
    }

    // Guard 3: Skip if native module is not available
    if (!isNotificationsAvailable) {
      console.debug('[usePushNotifications] Native notifications module unavailable, skipping setup');
      return;
    }

    let cancelled = false;

    async function registerForPushNotifications() {
      try {
        // 1. Request / check permissions
        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;

        if (existingStatus !== 'granted') {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }

        if (finalStatus !== 'granted') {
          // Permission denied — not a crash condition
          console.debug('[usePushNotifications] Push notification permission denied');
          return;
        }

        // 2. Get Expo push token
        let token: string | null = null;
        try {
          const tokenData = await Notifications.getExpoPushTokenAsync();
          token = tokenData.data;
        } catch (err: any) {
          // Simulator or physical device without a valid project ID — swallow
          console.debug('[usePushNotifications] Could not get push token:', err.message);
          return;
        }

        if (!token || cancelled) return;

        setExpoPushToken(token);
        console.debug('[usePushNotifications] ✓ Push token obtained and set');

        // 3. Register token with backend
        const platform = Platform.OS === 'android' ? 'android' : 'ios';
        const apiBase = getApiBaseUrl();

        try {
          const response = await fetch(`${apiBase}/user/device-token`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({ expo_token: token, platform }),
          });

          if (!response.ok) {
            console.debug('[usePushNotifications] Device token registration failed:', response.status);
          } else {
            console.debug('[usePushNotifications] ✓ Device token registered with backend');
          }
        } catch (err: any) {
          console.debug('[usePushNotifications] Network error registering device token:', err.message);
        }
      } catch (err: any) {
        console.debug('[usePushNotifications] Unexpected error in registration:', err.message);
      }
    }

    registerForPushNotifications();

    return () => {
      cancelled = true;
    };
  }, [authToken]);

  return { expoPushToken };
}

export default usePushNotifications;
