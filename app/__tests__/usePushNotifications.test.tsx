/**
 * Unit tests for app/hooks/usePushNotifications.ts
 *
 * Covers:
 * 1.  Happy path — requests permissions, gets token, POSTs to /user/device-token
 * 2.  POST body shape — expo_token and platform fields correct
 * 3.  Authorization header — Bearer token sent with request
 * 4.  Permission already granted — skips requestPermissionsAsync
 * 5.  Permission denied (getPermissionsAsync) — no token fetch, no POST
 * 6.  Permission denied after request — no token fetch, no POST
 * 7.  No-op when authToken is null
 * 8.  getExpoPushTokenAsync throws (simulator) — no POST, no crash
 * 9.  Empty/null token from getExpoPushTokenAsync — no POST
 * 10. Network error on POST — warning logged, no crash
 * 11. Non-ok POST response — warning logged, no crash
 * 12. Cancelled on unmount before token arrives — no state update
 */

import { renderHook, act } from '@testing-library/react-native';
import { usePushNotifications } from '../_hooks/usePushNotifications';

// ---------------------------------------------------------------------------
// Mock expo-notifications
// ---------------------------------------------------------------------------

const mockGetPermissionsAsync = jest.fn();
const mockRequestPermissionsAsync = jest.fn();
const mockGetExpoPushTokenAsync = jest.fn();

const mockSetNotificationHandler = jest.fn();

jest.mock('expo-notifications', () => ({
  setNotificationHandler: (...args: unknown[]) => mockSetNotificationHandler(...args),
  getPermissionsAsync: (...args: unknown[]) => mockGetPermissionsAsync(...args),
  requestPermissionsAsync: (...args: unknown[]) => mockRequestPermissionsAsync(...args),
  getExpoPushTokenAsync: (...args: unknown[]) => mockGetExpoPushTokenAsync(...args),
}));

// ---------------------------------------------------------------------------
// Mock constants/apiUrl
// ---------------------------------------------------------------------------

