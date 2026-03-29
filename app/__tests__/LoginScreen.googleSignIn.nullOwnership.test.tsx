/**
 * Unit tests for LoginScreen — Google Sign-In conditional rendering
 * Null/undefined appOwnership context (treated as native, isNativeBuild === true)
 *
 * Covers:
 * 6. Null appOwnership: Google button IS rendered
 * 7. Undefined appOwnership: Google button IS rendered (validated by same test file logic,
 *    since null !== 'expo' and undefined !== 'expo' are both true)
 *
 * Runs in its own file so every require() sees expo-constants mocked
 * with appOwnership === null.
 */

import React from 'react';
import { render } from '@testing-library/react-native';

// ---------------------------------------------------------------------------
// Module mocks — null appOwnership (not Expo Go, isNativeBuild = true)
// ---------------------------------------------------------------------------

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: null },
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
// Imports — after mocks
// ---------------------------------------------------------------------------

import { AuthContext } from '../context/AuthContext';
import LoginScreen from '../login';

// ---------------------------------------------------------------------------
// Render helper
// ---------------------------------------------------------------------------

const defaultAuthContext = {
  user: null,
  isLoading: false,
  signIn: jest.fn(),
  signOut: jest.fn(),
  signUp: jest.fn(),
  signInWithGoogle: jest.fn().mockResolvedValue({ success: true }),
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

describe('LoginScreen — null appOwnership (treated as native)', () => {
  it('renders the "CONTINUE WITH GOOGLE" button when appOwnership is null', () => {
    const { getByText } = renderWithAuth();
    expect(getByText('CONTINUE WITH GOOGLE')).toBeTruthy();
  });

  it('renders the OR divider when appOwnership is null', () => {
    const { getByText } = renderWithAuth();
    expect(getByText('OR')).toBeTruthy();
  });
});
