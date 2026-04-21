import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { getApiBaseUrl } from '@/constants/apiUrl';

/**
 * Requests push notification permissions, obtains the Expo push token,
 * and registers it with the backend via POST /user/device-token.
 *
 * Requires a valid Cognito access token (`authToken`) to call the backend.
 * Gracefully handles permission denied — returns null token without crashing.
 *
 * Physical device required for a real Expo push token; simulator/emulator
 * returns null from getExpoPushTokenAsync in practice.
 */
export function usePushNotifications(authToken: string | null) {
  const [expoPushToken, setExpoPushToken] = useState<string | null>(null);

  useEffect(() => {
    if (!authToken) return;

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
          console.log('[usePushNotifications] Push notification permission denied');
          return;
        }

        // 2. Get Expo push token
        let token: string | null = null;
        try {
          const tokenData = await Notifications.getExpoPushTokenAsync();
          token = tokenData.data;
        } catch (err) {
          // Simulator or physical device without a valid project ID — swallow
          console.warn('[usePushNotifications] Could not get push token:', err);
          return;
        }

        if (!token || cancelled) return;

        setExpoPushToken(token);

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
            console.warn('[usePushNotifications] Device token registration failed:', response.status);
          }
        } catch (err) {
          console.warn('[usePushNotifications] Network error registering device token:', err);
        }
      } catch (err) {
        console.warn('[usePushNotifications] Unexpected error:', err);
      }
    }

    registerForPushNotifications();

    return () => {
      cancelled = true;
    };
  }, [authToken]);

  return { expoPushToken };
}
