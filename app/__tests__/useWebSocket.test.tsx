/**
 * Unit tests for app/hooks/useWebSocket.ts
 *
 * Covers:
 * 1.  Happy path — creates WebSocket with token in URL query param
 * 2.  Token encoding — special chars in session token are percent-encoded
 * 3.  No auth message on open — $connect handles auth via query param
 * 4.  Inbound message — parsed JSON sets latestMessage
 * 5.  Non-JSON message — swallowed without crash, latestMessage unchanged
 * 6.  No-op when wsUrl is null
 * 7.  No-op when sessionToken is null
 * 8.  No-op when both are null
 * 9.  Cleanup on unmount — socket closed and handlers nulled
 * 10. Reconnect on prop change — new socket opened, old one closed
 * 11. Socket error — warning logged, no crash
 */

import { renderHook, act } from '@testing-library/react-native';
import { useWebSocket } from '../_hooks/useWebSocket';

// ---------------------------------------------------------------------------
// Mock WebSocket global
// ---------------------------------------------------------------------------

interface MockSocket {
  url: string;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  onclose: (() => void) | null;
  send: jest.Mock;
  close: jest.Mock;
}

let mockSockets: MockSocket[] = [];

class FakeWebSocket implements MockSocket {
  url: string;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: (() => void) | null = null;
  send = jest.fn();
  close = jest.fn();

  constructor(url: string) {
    this.url = url;
    mockSockets.push(this);
  }
}

beforeEach(() => {
  mockSockets = [];
  (global as any).WebSocket = FakeWebSocket;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.useFakeTimers();
});