jest.mock('@/constants/apiUrl', () => ({
  getApiBaseUrl: () => 'http://test-api.example.com',
}));

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn();
  jest.spyOn(console, 'debug').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});

  // Default: permission already granted, token available
  mockGetPermissionsAsync.mockResolvedValue({ status: 'granted' });
  mockGetExpoPushTokenAsync.mockResolvedValue({ data: 'ExponentPushToken[abc123]' });
  (global.fetch as jest.Mock).mockResolvedValue({ ok: true });
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('usePushNotifications', () => {
  // -------------------------------------------------------------------------
  // 1. Happy path — full registration flow completes
  // -------------------------------------------------------------------------
  it('requests permissions, gets the push token, and POSTs to /user/device-token', async () => {
    const { result } = renderHook(() => usePushNotifications('cognito-access-token'));

    // Allow all async work to settle
    await act(async () => {});

    expect(mockGetPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(mockGetExpoPushTokenAsync).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(result.current.expoPushToken).toBe('ExponentPushToken[abc123]');
  });

  // -------------------------------------------------------------------------
  // 2. POST body shape
  // -------------------------------------------------------------------------
  it('posts expo_token and platform in the request body', async () => {
    renderHook(() => usePushNotifications('my-token'));

    await act(async () => {});

    const [url, options] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('http://test-api.example.com/user/device-token');
    expect(options.method).toBe('POST');

    const body = JSON.parse(options.body);
    expect(body.expo_token).toBe('ExponentPushToken[abc123]');
    expect(['ios', 'android']).toContain(body.platform);
  });

  // -------------------------------------------------------------------------
  // 3. Authorization header
  // -------------------------------------------------------------------------
  it('sends the Authorization Bearer header with the request', async () => {
    renderHook(() => usePushNotifications('my-access-token'));

    await act(async () => {});

    const options = (global.fetch as jest.Mock).mock.calls[0][1];
    expect(options.headers['Authorization']).toBe('Bearer my-access-token');
  });

  // -------------------------------------------------------------------------
  // 4. Permission already granted — skips requestPermissionsAsync
  // -------------------------------------------------------------------------
  it('does not call requestPermissionsAsync when permissions are already granted', async () => {
    mockGetPermissionsAsync.mockResolvedValue({ status: 'granted' });

    renderHook(() => usePushNotifications('token'));

    await act(async () => {});

    expect(mockRequestPermissionsAsync).not.toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  // -------------------------------------------------------------------------
  // 5. Permission denied at getPermissionsAsync — no POST
  // -------------------------------------------------------------------------
  it('does not POST when initial permission check shows denied and requestPermissionsAsync also denies', async () => {
    mockGetPermissionsAsync.mockResolvedValue({ status: 'undetermined' });
    mockRequestPermissionsAsync.mockResolvedValue({ status: 'denied' });

    renderHook(() => usePushNotifications('token'));

    await act(async () => {});

    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockGetExpoPushTokenAsync).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // 6. Permission denied after explicit request — no POST
  // -------------------------------------------------------------------------
  it('does not POST when the user denies permissions on the request prompt', async () => {
    mockGetPermissionsAsync.mockResolvedValue({ status: 'undetermined' });
    mockRequestPermissionsAsync.mockResolvedValue({ status: 'denied' });

    const { result } = renderHook(() => usePushNotifications('token'));

    await act(async () => {});

    expect(result.current.expoPushToken).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // 7. No-op when authToken is null
  // -------------------------------------------------------------------------
  it('does not call any notification API when authToken is null', async () => {
    const { result } = renderHook(() => usePushNotifications(null));

    await act(async () => {});

    expect(mockGetPermissionsAsync).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(result.current.expoPushToken).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 8. getExpoPushTokenAsync throws (simulator) — no POST, no crash
  // -------------------------------------------------------------------------
  it('does not POST and does not crash when getExpoPushTokenAsync throws (simulator)', async () => {
    mockGetExpoPushTokenAsync.mockRejectedValue(
      new Error('No projectId found. Please use expo-modules to get a push token.'),
    );

    const { result } = renderHook(() => usePushNotifications('token'));

    await act(async () => {});

    expect(global.fetch).not.toHaveBeenCalled();
    expect(result.current.expoPushToken).toBeNull();
    expect(console.debug).toHaveBeenCalledWith(
      '[usePushNotifications] Could not get push token:',
      'No projectId found. Please use expo-modules to get a push token.',
    );
  });

  // -------------------------------------------------------------------------
  // 9. Empty token from getExpoPushTokenAsync — no POST
  // -------------------------------------------------------------------------
  it('does not POST when getExpoPushTokenAsync returns an empty token', async () => {
    mockGetExpoPushTokenAsync.mockResolvedValue({ data: '' });

    const { result } = renderHook(() => usePushNotifications('token'));

    await act(async () => {});

    expect(global.fetch).not.toHaveBeenCalled();
    expect(result.current.expoPushToken).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 10. Network error on POST — warning logged, no crash
  // -------------------------------------------------------------------------
  it('logs a warning and does not crash when the POST request throws a network error', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error('Network request failed'));

    const { result } = renderHook(() => usePushNotifications('token'));

    await act(async () => {});

    // Token was still set before the POST (set before fetch call in implementation)
    expect(result.current.expoPushToken).toBe('ExponentPushToken[abc123]');
    expect(console.debug).toHaveBeenCalledWith(
      '[usePushNotifications] Network error registering device token:',
      'Network request failed',
    );
  });

  // -------------------------------------------------------------------------
  // 11. Non-ok POST response — warning logged, no crash
  // -------------------------------------------------------------------------
  it('logs a warning when the backend returns a non-ok response', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 500 });

    renderHook(() => usePushNotifications('token'));

    await act(async () => {});

    expect(console.debug).toHaveBeenCalledWith(
      '[usePushNotifications] Device token registration failed:',
      500,
    );
  });

  // -------------------------------------------------------------------------
  // 12. Cancelled on unmount — cleanup flag prevents state update
  // -------------------------------------------------------------------------
  it('does not update state after unmount (cancelled flag)', async () => {
    // Delay both token fetch and POST to simulate slow network
    let resolveToken!: (value: { data: string }) => void;
    mockGetExpoPushTokenAsync.mockReturnValue(
      new Promise<{ data: string }>((resolve) => { resolveToken = resolve; }),
    );

    const { result, unmount } = renderHook(() => usePushNotifications('token'));

    // Unmount before async work completes
    unmount();

    // Now resolve the deferred promises
    await act(async () => {
      resolveToken({ data: 'ExponentPushToken[xyz]' });
      // Flush remaining microtasks
      await Promise.resolve();
    });

    // expoPushToken should remain null because `cancelled` was set before
    // setExpoPushToken could be called. (The hook checks `if (!token || cancelled) return`.)
    expect(result.current.expoPushToken).toBeNull();
  });
});
