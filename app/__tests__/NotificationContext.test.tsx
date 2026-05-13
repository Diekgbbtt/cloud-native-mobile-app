/**
 * Unit tests for app/context/NotificationContext.tsx
 *
 * Covers:
 * 1.  Happy path — fetches BFF, sets ws_url, session_token, notifications
 * 2.  useNotifications() — exposes notifications array from context
 * 3.  useNotifications() — exposes latestWsMessage from WebSocket via context
 * 4.  authToken resolution — prefers token (IdToken) over accessToken (Cognito authorizer requires IdToken)
 * 5.  authToken resolution — falls back to token when accessToken is absent
 * 6.  No-op when user is null — no BFF fetch attempted
 * 7.  EXPO_PUBLIC_BFF_LOAD_URL not set — warning logged, no crash
 * 8.  BFF returns non-ok status — warning logged, state not set
 * 9.  BFF fetch throws (network error) — warning logged, no crash
 * 10. hasFetched gate — BFF fetched only once even if authToken reference changes
 * 11. Reset on sign-out — clears ws_url, session_token, notifications; allows re-fetch
 * 12. Empty notifications array from BFF — stored as empty array
 * 13. BFF missing ws_url — wsUrl stays null, WebSocket not created
 */

import React from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { AuthContext } from '../context/AuthContext';
import { NotificationProvider, useNotifications } from '../context/NotificationContext';

// ---------------------------------------------------------------------------
// Mock child hooks so we test NotificationContext in isolation
// ---------------------------------------------------------------------------

// We capture what args NotificationContext passes to useWebSocket so we can
// verify ws_url / session_token values and simulate inbound messages.
let capturedWsArgs: { wsUrl: string | null; sessionToken: string | null } = {
  wsUrl: null,
  sessionToken: null,
};
let mockLatestWsMessage: any = null;
let mockReceivedNotificationListener: ((notification: any) => void) | null = null;
let mockResponseNotificationListener: ((response: any) => void) | null = null;
const mockGetLastNotificationResponseAsync = jest.fn();

jest.mock('../_hooks/useWebSocket', () => ({
  useWebSocket: (wsUrl: string | null, sessionToken: string | null) => {
    capturedWsArgs = { wsUrl, sessionToken };
    return { latestMessage: mockLatestWsMessage };
  },
}));

jest.mock('../_hooks/usePushNotifications', () => ({
  usePushNotifications: jest.fn(),
}));

// ---------------------------------------------------------------------------
// Mock expo-notifications (pulled in transitively via usePushNotifications stub)
// ---------------------------------------------------------------------------

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: 'denied' }),
  requestPermissionsAsync: jest.fn().mockResolvedValue({ status: 'denied' }),
  getExpoPushTokenAsync: jest.fn(),
  addNotificationReceivedListener: jest.fn((listener) => {
    mockReceivedNotificationListener = listener;
    return { remove: jest.fn() };
  }),
  addNotificationResponseReceivedListener: jest.fn((listener) => {
    mockResponseNotificationListener = listener;
    return { remove: jest.fn() };
  }),
  getLastNotificationResponseAsync: (...args: unknown[]) => mockGetLastNotificationResponseAsync(...args),
}));

// ---------------------------------------------------------------------------
// Mock @/constants/apiUrl
// ---------------------------------------------------------------------------

