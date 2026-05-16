/**
 * Unit tests for AuthContext.signInWithGoogle — native build (appOwnership null)
 *
 * Verifies error handling in the unified SSO path:
 * - Non-cancel errors show an Alert
 * - SIGN_IN_CANCELLED is silent
 */

import React from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { AuthProvider, useAuth } from '../context/AuthContext';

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

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://test-api.example.com';

function wrapper({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

describe('signInWithGoogle — native build (appOwnership null)', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    global.fetch = jest.fn();
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  it('shows error alert when GoogleSignin.signIn throws a non-cancel error', async () => {
    const { GoogleSignin } = require('@react-native-google-signin/google-signin');
    GoogleSignin.signIn.mockRejectedValueOnce(new Error('Network error'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => { returnValue = await result.current.signInWithGoogle(); });

    expect(returnValue.success).toBe(false);
    expect(alertSpy).toHaveBeenCalledWith('Google Sign-In Failed', 'Network error');
  });

  it('returns failure silently when user cancels (SIGN_IN_CANCELLED)', async () => {
    const { GoogleSignin } = require('@react-native-google-signin/google-signin');
    const cancelError: any = new Error('Cancelled');
    cancelError.code = 'SIGN_IN_CANCELLED';
    GoogleSignin.signIn.mockRejectedValueOnce(cancelError);

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => { returnValue = await result.current.signInWithGoogle(); });

    expect(returnValue.success).toBe(false);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('returns failure silently when user cancels (ERR_CANCELED)', async () => {
    const { GoogleSignin } = require('@react-native-google-signin/google-signin');
    const cancelError: any = new Error('Cancelled');
    cancelError.code = 'ERR_CANCELED';
    GoogleSignin.signIn.mockRejectedValueOnce(cancelError);

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => { returnValue = await result.current.signInWithGoogle(); });

    expect(returnValue.success).toBe(false);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('calls GoogleSignin.signIn regardless of appOwnership null', async () => {
    const { GoogleSignin } = require('@react-native-google-signin/google-signin');
    GoogleSignin.signIn.mockResolvedValueOnce({ data: { idToken: 'tok' } });
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      text: async () => JSON.stringify({
        user_id: 'u1', email: 'a@b.com', first_name: 'A', last_name: 'B',
        profile_picture_url: '', IdToken: 'id', AccessToken: 'acc',
        RefreshToken: 'ref', is_new_user: false,
      }),
      ok: true,
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => { await result.current.signInWithGoogle(); });

    expect(GoogleSignin.signIn).toHaveBeenCalled();
  });
});
