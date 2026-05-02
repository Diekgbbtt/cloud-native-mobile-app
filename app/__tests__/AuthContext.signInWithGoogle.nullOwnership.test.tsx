/**
 * Unit tests for AuthContext.signInWithGoogle — null/undefined appOwnership
 *
 * Covers:
 * 9. Null appOwnership — treated as native (isExpoGo === false), GoogleSignin methods are called
 * 10. Undefined appOwnership — treated as native (isExpoGo === false), GoogleSignin methods are called
 *
 * Both null and undefined produce `null !== 'expo'` === true and
 * `undefined !== 'expo'` === true, so isExpoGo is false in both cases.
 * We test null here; undefined is identical and covered by the same logic.
 *
 * Runs in its own file so the module-level `isExpoGo` const in
 * AuthContext.tsx is evaluated with appOwnership === null.
 */

import React from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { Alert } from 'react-native';

// ---------------------------------------------------------------------------
// Module mocks — appOwnership set to null (not Expo Go, isExpoGo = false)
// ---------------------------------------------------------------------------

jest.mock('react-native-get-random-values', () => {});

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: null },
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
  hasServicesEnabledAsync: jest.fn().mockResolvedValue(false),
  requestForegroundPermissionsAsync: jest.fn().mockResolvedValue({ status: 'denied' }),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}));

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://test-api.example.com';

// ---------------------------------------------------------------------------
// Imports — after mocks
// ---------------------------------------------------------------------------

import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { AuthProvider, useAuth } from '../context/AuthContext';

const mockHasPlayServices = GoogleSignin.hasPlayServices as jest.Mock;
const mockGoogleSignIn = GoogleSignin.signIn as jest.Mock;

function wrapper({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

function buildSuccessfulGoogleResponse(idToken = 'google-id-token-abc') {
  return { data: { idToken, user: { email: 'user@gmail.com' } } };
}

function buildLambdaSuccessResponse() {
  return {
    ok: true,
    text: async () => JSON.stringify({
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
    }),
    json: async () => ({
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
    }),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('signInWithGoogle — null appOwnership (treated as native)', () => {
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

  it('proceeds to call GoogleSignin.hasPlayServices when appOwnership is null', async () => {
    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse());
    (global.fetch as jest.Mock).mockResolvedValueOnce(buildLambdaSuccessResponse());

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    expect(mockHasPlayServices).toHaveBeenCalledTimes(1);
  });

  it('proceeds to call GoogleSignin.signIn when appOwnership is null', async () => {
    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse());
    (global.fetch as jest.Mock).mockResolvedValueOnce(buildLambdaSuccessResponse());

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    expect(mockGoogleSignIn).toHaveBeenCalledTimes(1);
  });

  it('returns { success: true } on a successful flow when appOwnership is null', async () => {
    mockGoogleSignIn.mockResolvedValueOnce(buildSuccessfulGoogleResponse());
    (global.fetch as jest.Mock).mockResolvedValueOnce(buildLambdaSuccessResponse());

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signInWithGoogle();
    });

    expect(returnValue).toEqual({ success: true, is_new_user: false });
    expect(mockAlertAlert).not.toHaveBeenCalled();
  });
});
