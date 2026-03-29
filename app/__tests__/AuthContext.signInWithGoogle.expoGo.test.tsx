/**
 * Unit tests for AuthContext.signInWithGoogle — Expo Go context
 * (appOwnership === 'expo', i.e. isExpoGo === true)
 *
 * Covers:
 * 7. Expo Go guard — signInWithGoogle returns { success: false } without calling any
 *    GoogleSignin methods and without calling fetch
 * 8. Expo Go guard — shows 'Not Available' alert
 *
 * Runs in its own file so the module-level `isExpoGo` constant in
 * AuthContext.tsx is evaluated with appOwnership === 'expo' for this entire
 * test file's module registry.
 */

import React from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { Alert } from 'react-native';

// ---------------------------------------------------------------------------
// Module mocks — appOwnership set to 'expo' (Expo Go, isExpoGo = true)
// ---------------------------------------------------------------------------

jest.mock('react-native-get-random-values', () => {});

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: 'expo' },
  AppOwnership: { Expo: 'expo', Guest: 'guest', Standalone: 'standalone' },
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(),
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

// expo-location must be mocked to prevent native module import errors.
// signInWithGoogle early-returns before any location code runs in Expo Go,
// so the mock implementations are never actually invoked in these tests.
jest.mock('expo-location', () => ({
  hasServicesEnabledAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}));

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://test-api.example.com';

// ---------------------------------------------------------------------------
// Imports — after mocks
// ---------------------------------------------------------------------------

import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { AuthProvider, useAuth } from '../context/AuthContext';

function wrapper({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('signInWithGoogle — Expo Go guard (appOwnership: expo)', () => {
  let mockAlertAlert: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAlertAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    global.fetch = jest.fn();
  });

  afterEach(() => {
    mockAlertAlert.mockRestore();
  });

  it('returns { success: false } immediately without calling GoogleSignin.hasPlayServices', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signInWithGoogle();
    });

    expect(returnValue).toEqual({ success: false });
    expect(GoogleSignin.hasPlayServices).not.toHaveBeenCalled();
  });

  it('returns { success: false } immediately without calling GoogleSignin.signIn', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signInWithGoogle();
    });

    expect(returnValue).toEqual({ success: false });
    expect(GoogleSignin.signIn).not.toHaveBeenCalled();
  });

  it('does NOT call fetch when running in Expo Go', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('shows the Not Available alert informing the user to use a native build', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    expect(mockAlertAlert).toHaveBeenCalledWith(
      'Not Available',
      'Google Sign-In requires a native build. Use email/password to sign in.',
    );
  });
});
