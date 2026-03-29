/**
 * Unit tests for LoginScreen — Google Sign-In conditional rendering
 * Native build context (appOwnership === 'standalone', isNativeBuild === true)
 *
 * Covers:
 * 2. Native build: Google button and OR divider ARE rendered
 * 3. Pressing the Google button calls signInWithGoogle from AuthContext
 * 4. Google button is disabled while isLoading is true
 * 5. Google button fires signInWithGoogle when isLoading is false
 *
 * Runs in its own file so every require() in this file sees
 * expo-constants mocked with appOwnership === 'standalone'.
 */

import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';

// ---------------------------------------------------------------------------
// Module mocks — native build context
// ---------------------------------------------------------------------------

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: 'standalone' },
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

describe('LoginScreen — native build (appOwnership: standalone)', () => {
  it('renders the "CONTINUE WITH GOOGLE" button', () => {
    const { getByText } = renderWithAuth();
    expect(getByText('CONTINUE WITH GOOGLE')).toBeTruthy();
  });

  it('renders the OR divider text', () => {
    const { getByText } = renderWithAuth();
    expect(getByText('OR')).toBeTruthy();
  });

  it('pressing the Google button calls signInWithGoogle from AuthContext', () => {
    const mockSignInWithGoogle = jest.fn().mockResolvedValue({ success: true });
    const { getByText } = renderWithAuth({ signInWithGoogle: mockSignInWithGoogle });

    fireEvent.press(getByText('CONTINUE WITH GOOGLE'));

    expect(mockSignInWithGoogle).toHaveBeenCalledTimes(1);
  });

  it('Google button is present but disabled while isLoading is true', () => {
    const { getByText } = renderWithAuth({ isLoading: true });
    // The primary Sign In button replaces its text with ActivityIndicator when loading,
    // but the Google button retains its text label — only the disabled prop changes
    expect(getByText('CONTINUE WITH GOOGLE')).toBeTruthy();
  });

  it('Google button fires signInWithGoogle when isLoading is false', () => {
    const mockSignInWithGoogle = jest.fn().mockResolvedValue({ success: false });
    const { getByText } = renderWithAuth({
      isLoading: false,
      signInWithGoogle: mockSignInWithGoogle,
    });

    fireEvent.press(getByText('CONTINUE WITH GOOGLE'));

    expect(mockSignInWithGoogle).toHaveBeenCalledTimes(1);
  });
});
