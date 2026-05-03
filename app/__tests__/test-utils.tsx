import React from 'react';
import { render } from '@testing-library/react-native';

// Import the real AuthContext so components that call useAuth() get the mock value
import { AuthContext } from '../context/AuthContext';

// Minimal AuthContext shape matching AuthContext.tsx
export const mockSignIn = jest.fn();
export const mockSignOut = jest.fn();
export const mockSignUp = jest.fn();
export const mockSignInWithGoogle = jest.fn();
export const mockVerifyAndSignIn = jest.fn();

export const defaultAuthContext = {
  user: null,
  isLoading: false,
  signIn: mockSignIn,
  signOut: mockSignOut,
  signUp: mockSignUp,
  signInWithGoogle: mockSignInWithGoogle,
  verifyAndSignIn: mockVerifyAndSignIn,
};

export function renderWithAuth(
  ui: React.ReactElement,
  authOverrides: Partial<typeof defaultAuthContext> = {},
) {
  const value = { ...defaultAuthContext, ...authOverrides };
  return render(
    <AuthContext.Provider value={value}>{ui}</AuthContext.Provider>,
  );
}

export * from '@testing-library/react-native';
export { renderWithAuth as render };
