import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useAuth } from '@/app/context/AuthContext';
import { useWebSocket, WsMessage } from '@/app/hooks/useWebSocket';
import { usePushNotifications } from '@/app/hooks/usePushNotifications';

// ==========================================
// Types
// ==========================================

export interface Notification {
  id?: string;
  type?: string;
  reference_id?: string;
  [key: string]: unknown;
}

interface NotificationContextValue {
  notifications: Notification[];
  latestWsMessage: WsMessage | null;
  latestNotification: Notification | null;
  clearLatestMessage: () => void;
  clearLatestNotification: () => void;
}

// ==========================================
// Context
// ==========================================

const NotificationContext = createContext<NotificationContextValue>({
  notifications: [],
  latestWsMessage: null,
  latestNotification: null,
  clearLatestMessage: () => {},
  clearLatestNotification: () => {},
});

export function useNotifications() {
  return useContext(NotificationContext);
}

// ==========================================
// Helpers
// ==========================================

/**
 * Replaces 'localhost' with '10.0.2.2' on Android emulators so that WebSocket
 * and HTTP connections can reach the host machine — same pattern as AuthContext.
 */
function fixLocalhostUrl(url: string): string {
  return Platform.OS === 'android' ? url.replace('localhost', '10.0.2.2') : url;
}

function extractNotificationData(
  notification:
    | Notifications.Notification
    | Notifications.NotificationResponse,
): Notification | null {
  const data = 'notification' in notification
    ? notification.notification.request.content.data
    : notification.request.content.data;

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }

  return data as Notification;
}

// ==========================================
// Provider
// ==========================================

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();

  // BFF load state
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [latestNotification, setLatestNotification] = useState<Notification | null>(null);
  const [hasFetched, setHasFetched] = useState(false);

  // Both auth flows set user.token = IdToken, which is what the Cognito authorizer
  // requires (no OAuth scopes are defined on the method). user.accessToken is the
  // Cognito AccessToken set only by Google sign-in — it is not accepted by the authorizer.
  const authToken: string | null = user?.token ?? user?.accessToken ?? null;

  // ---- 1. Fetch BFF load endpoint when authenticated ----
  useEffect(() => {
    if (!authToken || hasFetched) return;

    let cancelled = false;

    async function loadBff() {
      try {
        const rawUrl = process.env.EXPO_PUBLIC_BFF_LOAD_URL ?? '';
        if (!rawUrl) {
          console.debug('[NotificationContext] EXPO_PUBLIC_BFF_LOAD_URL is not set');
          setHasFetched(true);
          return;
        }
        const bffUrl = fixLocalhostUrl(rawUrl);

        const response = await fetch(bffUrl, {
          headers: { Authorization: `Bearer ${authToken}` },
        });

        if (!response.ok) {
          console.debug('[NotificationContext] BFF load returned non-OK status:', response.status);
          if (!cancelled) setHasFetched(true);
          return;
        }

        const data = await response.json();

        if (cancelled) return;

        const resolvedWsUrl = data.ws_url
          ? fixLocalhostUrl(String(data.ws_url))
          : null;

        setWsUrl(resolvedWsUrl);
        setSessionToken(data.session_token ?? null);
        setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
      } catch (err) {
        console.debug('[NotificationContext] Failed to load BFF data');
      } finally {
        if (!cancelled) setHasFetched(true);
      }
    }

    loadBff();
    return () => { cancelled = true; };
  }, [authToken, hasFetched]);

  // Reset fetch gate when the user logs out
  useEffect(() => {
    if (!user) {
      setHasFetched(false);
      setWsUrl(null);
      setSessionToken(null);
      setNotifications([]);
      setLatestNotification(null);
    }
  }, [user]);

  useEffect(() => {
    if (!authToken) {
      setLatestNotification(null);
      return;
    }

    let cancelled = false;
    const receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      if (cancelled) {
        return;
      }

      const payload = extractNotificationData(notification);
      if (payload) {
        setLatestNotification(payload);
      }
    });

    const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
      if (cancelled) {
        return;
      }

      const payload = extractNotificationData(response);
      if (payload) {
        setLatestNotification(payload);
      }
    });

    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (cancelled || !response) {
        return;
      }

      const payload = extractNotificationData(response);
      if (payload) {
        setLatestNotification(payload);
      }
    });

    return () => {
      cancelled = true;
      receivedSubscription.remove();
      responseSubscription.remove();
    };
  }, [authToken]);

  // ---- 2. WebSocket (authenticates with session_token on open) ----
  const { latestMessage } = useWebSocket(wsUrl, sessionToken);
  const [displayedMessage, setDisplayedMessage] = useState<WsMessage | null>(null);

  useEffect(() => {
    if (latestMessage) setDisplayedMessage(latestMessage);
  }, [latestMessage]);

  const clearLatestMessage = useCallback(() => setDisplayedMessage(null), []);
  const clearLatestNotification = useCallback(() => setLatestNotification(null), []);

  // ---- 3. Push notifications ----
  usePushNotifications(authToken);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        latestWsMessage: displayedMessage,
        latestNotification,
        clearLatestMessage,
        clearLatestNotification,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export default NotificationProvider;
