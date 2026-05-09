/**
 * Unit tests for AuthContext.signInWithGoogle — native build context
 * (appOwnership === 'standalone')
 *
 * Covers:
 * 1.  Happy path — calls GoogleSignin.hasPlayServices + signIn,
 *     POSTs idToken to /auth/google, returns { success: true }
 * 2.  Fetch body shape — only idToken sent (no location)
 * 3.  Missing idToken — throws error and shows alert
 * 4.  User cancellation (SIGN_IN_CANCELLED) — no alert shown
 * 5.  User cancellation (ERR_CANCELED) — no alert shown
 * 6.  Lambda error response (!response.ok) — shows alert with error field
 * 7.  Lambda error response — missing error field falls back to default message
 * 8.  Enriched user state — all Lambda response fields stored on user object
 */

import React from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { Alert } from 'react-native';

// ---------------------------------------------------------------------------
// Imports — after mocks so they pick up the mocked modules
// ---------------------------------------------------------------------------

import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { AuthProvider, useAuth } from '../context/AuthContext';

// ---------------------------------------------------------------------------
// Module mocks — appOwnership set to 'standalone' (native build, isExpoGo = false)
// ---------------------------------------------------------------------------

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


process.env.EXPO_PUBLIC_API_BASE_URL = 'http://test-api.example.com';

const mockGoogleSignIn = GoogleSignin.signIn as jest.Mock;
const mockHasPlayServices = GoogleSignin.hasPlayServices as jest.Mock;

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
    mockAlertAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    global.fetch = jest.fn();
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
  // 2. Fetch body shape — only idToken sent (no location)
  // -------------------------------------------------------------------------
  it('posts only idToken to /auth/google (location not included)', async () => {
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
        body: JSON.stringify({ idToken: 'google-id-token-abc' }),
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
  // 8. Enriched user state — profile fields and Cognito tokens stored on user object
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
