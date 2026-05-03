/**
 * Unit tests for LoginScreen — Google Sign-In conditional rendering
 * Expo Go context (appOwnership === 'expo', isNativeBuild === false)
 *
 * Covers:
 * 1. Expo Go: Google button is NOT rendered
 * 2. Expo Go: OR divider is NOT rendered
 * 3. Expo Go: standard Sign In button is still rendered
 *
 * Runs in its own file so every require() in this file sees
 * expo-constants mocked with appOwnership === 'expo'.
 */

import React from 'react';
import { render } from '@testing-library/react-native';

// ---------------------------------------------------------------------------
// Imports — after mocks
// ---------------------------------------------------------------------------

import { AuthContext } from '../context/AuthContext';
import LoginScreen from '../login';

// ---------------------------------------------------------------------------
// Module mocks — Expo Go context
// ---------------------------------------------------------------------------

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: 'expo' },
  AppOwnership: { Expo: 'expo', Guest: 'guest', Standalone: 'standalone' },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));

jest.mock('expo-blur', () => {
  const { View } = require('react-native');
  return { BlurView: ({ children, ...props }: any) => <View {...props}>{children}</View> };
});

jest.mock('expo-linear-gradient', () => {
  const { View } = require('react-native');
  return { LinearGradient: ({ children, ...props }: any) => <View {...props}>{children}</View> };
});

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

jest.mock('react-native-get-random-values', () => {});

jest.mock('@aws-sdk/client-cognito-identity-provider', () => ({
  CognitoIdentityProviderClient: jest.fn().mockImplementation(() => ({ send: jest.fn() })),
  InitiateAuthCommand: jest.fn(),
  SignUpCommand: jest.fn(),
  AdminConfirmSignUpCommand: jest.fn(),
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: { configure: jest.fn(), hasPlayServices: jest.fn(), signIn: jest.fn() },
}));

// ---------------------------------------------------------------------------
// Render helper
// ---------------------------------------------------------------------------

const defaultAuthContext = {
  user: null,
  isLoading: false,
  signIn: jest.fn(),
  signOut: jest.fn(),
  signUp: jest.fn(),
  signInWithGoogle: jest.fn().mockResolvedValue({ success: false }),
  verifyAndSignIn: jest.fn(),
};

function renderWithAuth(overrides: Partial<typeof defaultAuthContext> = {}) {
  const value = { ...defaultAuthContext, ...overrides };
  return render(
    <AuthContext.Provider value={value}>
      <LoginScreen />
    </AuthContext.Provider>,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('LoginScreen — Expo Go (appOwnership: expo)', () => {
  it('does NOT render the "CONTINUE WITH GOOGLE" button', () => {
    const { queryByText } = renderWithAuth();
    expect(queryByText('CONTINUE WITH GOOGLE')).toBeNull();
  });

  it('does NOT render the OR divider text', () => {
    const { queryByText } = renderWithAuth();
    expect(queryByText('OR')).toBeNull();
  });

  it('still renders the standard Sign In button', () => {
    const { getByText } = renderWithAuth();
    expect(getByText('AUTHENTICATE')).toBeTruthy();
  });
});
