import React from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { Alert } from 'react-native';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: 'expo' }, // isExpoGo = true — skips GoogleSignin.configure at module load
  AppOwnership: { Expo: 'expo', Guest: 'guest', Standalone: 'standalone' },
}));

jest.mock('@/constants/apiUrl', () => ({
  getApiBaseUrl: () => 'http://test-api.example.com',
}));

jest.mock('@/utils/cryptoKeys', () => ({
  initKeyInfrastructure: jest.fn().mockResolvedValue(undefined),
}));

// Cognito mock — the send function is stored on global so tests can control it
jest.mock('@aws-sdk/client-cognito-identity-provider', () => {
  const send = jest.fn();
  (global as any).__cognitoMockSend = send;
  return {
    CognitoIdentityProviderClient: jest.fn(() => ({ send })),
    InitiateAuthCommand: jest.fn(p => p),
    SignUpCommand: jest.fn(p => p),
  };
});

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://test-api.example.com';

import { AuthProvider, useAuth } from '../context/AuthContext';

function makeJwt(payload: Record<string, any>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64');
  return `fakeheader.${body}.fakesig`;
}

function wrapper({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

let mockCognitoSend: jest.Mock;
let mockAlertAlert: jest.SpyInstance;
let mockFetch: jest.Mock;

beforeAll(() => {
  mockCognitoSend = (global as any).__cognitoMockSend;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockAlertAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockFetch = jest.fn();
  global.fetch = mockFetch;
});

afterEach(() => {
  mockAlertAlert.mockRestore();
});

// ── signIn ──────────────────────────────────────────────────────────────────

describe('signIn', () => {
  it('returns { success: true, is_new_user: false } for a user with an existing profile', async () => {
    const fakeJwt = makeJwt({ sub: 'user-abc', email: 'test@example.com' });
    mockCognitoSend.mockResolvedValueOnce({ AuthenticationResult: { IdToken: fakeJwt } });
    mockFetch.mockResolvedValueOnce({ ok: true });

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signIn('test@example.com', 'password');
    });

    expect(returnValue).toEqual({ success: true, is_new_user: false });
    expect(result.current.user).toMatchObject({ user_id: 'user-abc', email: 'test@example.com' });
  });

  it('returns is_new_user: true when the profile fetch throws', async () => {
    const fakeJwt = makeJwt({ sub: 'new-user', email: 'new@example.com' });
    mockCognitoSend.mockResolvedValueOnce({ AuthenticationResult: { IdToken: fakeJwt } });
    mockFetch.mockRejectedValueOnce(new Error('network error'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signIn('new@example.com', 'password');
    });

    expect(returnValue).toEqual({ success: true, is_new_user: true });
  });

  it('returns is_new_user: true when profile fetch returns non-ok', async () => {
    const fakeJwt = makeJwt({ sub: 'unregistered', email: 'u@example.com' });
    mockCognitoSend.mockResolvedValueOnce({ AuthenticationResult: { IdToken: fakeJwt } });
    mockFetch.mockResolvedValueOnce({ ok: false });

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signIn('u@example.com', 'password');
    });

    expect(returnValue).toEqual({ success: true, is_new_user: true });
  });

  it('returns { needsVerification: true } on UserNotConfirmedException', async () => {
    const error: any = new Error('User is not confirmed');
    error.name = 'UserNotConfirmedException';
    mockCognitoSend.mockRejectedValueOnce(error);
    mockFetch.mockResolvedValueOnce({ ok: true }); // send-verification-code call

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signIn('test@example.com', 'password');
    });

    expect(returnValue).toEqual({ success: false, needsVerification: true });
    expect(mockAlertAlert).not.toHaveBeenCalled();
  });

  it('shows alert and returns { success: false } on generic auth error', async () => {
    mockCognitoSend.mockRejectedValueOnce(new Error('Invalid credentials'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signIn('test@example.com', 'wrongpassword');
    });

    expect(returnValue).toEqual({ success: false });
    expect(mockAlertAlert).toHaveBeenCalledWith('Login Failed', 'Invalid credentials');
  });
});

// ── signUp ──────────────────────────────────────────────────────────────────

describe('signUp', () => {
  it('returns true and shows success alert on successful registration', async () => {
    mockCognitoSend.mockResolvedValueOnce({});

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signUp('testuser', 'test@example.com', 'Password123!');
    });

    expect(returnValue).toBe(true);
    expect(mockAlertAlert).toHaveBeenCalledWith('Success!', 'Account created. Please log in to verify.');
  });

  it('returns false and shows error alert on registration failure', async () => {
    mockCognitoSend.mockRejectedValueOnce(new Error('Username already taken'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signUp('testuser', 'test@example.com', 'Password123!');
    });

    expect(returnValue).toBe(false);
    expect(mockAlertAlert).toHaveBeenCalledWith('Signup Failed', 'Username already taken');
  });
});

