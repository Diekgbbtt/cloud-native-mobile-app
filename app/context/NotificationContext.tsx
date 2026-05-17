import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { Platform } from 'react-native';
import { Notifications, isNotificationsAvailable } from '@/app/utils/safeNotifications';
import { useAuth } from '@/app/context/AuthContext';
import { useWebSocket, WsMessage } from '@/app/_hooks/useWebSocket';
import { usePushNotifications } from '@/app/_hooks/usePushNotifications';

// ==========================================
// Types
// ==========================================

export interface Notification {
  id?: string;
  type?: string;
  reference_id?: string;
  is_read?: boolean;
  [key: string]: unknown;
}

interface NotificationContextValue {
  notifications: Notification[];
  latestWsMessage: WsMessage | null;
  latestNotification: Notification | null;
  clearLatestMessage: () => void;
  clearLatestNotification: () => void;
  unreadCount: number;
  resetUnreadCount: () => void;
}

// ==========================================
// Constants
// ==========================================

const BADGE_TYPES = new Set(['FRIEND_REQUEST', 'EVENT_PING']);

// ==========================================
// Context
// ==========================================

const NotificationContext = createContext<NotificationContextValue>({
  notifications: [],
  latestWsMessage: null,
  latestNotification: null,
  clearLatestMessage: () => {},
  clearLatestNotification: () => {},
  unreadCount: 0,
  resetUnreadCount: () => {},
});

export function useNotifications() {
  return useContext(NotificationContext);
}

// ==========================================
// Helpers
// ==========================================

function fixLocalhostUrl(url: string): string {
  return Platform.OS === 'android' ? url.replace('localhost', '10.0.2.2') : url;
}

function extractNotificationData(notification: any): Notification | null {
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

  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [latestNotification, setLatestNotification] = useState<Notification | null>(null);
  const [hasFetched, setHasFetched] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const authToken: string | null = user?.token ?? user?.accessToken ?? null;

  // ---- 1. BFF load on auth ----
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

        const resolvedWsUrl = data.ws_url ? fixLocalhostUrl(String(data.ws_url)) : null;
        setWsUrl(resolvedWsUrl);
        setSessionToken(data.session_token ?? null);

        const loaded: Notification[] = Array.isArray(data.notifications) ? data.notifications : [];
        setNotifications(loaded);

        // Initialise badge from persisted is_read flags
        const initialUnread = loaded.filter(
          n => BADGE_TYPES.has(n.type ?? '') && n.is_read !== true
        ).length;
        setUnreadCount(initialUnread);
      } catch (err) {
        console.debug('[NotificationContext] Failed to load BFF data');
      } finally {
        if (!cancelled) setHasFetched(true);
      }
    }

    loadBff();
    return () => { cancelled = true; };
  }, [authToken, hasFetched]);

  // Reset on logout
  useEffect(() => {
    if (!user) {
      setHasFetched(false);
      setWsUrl(null);
      setSessionToken(null);
      setNotifications([]);
      setLatestNotification(null);
      setUnreadCount(0);
    }
  }, [user]);

  // ---- 2. Push notification listeners ----
  useEffect(() => {
    if (!authToken || !isNotificationsAvailable) {
      setLatestNotification(null);
      return;
    }

    let cancelled = false;

    const receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      if (cancelled) return;
      const payload = extractNotificationData(notification);
      if (payload) setLatestNotification(payload);
    });

    const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
      if (cancelled) return;
      const payload = extractNotificationData(response);
      if (payload) setLatestNotification(payload);
    });

    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (cancelled || !response) return;
      const payload = extractNotificationData(response);
      if (payload) setLatestNotification(payload);
    });

    return () => {
      cancelled = true;
      receivedSubscription.remove();
      responseSubscription.remove();
    };
  }, [authToken]);

  // ---- 3. WebSocket ----
  const { latestMessage } = useWebSocket(wsUrl, sessionToken);
  const [displayedMessage, setDisplayedMessage] = useState<WsMessage | null>(null);

  useEffect(() => {
    if (!latestMessage) return;
    setDisplayedMessage(latestMessage);
    // Increment badge for actionable WS messages
    if (BADGE_TYPES.has(latestMessage.type ?? '')) {
      setUnreadCount(prev => prev + 1);
    }
  }, [latestMessage]);

  const clearLatestMessage = useCallback(() => setDisplayedMessage(null), []);
  const clearLatestNotification = useCallback(() => setLatestNotification(null), []);
  const resetUnreadCount = useCallback(() => setUnreadCount(0), []);

  // ---- 4. Push notifications registration ----
  usePushNotifications(authToken);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        latestWsMessage: displayedMessage,
        latestNotification,
        clearLatestMessage,
        clearLatestNotification,
        unreadCount,
        resetUnreadCount,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export default NotificationProvider;
