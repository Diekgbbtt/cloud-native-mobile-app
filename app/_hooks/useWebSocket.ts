import { useEffect, useRef, useState, useCallback } from 'react';

export interface WsMessage {
  type: 'EVENT_PING' | 'DAILY_POST' | 'NEWSLETTER' | string;
  reference_id: string;
  [key: string]: unknown;
}

const HEARTBEAT_INTERVAL_MS = 15 * 60 * 1000;

/**
 * Connects to wsUrl with the session_token appended as a query parameter
 * (?token=...) so that the API Gateway $connect route can validate it during
 * the HTTP handshake. Exposes the latest inbound JSON message as `latestMessage`.
 *
 * If wsUrl or sessionToken are null/undefined the hook is a no-op.
 * The socket is closed and cleaned up when the component unmounts or when
 * wsUrl/sessionToken change.
 */
export function useWebSocket(wsUrl: string | null, sessionToken: string | null) {
  const [latestMessage, setLatestMessage] = useState<WsMessage | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearHeartbeat = useCallback(() => {
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
  }, []);

  const connect = useCallback(() => {
    if (!wsUrl || !sessionToken) return;

    // The $connect route fires during the HTTP handshake, before any messages
    // are sent, so the session token must be in the URL query string — not the
    // message body.
    const urlWithToken = `${wsUrl}?token=${encodeURIComponent(sessionToken)}`;
    const socket = new WebSocket(urlWithToken);
    socketRef.current = socket;

    socket.onopen = () => {
      // Connection is already authenticated by $connect via the query param.
      clearHeartbeat();
      heartbeatRef.current = setInterval(() => {
        socket.send(JSON.stringify({ action: 'heartbeat' }));
      }, HEARTBEAT_INTERVAL_MS);
    };

    socket.onmessage = (event) => {
      try {
        const parsed: WsMessage = JSON.parse(event.data as string);
        setLatestMessage(parsed);
      } catch {
        console.warn('[useWebSocket] Received non-JSON message:', event.data);
      }
    };

    socket.onerror = (event) => {
      console.warn('[useWebSocket] WebSocket error:', event);
    };

    socket.onclose = () => {
      clearHeartbeat();
      // Socket closed — intentional or server-side; no auto-reconnect for simplicity
    };
  }, [clearHeartbeat, sessionToken, wsUrl]);

  useEffect(() => {
    connect();

    return () => {
      clearHeartbeat();
      if (socketRef.current) {
        socketRef.current.onopen = null;
        socketRef.current.onmessage = null;
        socketRef.current.onerror = null;
        socketRef.current.onclose = null;
        socketRef.current.close();
        socketRef.current = null;
      }
    };
  }, [clearHeartbeat, connect]);

  return { latestMessage };
}

export default useWebSocket;