afterEach(() => {
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
  delete (global as any).WebSocket;
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function simulateOpen(socket: MockSocket) {
  act(() => {
    socket.onopen?.(new Event('open'));
  });
}

function simulateMessage(socket: MockSocket, data: unknown) {
  act(() => {
    socket.onmessage?.({ data: JSON.stringify(data) } as MessageEvent);
  });
}

function simulateRawMessage(socket: MockSocket, data: string) {
  act(() => {
    socket.onmessage?.({ data } as MessageEvent);
  });
}

function simulateError(socket: MockSocket) {
  act(() => {
    socket.onerror?.(new Event('error'));
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useWebSocket', () => {
  // -------------------------------------------------------------------------
  // 1. Happy path — token appended as query param
  // -------------------------------------------------------------------------
  it('creates a WebSocket with the session token as a URL query parameter', () => {
    renderHook(() => useWebSocket('ws://localhost:4510/ws', 'session-abc'));

    expect(mockSockets).toHaveLength(1);
    expect(mockSockets[0].url).toBe('ws://localhost:4510/ws?token=session-abc');
  });

  // -------------------------------------------------------------------------
  // 2. Token encoding — special characters are percent-encoded
  // -------------------------------------------------------------------------
  it('percent-encodes special characters in the session token', () => {
    renderHook(() => useWebSocket('ws://localhost:4510/ws', 'tok/en+abc='));

    expect(mockSockets).toHaveLength(1);
    expect(mockSockets[0].url).toBe(
      `ws://localhost:4510/ws?token=${encodeURIComponent('tok/en+abc=')}`,
    );
  });

  // -------------------------------------------------------------------------
  // 3. No auth message sent on open — $connect already handled auth
  // -------------------------------------------------------------------------
  it('does not send any message when the socket opens', () => {
    renderHook(() => useWebSocket('ws://localhost:4510/ws', 'session-abc'));

    const socket = mockSockets[0];
    simulateOpen(socket);

    expect(socket.send).not.toHaveBeenCalled();
  });

  it('sends a heartbeat frame every 15 minutes after the socket opens', () => {
    renderHook(() => useWebSocket('ws://localhost:4510/ws', 'session-abc'));

    const socket = mockSockets[0];
    simulateOpen(socket);

    act(() => {
      jest.advanceTimersByTime(15 * 60 * 1000);
    });

    expect(socket.send).toHaveBeenCalledWith(JSON.stringify({ action: 'heartbeat' }));
  });

  // -------------------------------------------------------------------------
  // 4. Inbound JSON message sets latestMessage
  // -------------------------------------------------------------------------
  it('parses inbound JSON and exposes it as latestMessage', () => {
    const { result } = renderHook(() =>
      useWebSocket('ws://localhost:4510/ws', 'session-abc'),
    );

    const socket = mockSockets[0];
    simulateOpen(socket);

    const incoming = { type: 'EVENT_PING', reference_id: 'ref-1' };
    simulateMessage(socket, incoming);

    expect(result.current.latestMessage).toEqual(incoming);
  });

  // -------------------------------------------------------------------------
  // 5. Non-JSON message — swallowed, latestMessage stays null
  // -------------------------------------------------------------------------
  it('silently ignores non-JSON messages without crashing', () => {
    const { result } = renderHook(() =>
      useWebSocket('ws://localhost:4510/ws', 'session-abc'),
    );

    const socket = mockSockets[0];
    simulateOpen(socket);
    simulateRawMessage(socket, 'not-valid-json{{');

    expect(result.current.latestMessage).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(
      '[useWebSocket] Received non-JSON message:',
      'not-valid-json{{',
    );
  });

  // -------------------------------------------------------------------------
  // 6. No-op when wsUrl is null
  // -------------------------------------------------------------------------
  it('does not create a WebSocket when wsUrl is null', () => {
    renderHook(() => useWebSocket(null, 'session-abc'));

    expect(mockSockets).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // 7. No-op when sessionToken is null
  // -------------------------------------------------------------------------
  it('does not create a WebSocket when sessionToken is null', () => {
    renderHook(() => useWebSocket('ws://localhost:4510/ws', null));

    expect(mockSockets).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // 8. No-op when both params are null
  // -------------------------------------------------------------------------
  it('does not create a WebSocket when both wsUrl and sessionToken are null', () => {
    const { result } = renderHook(() => useWebSocket(null, null));

    expect(mockSockets).toHaveLength(0);
    expect(result.current.latestMessage).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 9. Cleanup on unmount — socket closed and handlers nulled
  // -------------------------------------------------------------------------
  it('closes the socket and nulls all handlers when the component unmounts', () => {
    const { unmount } = renderHook(() =>
      useWebSocket('ws://localhost:4510/ws', 'session-abc'),
    );

    const socket = mockSockets[0];
    simulateOpen(socket);

    unmount();

    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.onopen).toBeNull();
    expect(socket.onmessage).toBeNull();
    expect(socket.onerror).toBeNull();
    expect(socket.onclose).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 10. Reconnect on prop change — new socket opened, old one closed
  // -------------------------------------------------------------------------
  it('closes the old socket and opens a new one when wsUrl changes', () => {
    const { rerender } = renderHook(
      ({ url, token }: { url: string; token: string }) =>
        useWebSocket(url, token),
      { initialProps: { url: 'ws://localhost:4510/ws', token: 'session-abc' } },
    );

    expect(mockSockets).toHaveLength(1);
    const firstSocket = mockSockets[0];

    act(() => {
      rerender({ url: 'ws://localhost:4510/ws', token: 'session-xyz' });
    });

    expect(firstSocket.close).toHaveBeenCalledTimes(1);
    expect(mockSockets).toHaveLength(2);
    expect(mockSockets[1].url).toBe('ws://localhost:4510/ws?token=session-xyz');
  });

  // -------------------------------------------------------------------------
  // 11. Socket error — warning logged, no crash
  // -------------------------------------------------------------------------
  it('logs a warning on socket error without crashing', () => {
    renderHook(() => useWebSocket('ws://localhost:4510/ws', 'session-abc'));

    const socket = mockSockets[0];
    simulateOpen(socket);
    simulateError(socket);

    expect(console.warn).toHaveBeenCalledWith(
      '[useWebSocket] WebSocket error:',
      expect.any(Event),
    );
  });
});
