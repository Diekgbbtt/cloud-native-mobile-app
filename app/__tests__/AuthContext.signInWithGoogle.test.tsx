/**
 * Unit tests for AuthContext.signInWithGoogle — native build context
 * (appOwnership === 'standalone', i.e. isExpoGo === false)
 *
 * Covers:
 * 1.  Happy path — calls GoogleSignin.hasPlayServices + signIn,
 *     POSTs to /auth/google with location, returns { success: true }
 * 2.  Fetch body shape — idToken + location_lat + location_lon all present
 * 3.  Missing idToken — throws error and shows alert
 * 4.  User cancellation (SIGN_IN_CANCELLED) — no alert shown
 * 5.  User cancellation (ERR_CANCELED) — no alert shown
 * 6.  Lambda error response (!response.ok) — shows alert with error field
 * 7.  Lambda error response — missing error field falls back to default message
 * 8.  Location granted — fetch body includes actual coords
 * 9.  Location permission denied — fetch body defaults to 0, 0
 * 10. Location getCurrentPositionAsync throws — fetch body defaults to 0, 0
 * 11. Enriched user state — all Lambda response fields stored on user object
 */

import React from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { Alert } from 'react-native';

// ---------------------------------------------------------------------------
// Imports — after mocks so they pick up the mocked modules
// ---------------------------------------------------------------------------

import { GoogleSignin } from '@react-native-google-signin/google-signin';
import * as Location from 'expo-location';
import { AuthProvider, useAuth } from '../context/AuthContext';

// ---------------------------------------------------------------------------
// Module mocks — appOwnership set to 'standalone' (native build, isExpoGo = false)
// ---------------------------------------------------------------------------

jest.mock('react-native-get-random-values', () => {});

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: 'standalone' },
  AppOwnership: { Expo: 'expo', Guest: 'guest', Standalone: 'standalone' },
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn().mockResolvedValue(true),
    signIn: jest.fn(),
  },
}));

jest.mock('@aws-sdk/client-cognito-identity-provider', () => ({
  CognitoIdentityProviderClient: jest.fn().mockImplementation(() => ({
    send: jest.fn(),
  })),
  InitiateAuthCommand: jest.fn(),
  SignUpCommand: jest.fn(),
  AdminConfirmSignUpCommand: jest.fn(),
}));

jest.mock('expo-location', () => ({
  hasServicesEnabledAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}));

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://test-api.example.com';

const mockGoogleSignIn = GoogleSignin.signIn as jest.Mock;
const mockHasPlayServices = GoogleSignin.hasPlayServices as jest.Mock;
const mockHasServicesEnabled = Location.hasServicesEnabledAsync as jest.Mock;
const mockRequestForegroundPermissions = Location.requestForegroundPermissionsAsync as jest.Mock;
const mockGetCurrentPosition = Location.getCurrentPositionAsync as jest.Mock;

