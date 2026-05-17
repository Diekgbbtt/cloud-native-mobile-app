/**
 * Unit tests for AuthContext.signInWithGoogle — Expo Go context
 *
 * The Expo Go guard has been removed. signInWithGoogle now attempts the Google
 * flow regardless of appOwnership. These tests verify that behaviour.
 */

import React from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { AuthProvider, useAuth } from '../context/AuthContext';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: 'expo' },
  AppOwnership: { Expo: 'expo', Guest: 'guest', Standalone: 'standalone' },
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn().mockResolvedValue(true),
    signIn: jest.fn().mockResolvedValue({ data: { idToken: 'mock-token' } }),
  },
}));

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://test-api.example.com';

function wrapper({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

describe('signInWithGoogle — Expo Go environment (appOwnership: expo)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn().mockResolvedValue({
      text: async () => JSON.stringify({
        user_id: 'u1', email: 'a@b.com', first_name: 'A', last_name: 'B',
        profile_picture_url: '', IdToken: 'id', AccessToken: 'acc',
        RefreshToken: 'ref', is_new_user: false,
      }),
      ok: true,
    });
  });

  it('calls GoogleSignin.signIn() even when appOwnership is expo', async () => {
    const { GoogleSignin } = require('@react-native-google-signin/google-signin');
    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => { await result.current.signInWithGoogle(); });

    expect(GoogleSignin.signIn).toHaveBeenCalled();
  });

  it('returns success when backend responds with valid tokens', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => { returnValue = await result.current.signInWithGoogle(); });

    expect(returnValue.success).toBe(true);
    expect(returnValue.is_new_user).toBe(false);
  });

  it('calls fetch with /auth/google endpoint', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => { await result.current.signInWithGoogle(); });

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/auth/google'),
      expect.any(Object),
    );
  });
});