jest.mock('@/constants/apiUrl', () => ({
  getApiBaseUrl: () => 'http://test-api.example.com',
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

process.env.EXPO_PUBLIC_BFF_LOAD_URL = 'http://localhost:4566/bff/load';

function buildBffResponse(overrides: Record<string, unknown> = {}) {
  return {
    ws_url: 'ws://localhost:4567/ws',
    session_token: 'session-token-123',
    notifications: [
      { id: 'n1', type: 'EVENT_PING', reference_id: 'ref-1' },
    ],
    ...overrides,
  };
}

function buildNotificationPayload(overrides: Record<string, unknown> = {}) {
  return {
    type: 'NEWSLETTER',
    reference_id: 'newsletter-123',
    ...overrides,
  };
}

function buildNotificationResponse(overrides: Record<string, unknown> = {}) {
  return {
    notification: {
      request: {
        content: {
          data: buildNotificationPayload(overrides),
        },
      },
    },
  };
}

function mockFetchOk(body: Record<string, unknown> = buildBffResponse()) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({
    ok: true,
    json: async () => body,
  });
}

function mockFetchError(status = 500) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({
    ok: false,
    status,
    json: async () => ({}),
  });
}

function buildAuthValue(userOverrides: Record<string, unknown> | null = {}) {
  const user = userOverrides === null ? null : { token: 'cognito-id-token', ...userOverrides };
  return {
    user,
    isLoading: false,
    signOut: jest.fn(),
    signInWithGoogle: jest.fn(),
    updateUser: jest.fn(),
  };
}

function makeWrapper(authValue: ReturnType<typeof buildAuthValue>) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <AuthContext.Provider value={authValue}>
        <NotificationProvider>{children}</NotificationProvider>
      </AuthContext.Provider>
    );
  };
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
  capturedWsArgs = { wsUrl: null, sessionToken: null };
  mockLatestWsMessage = null;
  mockReceivedNotificationListener = null;
  mockResponseNotificationListener = null;
  mockGetLastNotificationResponseAsync.mockResolvedValue(null);
  global.fetch = jest.fn();
  jest.spyOn(console, 'debug').mockImplementation(() => {});
  process.env.EXPO_PUBLIC_BFF_LOAD_URL = 'http://localhost:4566/bff/load';
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('NotificationContext / NotificationProvider', () => {
  // -------------------------------------------------------------------------
  // 1. Happy path — BFF fetch, ws_url + session_token + notifications set
  // -------------------------------------------------------------------------
  it('fetches the BFF on mount and passes ws_url and session_token to useWebSocket', async () => {
    mockFetchOk();
    const authValue = buildAuthValue();
    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(authValue),
    });

    await act(async () => {});

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(capturedWsArgs.wsUrl).toBe('ws://localhost:4567/ws');
    expect(capturedWsArgs.sessionToken).toBe('session-token-123');
    expect(result.current.notifications).toHaveLength(1);
  });

  // -------------------------------------------------------------------------
  // 2. useNotifications — exposes notifications
  // -------------------------------------------------------------------------
  it('exposes notifications array from the BFF response via useNotifications()', async () => {
    mockFetchOk({
      ws_url: 'ws://localhost:4567/ws',
      session_token: 'session-xyz',
      notifications: [
        { id: 'n1', type: 'EVENT_PING', reference_id: 'ref-1' },
        { id: 'n2', type: 'NEWSLETTER', reference_id: 'ref-2' },
      ],
    });

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    expect(result.current.notifications).toHaveLength(2);
    expect(result.current.notifications[0].id).toBe('n1');
    expect(result.current.notifications[1].type).toBe('NEWSLETTER');
  });

  // -------------------------------------------------------------------------
  // 3. useNotifications — exposes latestWsMessage
  // -------------------------------------------------------------------------
  it('exposes latestWsMessage from useWebSocket via the context', async () => {
    mockFetchOk();
    mockLatestWsMessage = { type: 'EVENT_PING', reference_id: 'ref-99' };

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    expect(result.current.latestWsMessage).toEqual({
      type: 'EVENT_PING',
      reference_id: 'ref-99',
    });
  });

  // -------------------------------------------------------------------------
  // 4. authToken resolution — prefers token (IdToken) over accessToken
  //    The Cognito authorizer requires the IdToken when no OAuth scopes are
  //    defined on the method. Both auth flows set user.token = IdToken.
  // -------------------------------------------------------------------------
  it('uses token (IdToken) as the auth header even when the user object also has accessToken', async () => {
    mockFetchOk();
    const authValue = buildAuthValue({
      token: 'cognito-id-token',
      accessToken: 'cognito-access-token',
    });

    renderHook(() => useNotifications(), {
      wrapper: makeWrapper(authValue),
    });

    await act(async () => {});

    const fetchOptions = (global.fetch as jest.Mock).mock.calls[0][1];
    expect(fetchOptions.headers['Authorization']).toBe('Bearer cognito-id-token');
  });

  // -------------------------------------------------------------------------
  // 5. authToken resolution — falls back to token when accessToken is absent
  // -------------------------------------------------------------------------
  it('falls back to token when accessToken is not present on the user object', async () => {
    mockFetchOk();
    const authValue = buildAuthValue({ token: 'cognito-id-token' });

    renderHook(() => useNotifications(), {
      wrapper: makeWrapper(authValue),
    });

    await act(async () => {});

    const fetchOptions = (global.fetch as jest.Mock).mock.calls[0][1];
    expect(fetchOptions.headers['Authorization']).toBe('Bearer cognito-id-token');
  });

  // -------------------------------------------------------------------------
  // 6. No-op when user is null
  // -------------------------------------------------------------------------
  it('does not fetch the BFF when user is null', async () => {
    const authValue = buildAuthValue(null);

    renderHook(() => useNotifications(), {
      wrapper: makeWrapper(authValue),
    });

    await act(async () => {});

    expect(global.fetch).not.toHaveBeenCalled();
    expect(capturedWsArgs.wsUrl).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 7. EXPO_PUBLIC_BFF_LOAD_URL not set — warning, no crash
  // -------------------------------------------------------------------------
  it('logs a warning and does not crash when EXPO_PUBLIC_BFF_LOAD_URL is not set', async () => {
    delete process.env.EXPO_PUBLIC_BFF_LOAD_URL;

    renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    expect(global.fetch).not.toHaveBeenCalled();
    expect(console.debug).toHaveBeenCalledWith(
      '[NotificationContext] EXPO_PUBLIC_BFF_LOAD_URL is not set',
    );
  });

  // -------------------------------------------------------------------------
  // 8. BFF returns non-ok status — warning logged, state not set
  // -------------------------------------------------------------------------
  it('logs a warning and keeps empty state when the BFF returns a non-ok response', async () => {
    mockFetchError(403);

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    expect(console.debug).toHaveBeenCalledWith(
      '[NotificationContext] BFF load returned non-OK status:',
      403,
    );
    expect(result.current.notifications).toHaveLength(0);
    expect(capturedWsArgs.wsUrl).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 9. BFF fetch throws (network error) — warning logged, no crash
  // -------------------------------------------------------------------------
  it('logs a warning and does not crash when the BFF fetch throws a network error', async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('Network request failed'));

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    expect(console.debug).toHaveBeenCalledWith('[NotificationContext] Failed to load BFF data');
    expect(result.current.notifications).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // 10. hasFetched gate — BFF fetched only once
  // -------------------------------------------------------------------------
  it('calls the BFF endpoint only once even when the component re-renders', async () => {
    mockFetchOk();

    const { rerender } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    // Trigger a re-render
    act(() => {
      rerender({});
    });

    await act(async () => {});

    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  // -------------------------------------------------------------------------
  // 11. Reset on sign-out — clears state and allows re-fetch on re-login
  // -------------------------------------------------------------------------
  it('resets notifications and wsUrl when the user signs out', async () => {
    mockFetchOk();

    // Start with a logged-in user
    const authValueLoggedIn = buildAuthValue({ token: 'cognito-id-token' });
    const authValueLoggedOut = buildAuthValue(null);

    // We need a stateful wrapper to change auth value mid-test
    let currentAuthValue = authValueLoggedIn;

    function StatefulWrapper({ children }: { children: React.ReactNode }) {
      return (
        <AuthContext.Provider value={currentAuthValue}>
          <NotificationProvider>{children}</NotificationProvider>
        </AuthContext.Provider>
      );
    }

    const { result, rerender } = renderHook(() => useNotifications(), {
      wrapper: StatefulWrapper,
    });

    await act(async () => {});

    // Verify logged-in state
    expect(result.current.notifications).toHaveLength(1);

    // Sign out
    act(() => {
      currentAuthValue = authValueLoggedOut;
      rerender({});
    });

    await act(async () => {});

    expect(result.current.notifications).toHaveLength(0);
    expect(capturedWsArgs.wsUrl).toBeNull();
    expect(capturedWsArgs.sessionToken).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 12. Empty notifications from BFF — stored as empty array
  // -------------------------------------------------------------------------
  it('stores an empty notifications array when BFF returns an empty array', async () => {
    mockFetchOk({ ws_url: 'ws://localhost:4567/ws', session_token: 'tok', notifications: [] });

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    expect(result.current.notifications).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // 13. BFF missing ws_url — wsUrl stays null, WebSocket not created
  // -------------------------------------------------------------------------
  it('keeps wsUrl null and passes null to useWebSocket when BFF omits ws_url', async () => {
    mockFetchOk({ session_token: 'tok', notifications: [] });
    // ws_url deliberately omitted from BFF response

    renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    expect(capturedWsArgs.wsUrl).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 14. Foreground newsletter notification — latestNotification is set
  // -------------------------------------------------------------------------
  it('captures a newsletter notification that is received while the app is foregrounded', async () => {
    mockFetchOk();

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    act(() => {
      mockReceivedNotificationListener?.({ request: { content: { data: buildNotificationPayload() } } });
    });

    expect(result.current.latestNotification).toEqual(buildNotificationPayload());
  });

  // -------------------------------------------------------------------------
  // 14b. Received notification with null data — latestNotification not set
  // -------------------------------------------------------------------------
  it('does not set latestNotification when notification data is null', async () => {
    mockFetchOk();

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    act(() => {
      mockReceivedNotificationListener?.({ request: { content: { data: null } } });
    });

    expect(result.current.latestNotification).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 14c. Received notification with array data — latestNotification not set
  // -------------------------------------------------------------------------
  it('does not set latestNotification when notification data is an array', async () => {
    mockFetchOk();

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    act(() => {
      mockReceivedNotificationListener?.({ request: { content: { data: [] } } });
    });

    expect(result.current.latestNotification).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 14d. Response listener with null data — latestNotification not set
  // -------------------------------------------------------------------------
  it('does not set latestNotification when response notification data is null', async () => {
    mockFetchOk();

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    act(() => {
      mockResponseNotificationListener?.({
        notification: { request: { content: { data: null } } },
      });
    });

    expect(result.current.latestNotification).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 14e. getLastNotificationResponseAsync returns non-null — latestNotification is set
  // -------------------------------------------------------------------------
  it('sets latestNotification from getLastNotificationResponseAsync when response is present', async () => {
    mockFetchOk();
    mockGetLastNotificationResponseAsync.mockResolvedValueOnce(
      buildNotificationResponse({ type: 'EVENT_PING', reference_id: 'last-ref' }),
    );

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    expect(result.current.latestNotification).toMatchObject({
      type: 'EVENT_PING',
      reference_id: 'last-ref',
    });
  });

  // -------------------------------------------------------------------------
  // 14f. getLastNotificationResponseAsync returns response with null data — not set
  // -------------------------------------------------------------------------
  it('does not set latestNotification when getLastNotificationResponseAsync data is null', async () => {
    mockFetchOk();
    mockGetLastNotificationResponseAsync.mockResolvedValueOnce({
      notification: { request: { content: { data: null } } },
    });

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    expect(result.current.latestNotification).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 15. Notification tap / launch response — latestNotification is set and clearable
  // -------------------------------------------------------------------------
  it('captures the last newsletter notification response and clears it on demand', async () => {
    mockFetchOk();

    const { result } = renderHook(() => useNotifications(), {
      wrapper: makeWrapper(buildAuthValue()),
    });

    await act(async () => {});

    act(() => {
      mockResponseNotificationListener?.(buildNotificationResponse({ reference_id: 'newsletter-456' }));
    });

    expect(result.current.latestNotification).toEqual(
      buildNotificationPayload({ reference_id: 'newsletter-456' }),
    );

    act(() => {
      result.current.clearLatestNotification();
    });

    expect(result.current.latestNotification).toBeNull();
  });
});