function wrapper({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

function buildSuccessfulGoogleResponse(idToken = 'google-id-token-abc') {
  return { data: { idToken, user: { email: 'user@gmail.com' } } };
}

/**
 * Matches the Lambda response shape from the implementation spec.
 * PascalCase for Cognito token fields; snake_case for user profile fields.
 */
function buildLambdaSuccessResponse(overrides: Record<string, unknown> = {}) {
  const body = {
    AccessToken: 'cognito-access-token',
    IdToken: 'cognito-id-token',
    RefreshToken: 'cognito-refresh-token',
    ExpiresIn: 3600,
    TokenType: 'Bearer',
    user_id: 'user-123',
    email: 'user@gmail.com',
    first_name: 'Jane',
    last_name: 'Doe',
    profile_picture_url: 'https://example.com/avatar.png',
    ...overrides,
  };
  return {
    ok: true,
    text: async () => JSON.stringify(body),
    json: async () => body,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('signInWithGoogle — native build (appOwnership: standalone)', () => {
  let mockAlertAlert: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockHasPlayServices.mockResolvedValue(true);
    mockHasServicesEnabled.mockResolvedValue(true);
    mockAlertAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    global.fetch = jest.fn();

    // Default location setup: permission denied → location_lat/lon default to
    // 0, 0. Tests that need specific coordinates override this with their own
    // mockResolvedValueOnce call, which is consumed first from the queue.
    mockRequestForegroundPermissions.mockResolvedValue({ status: 'denied' });
  });

  afterEach(() => {
    mockAlertAlert.mockRestore();
  });

  // -------------------------------------------------------------------------
  // 1. Happy path
  // -------------------------------------------------------------------------
  it('calls GoogleSignin.hasPlayServices and GoogleSignin.signIn on a native build', async () => {
    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse());
    (global.fetch as jest.Mock).mockResolvedValueOnce(buildLambdaSuccessResponse());

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signInWithGoogle();
    });

    expect(mockHasPlayServices).toHaveBeenCalledTimes(1);
    expect(mockGoogleSignIn).toHaveBeenCalledTimes(1);
    expect(returnValue).toEqual({ success: true, is_new_user: false });
    expect(mockAlertAlert).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // 2. Fetch body shape — idToken + location coords both present
  // -------------------------------------------------------------------------
  it('posts idToken and location_lat/location_lon to /auth/google', async () => {
    mockHasServicesEnabled.mockResolvedValueOnce(true);
    // Override the default (denied) with granted + specific coords.
    mockRequestForegroundPermissions.mockResolvedValueOnce({ status: 'granted' });
    mockGetCurrentPosition.mockResolvedValueOnce({ coords: { latitude: 51.5, longitude: -0.1 } });

    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse('google-id-token-abc'));
    (global.fetch as jest.Mock).mockResolvedValueOnce(buildLambdaSuccessResponse());

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'http://test-api.example.com/auth/google',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken: 'google-id-token-abc',
          location_lat: 51.5,
          location_lon: -0.1,
        }),
      }),
    );
  });

  // -------------------------------------------------------------------------
  // 3. Missing idToken from Google
  // -------------------------------------------------------------------------
  it('shows error alert when idToken is missing from Google sign-in result', async () => {
    mockGoogleSignIn.mockResolvedValueOnce({ data: { idToken: null, user: {} } });

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signInWithGoogle();
    });

    expect(returnValue).toEqual({ success: false });
    expect(mockAlertAlert).toHaveBeenCalledWith(
      'Google Sign-In Failed',
      'No ID token received from Google',
    );
  });

  // -------------------------------------------------------------------------
  // 4. User cancellation via SIGN_IN_CANCELLED — no alert
  // -------------------------------------------------------------------------
  it('does NOT show alert on user cancellation with SIGN_IN_CANCELLED error code', async () => {
    const cancellationError: any = new Error('Sign in cancelled');
    cancellationError.code = 'SIGN_IN_CANCELLED';
    mockGoogleSignIn.mockRejectedValueOnce(cancellationError);

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signInWithGoogle();
    });

    expect(returnValue).toEqual({ success: false });
    expect(mockAlertAlert).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // 5. User cancellation via ERR_CANCELED — no alert
  // -------------------------------------------------------------------------
  it('does NOT show alert on user cancellation with ERR_CANCELED error code', async () => {
    const cancellationError: any = new Error('Cancelled');
    cancellationError.code = 'ERR_CANCELED';
    mockGoogleSignIn.mockRejectedValueOnce(cancellationError);

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signInWithGoogle();
    });

    expect(returnValue).toEqual({ success: false });
    expect(mockAlertAlert).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // 6. Lambda error response
  // -------------------------------------------------------------------------
  it('shows error alert when Lambda returns a non-ok response', async () => {
    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse());
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      text: async () => JSON.stringify({ error: 'Token validation failed' }),  
      json: async () => ({ error: 'Token validation failed' }),
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signInWithGoogle();
    });

    expect(returnValue).toEqual({ success: false });
    expect(mockAlertAlert).toHaveBeenCalledWith(
      'Google Sign-In Failed',
      'Token validation failed',
    );
  });

  // -------------------------------------------------------------------------
  // 7. Lambda error response — missing error field falls back to default message
  // -------------------------------------------------------------------------
  it('shows default failure message when Lambda error response has no error field', async () => {
    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse());
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      text: async () => JSON.stringify({}), 
      json: async () => ({}),
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    expect(mockAlertAlert).toHaveBeenCalledWith(
      'Google Sign-In Failed',
      'Google sign-in failed on the backend',
    );
  });

  // -------------------------------------------------------------------------
  // 8. Location granted — fetch body includes actual coords
  // -------------------------------------------------------------------------
  it('sends actual coordinates in POST body when location permission is granted', async () => {
    mockRequestForegroundPermissions.mockResolvedValueOnce({ status: 'granted' });
    mockGetCurrentPosition.mockResolvedValueOnce({
      coords: { latitude: 40.7128, longitude: -74.006 },
    });

    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse('tok'));
    (global.fetch as jest.Mock).mockResolvedValueOnce(buildLambdaSuccessResponse());

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.location_lat).toBe(40.7128);
    expect(body.location_lon).toBe(-74.006);
  });

  // -------------------------------------------------------------------------
  // 9. Location permission denied — fetch body defaults to 0, 0
  // -------------------------------------------------------------------------
  it('sends location_lat=0 and location_lon=0 in POST body when permission is denied', async () => {
    // beforeEach already sets status: 'denied' — no extra mock needed here.
    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse('tok'));
    (global.fetch as jest.Mock).mockResolvedValueOnce(buildLambdaSuccessResponse());

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.location_lat).toBe(0);
    expect(body.location_lon).toBe(0);
  });

  // -------------------------------------------------------------------------
  // 10. Location getCurrentPositionAsync throws — fetch body defaults to 0, 0
  // -------------------------------------------------------------------------
  it('sends location_lat=0 and location_lon=0 when getCurrentPositionAsync throws an error', async () => {
    mockRequestForegroundPermissions.mockResolvedValueOnce({ status: 'granted' });
    mockGetCurrentPosition.mockRejectedValueOnce(new Error('Location unavailable'));

    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse('tok'));
    (global.fetch as jest.Mock).mockResolvedValueOnce(buildLambdaSuccessResponse());

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.location_lat).toBe(0);
    expect(body.location_lon).toBe(0);
  });

  // -------------------------------------------------------------------------
  // 11. Enriched user state — profile fields and Cognito tokens stored on user object
  // -------------------------------------------------------------------------
  it('stores enriched user state without phone on the user object', async () => {
    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse());
    (global.fetch as jest.Mock).mockResolvedValueOnce(buildLambdaSuccessResponse());

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    expect(result.current.user).toEqual({
      user_id: 'user-123',
      email: 'user@gmail.com',
      first_name: 'Jane',
      last_name: 'Doe',
      profile_picture_url: 'https://example.com/avatar.png',
      token: 'cognito-id-token',
      accessToken: 'cognito-access-token',
      refreshToken: 'cognito-refresh-token',
      is_new_user: false,
    });
  });
});
