import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { Platform } from 'react-native';
import { useAuth } from '@/context/AuthContext';
import { useWebSocket, WsMessage } from '@/hooks/useWebSocket';
import { usePushNotifications } from '@/hooks/usePushNotifications';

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
  clearLatestMessage: () => void;
}

// ==========================================
// Context
// ==========================================

const NotificationContext = createContext<NotificationContextValue>({
  notifications: [],
  latestWsMessage: null,
  clearLatestMessage: () => {},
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

// ==========================================
// Provider
// ==========================================

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();

  // BFF load state
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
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
    }
  }, [user]);

  // ---- 2. WebSocket (authenticates with session_token on open) ----
  const { latestMessage } = useWebSocket(wsUrl, sessionToken);
  const [displayedMessage, setDisplayedMessage] = useState<WsMessage | null>(null);

  useEffect(() => {
    if (latestMessage) setDisplayedMessage(latestMessage);
  }, [latestMessage]);

  const clearLatestMessage = useCallback(() => setDisplayedMessage(null), []);

  // ---- 3. Push notifications ----
  usePushNotifications(authToken);

  return (
    <NotificationContext.Provider value={{ notifications, latestWsMessage: displayedMessage, clearLatestMessage }}>
      {children}
    </NotificationContext.Provider>
  );
}
