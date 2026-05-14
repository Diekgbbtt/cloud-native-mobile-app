import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { getApiBaseUrl } from '@/constants/apiUrl';
import { Notifications, isNotificationsAvailable } from '@/app/utils/safeNotifications';

const isExpoGo = Constants.appOwnership === 'expo';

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

  // Configure how notifications are displayed when the app is in the foreground.
  // Must be called once at startup (not guarded by authToken).
  useEffect(() => {
    if (!isNotificationsAvailable || isExpoGo) return;
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  }, []);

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

        // 2. Create Android notification channel (required on Android 8+)
        if (Platform.OS === 'android') {
          try {
            const expoNotifs = require('expo-notifications');
            await expoNotifs.setNotificationChannelAsync('default', {
              name: 'bubble',
              importance: expoNotifs.AndroidImportance.MAX,
              vibrationPattern: [0, 250, 250, 250],
              lightColor: '#8B2CFF',
            });
          } catch {}
        }

        // 4. Get Expo push token
        // projectId must be a UUID (EAS project ID). Slug strings like
        // 'bubble-mobile-app' are rejected by Expo's push service with HTTP 400.
        const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const projectId: string | undefined =
          Constants.easConfig?.projectId ||
          Constants.expoConfig?.extra?.eas?.projectId ||
          Constants.expoConfig?.extra?.projectId ||
          process.env.EXPO_PUBLIC_PROJECT_ID;

        if (!projectId || !UUID_RE.test(projectId)) {
          // No valid EAS project UUID — push notifications require a real Expo
          // project registered at expo.dev. Skip silently in local dev.
          console.debug('[usePushNotifications] No valid EAS project UUID configured, skipping push token registration');
          return;
        }

        let token: string | null = null;
        try {
          const tokenData = await Notifications.getExpoPushTokenAsync({ projectId });
          token = tokenData.data;
        } catch (err: any) {
          console.debug('[usePushNotifications] Could not get push token:', err.message);
          return;
        }

        if (!token || cancelled) return;

        setExpoPushToken(token);
        console.debug('[usePushNotifications] ✓ Push token obtained and set');

        // 5. Register token with backend
        const platform = Platform.OS === 'android' ? 'android' : 'ios';
        const baseUrl = getApiBaseUrl();

        let response: Response;
        try {
          response = await fetch(`${baseUrl}/user/device-token`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${authToken}` },
            body: JSON.stringify({ expo_token: token, platform }),
          });
        } catch (err: any) {
          console.debug('[usePushNotifications] Network error registering device token:', err.message);
          return;
        }

        if (!response.ok) {
          console.debug('[usePushNotifications] Device token registration failed:', response.status);
        } else {
          console.debug('[usePushNotifications] ✓ Device token registered with backend');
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