// ── confirmAndSignIn ─────────────────────────────────────────────────────────

describe('confirmAndSignIn', () => {
  it('verifies code then delegates to signIn on success', async () => {
    const fakeJwt = makeJwt({ sub: 'confirmed-user', email: 'conf@example.com' });
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) }) // verify-code
      .mockResolvedValueOnce({ ok: true }); // profile check in signIn
    mockCognitoSend.mockResolvedValueOnce({ AuthenticationResult: { IdToken: fakeJwt } });

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.confirmAndSignIn('conf@example.com', 'password', '123456');
    });

    expect(returnValue).toMatchObject({ success: true });
    expect(mockFetch).toHaveBeenCalledWith(
      'http://test-api.example.com/user/verify-code',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('shows alert and returns failure when verification code is rejected', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ detail: 'Invalid code' }),
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.confirmAndSignIn('test@example.com', 'password', '000000');
    });

    expect(returnValue).toEqual({ success: false, codeInvalid: true });
    expect(mockAlertAlert).toHaveBeenCalledWith('Verification Failed', 'Invalid code');
  });

  it('shows alert and returns failure on network error', async () => {
    mockFetch.mockRejectedValueOnce(new Error('Network unavailable'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.confirmAndSignIn('test@example.com', 'password', '123456');
    });

    expect(returnValue).toEqual({ success: false, codeInvalid: true });
    expect(mockAlertAlert).toHaveBeenCalledWith('Confirmation Failed', 'Network unavailable');
  });
});

// ── additional signIn edge cases ────────────────────────────────────────────

describe('signIn — edge cases', () => {
  it('handles malformed JWT (decodeJwtPayload catch branch) — user_id is undefined', async () => {
    mockCognitoSend.mockResolvedValueOnce({ AuthenticationResult: { IdToken: 'not.a.valid.jwt' } });
    mockFetch.mockResolvedValueOnce({ ok: true });

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signIn('test@example.com', 'password');
    });

    expect(returnValue).toMatchObject({ success: true });
  });

  it('swallows initKeyInfrastructure rejection without failing signIn', async () => {
    const fakeJwt = makeJwt({ sub: 'user-key-fail', email: 'k@example.com' });
    mockCognitoSend.mockResolvedValueOnce({ AuthenticationResult: { IdToken: fakeJwt } });
    mockFetch.mockResolvedValueOnce({ ok: true });
    const { initKeyInfrastructure } = require('@/utils/cryptoKeys');
    (initKeyInfrastructure as jest.Mock).mockRejectedValueOnce(new Error('key init failed'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signIn('k@example.com', 'password');
    });

    expect(returnValue).toMatchObject({ success: true });
  });

  it('handles UserNotConfirmedException when send-verification-code fetch throws', async () => {
    const error: any = new Error('User is not confirmed');
    error.name = 'UserNotConfirmedException';
    mockCognitoSend.mockRejectedValueOnce(error);
    mockFetch.mockRejectedValueOnce(new Error('network error on send-verification'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    let returnValue: any;
    await act(async () => {
      returnValue = await result.current.signIn('test@example.com', 'password');
    });

    expect(returnValue).toEqual({ success: false, needsVerification: true });
  });
});

// ── signOut ──────────────────────────────────────────────────────────────────

describe('signOut', () => {
  it('clears the user from state', async () => {
    const fakeJwt = makeJwt({ sub: 'user-abc', email: 'test@example.com' });
    mockCognitoSend.mockResolvedValueOnce({ AuthenticationResult: { IdToken: fakeJwt } });
    mockFetch.mockResolvedValueOnce({ ok: true });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signIn('test@example.com', 'password');
    });
    expect(result.current.user).not.toBeNull();

    act(() => {
      result.current.signOut();
    });

    expect(result.current.user).toBeNull();
  });
});

// ── updateUser ───────────────────────────────────────────────────────────────

describe('updateUser', () => {
  it('merges partial updates into the existing user object', async () => {
    const fakeJwt = makeJwt({ sub: 'user-abc', email: 'test@example.com' });
    mockCognitoSend.mockResolvedValueOnce({ AuthenticationResult: { IdToken: fakeJwt } });
    mockFetch.mockResolvedValueOnce({ ok: true });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signIn('test@example.com', 'password');
    });

    act(() => {
      result.current.updateUser({ username: 'new-username' });
    });

    expect(result.current.user).toMatchObject({
      user_id: 'user-abc',
      username: 'new-username',
    });
  });
});
