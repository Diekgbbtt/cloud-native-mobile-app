import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import Constants from 'expo-constants';
import LoginScreen from '@/app/login';
import { useAuth } from '@/app/context/AuthContext';
import { useRouter } from 'expo-router';

jest.mock('@/app/context/AuthContext');
jest.mock('expo-router');
jest.mock('expo-constants', () => ({
  appOwnership: 'native',
}));

const mockUseAuth = useAuth as jest.Mock;
const mockUseRouter = useRouter as jest.Mock;

describe('LoginScreen', () => {
  const mockSignIn = jest.fn();
  const mockConfirmAndSignIn = jest.fn();
  const mockSignInWithGoogle = jest.fn();
  const mockNavigate = jest.fn();
  const mockReplace = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseAuth.mockReturnValue({
      signIn: mockSignIn,
      confirmAndSignIn: mockConfirmAndSignIn,
      signInWithGoogle: mockSignInWithGoogle,
      isLoading: false,
    });
    mockUseRouter.mockReturnValue({
      push: mockNavigate,
      replace: mockReplace,
    });
  });

  describe('rendering', () => {
    it('should render login screen initially', () => {
      render(<LoginScreen />);
      
      expect(screen.getByText('ACCESS /')).toBeTruthy();
      expect(screen.getByText('THE BUBBLE')).toBeTruthy();
    });

    it('should render username input', () => {
      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      expect(inputs.length).toBeGreaterThan(0);
    });

    it('should render authenticate button', () => {
      render(<LoginScreen />);
      
      expect(screen.getByText('AUTHENTICATE')).toBeTruthy();
    });

    it('should render signup link', () => {
      render(<LoginScreen />);
      
      expect(screen.getByText('NEW TO THE BUBBLE.')).toBeTruthy();
    });

    it('should show google sign-in button on native build', () => {
      (Constants.appOwnership as any) = 'native';
      render(<LoginScreen />);
      
      expect(screen.getByText('CONTINUE WITH GOOGLE')).toBeTruthy();
    });
  });

  describe('sign in flow', () => {
    it('should show error when both fields empty', async () => {
      render(<LoginScreen />);
      
      const authenticateButton = screen.getByText('AUTHENTICATE');
      fireEvent.press(authenticateButton);

      await waitFor(() => {
        expect(mockSignIn).not.toHaveBeenCalled();
      });
    });

    it('should call signIn with valid credentials', async () => {
      mockSignIn.mockResolvedValueOnce({ success: true, is_new_user: false });

      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(inputs[0], 'user@example.com');
      fireEvent.changeText(inputs[1], 'password123');
      
      const authenticateButton = screen.getByText('AUTHENTICATE');
      fireEvent.press(authenticateButton);

      await waitFor(() => {
        expect(mockSignIn).toHaveBeenCalledWith('user@example.com', 'password123');
      });
    });

    it('should route to complete-profile for new users', async () => {
      mockSignIn.mockResolvedValueOnce({ success: true, is_new_user: true });

      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(inputs[0], 'user@example.com');
      fireEvent.changeText(inputs[1], 'password123');
      
      const authenticateButton = screen.getByText('AUTHENTICATE');
      fireEvent.press(authenticateButton);

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/complete-profile');
      });
    });

    it('should route to feed for existing users', async () => {
      mockSignIn.mockResolvedValueOnce({ success: true, is_new_user: false });

      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(inputs[0], 'user@example.com');
      fireEvent.changeText(inputs[1], 'password123');
      
      const authenticateButton = screen.getByText('AUTHENTICATE');
      fireEvent.press(authenticateButton);

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
      });
    });

    it('should show error on failed authentication', async () => {
      mockSignIn.mockResolvedValueOnce({ success: false });

      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(inputs[0], 'user@example.com');
      fireEvent.changeText(inputs[1], 'wrongpassword');
      
      const authenticateButton = screen.getByText('AUTHENTICATE');
      fireEvent.press(authenticateButton);

      await waitFor(() => {
        const errorText = screen.getByText('ACCESS DENIED. INCORRECT CREDENTIALS.');
        expect(errorText).toBeTruthy();
      });
    });

    it('should show verification UI when needsVerification', async () => {
      mockSignIn.mockResolvedValueOnce({ success: false, needsVerification: true });

      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(inputs[0], 'user@example.com');
      fireEvent.changeText(inputs[1], 'password123');
      
      const authenticateButton = screen.getByText('AUTHENTICATE');
      fireEvent.press(authenticateButton);

      await waitFor(() => {
        expect(screen.getByText('VERIFY /')).toBeTruthy();
      });
    });

    it('should clear error on input change', async () => {
      mockSignIn.mockResolvedValueOnce({ success: false });

      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(inputs[0], 'user@example.com');
      fireEvent.changeText(inputs[1], 'password123');
      
      const authenticateButton = screen.getByText('AUTHENTICATE');
      fireEvent.press(authenticateButton);

      await waitFor(() => {
        expect(screen.getByText('ACCESS DENIED. INCORRECT CREDENTIALS.')).toBeTruthy();
      });

      fireEvent.changeText(inputs[0], 'newuser@example.com');

      await waitFor(() => {
        const errorElements = screen.queryAllByText('ACCESS DENIED. INCORRECT CREDENTIALS.');
        expect(errorElements.length).toBe(0);
      });
    });
  });

  describe('verification flow', () => {
    it('should show verification UI with verify button', async () => {
      mockSignIn.mockResolvedValueOnce({ success: false, needsVerification: true });

      render(<LoginScreen />);

      const inputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(inputs[0], 'unverified@example.com');
      fireEvent.changeText(inputs[1], 'password123');

      const authenticateButton = screen.getByText('AUTHENTICATE');
      fireEvent.press(authenticateButton);

      await waitFor(() => {
        expect(screen.getByText('CONFIRM & ENTER')).toBeTruthy();
      });
    });

    it('CONFIRM button is disabled when verification code input is empty', async () => {
      mockSignIn.mockResolvedValueOnce({ success: false, needsVerification: true });

      render(<LoginScreen />);
      const loginInputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(loginInputs[0], 'user@example.com');
      fireEvent.changeText(loginInputs[1], 'password123');
      fireEvent.press(screen.getByText('AUTHENTICATE'));

      await waitFor(() => screen.getByText('CONFIRM & ENTER'));

      // With empty code, pressing CONFIRM does nothing (button is disabled)
      fireEvent.press(screen.getByText('CONFIRM & ENTER'));
      expect(mockConfirmAndSignIn).not.toHaveBeenCalled();
    });

    it('handleVerify: routes to complete-profile for new user on success', async () => {
      mockSignIn.mockResolvedValueOnce({ success: false, needsVerification: true });
      mockConfirmAndSignIn.mockResolvedValueOnce({ success: true, is_new_user: true });

      render(<LoginScreen />);
      const loginInputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(loginInputs[0], 'user@example.com');
      fireEvent.changeText(loginInputs[1], 'password123');
      fireEvent.press(screen.getByText('AUTHENTICATE'));

      await waitFor(() => screen.getByText('CONFIRM & ENTER'));

      const verifyInputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(verifyInputs[verifyInputs.length - 1], '123456');
      fireEvent.press(screen.getByText('CONFIRM & ENTER'));

      await waitFor(() => {
        expect(mockConfirmAndSignIn).toHaveBeenCalled();
        expect(mockReplace).toHaveBeenCalledWith('/complete-profile');
      });
    });

    it('handleVerify: routes to feed for existing user on success', async () => {
      mockSignIn.mockResolvedValueOnce({ success: false, needsVerification: true });
      mockConfirmAndSignIn.mockResolvedValueOnce({ success: true, is_new_user: false });

      render(<LoginScreen />);
      const loginInputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(loginInputs[0], 'user@example.com');
      fireEvent.changeText(loginInputs[1], 'password123');
      fireEvent.press(screen.getByText('AUTHENTICATE'));

      await waitFor(() => screen.getByText('CONFIRM & ENTER'));

      const verifyInputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(verifyInputs[verifyInputs.length - 1], '654321');
      fireEvent.press(screen.getByText('CONFIRM & ENTER'));

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
      });
    });

    it('handleVerify: shows error when confirmAndSignIn returns failure', async () => {
      mockSignIn.mockResolvedValueOnce({ success: false, needsVerification: true });
      mockConfirmAndSignIn.mockResolvedValueOnce({ success: false });

      render(<LoginScreen />);
      const loginInputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(loginInputs[0], 'user@example.com');
      fireEvent.changeText(loginInputs[1], 'password123');
      fireEvent.press(screen.getByText('AUTHENTICATE'));

      await waitFor(() => screen.getByText('CONFIRM & ENTER'));

      const verifyInputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(verifyInputs[verifyInputs.length - 1], '000000');
      fireEvent.press(screen.getByText('CONFIRM & ENTER'));

      await waitFor(() => {
        expect(screen.queryByText('INVALID CODE. CHECK YOUR EMAIL AND TRY AGAIN.')).toBeTruthy();
      });
    });

    it('handleVerify: clearing the code input clears the error message', async () => {
      mockSignIn.mockResolvedValueOnce({ success: false, needsVerification: true });

      render(<LoginScreen />);
      const loginInputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(loginInputs[0], 'user@example.com');
      fireEvent.changeText(loginInputs[1], 'password123');
      fireEvent.press(screen.getByText('AUTHENTICATE'));

      await waitFor(() => screen.getByText('CONFIRM & ENTER'));

      // Trigger error first, then type in the code input to clear it
      fireEvent.press(screen.getByText('CONFIRM & ENTER'));

      await waitFor(() => screen.queryByText('ENTER THE CODE FROM YOUR EMAIL.'));

      const verifyInputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(verifyInputs[verifyInputs.length - 1], '1');

      await waitFor(() => {
        expect(screen.queryByText('ENTER THE CODE FROM YOUR EMAIL.')).toBeNull();
      });
    });

    it('CANCEL button restores the normal login UI', async () => {
      mockSignIn.mockResolvedValueOnce({ success: false, needsVerification: true });

      render(<LoginScreen />);
      const loginInputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(loginInputs[0], 'user@example.com');
      fireEvent.changeText(loginInputs[1], 'password123');
      fireEvent.press(screen.getByText('AUTHENTICATE'));

      await waitFor(() => screen.getByText('CANCEL'));
      fireEvent.press(screen.getByText('CANCEL'));

      await waitFor(() => {
        expect(screen.getByText('AUTHENTICATE')).toBeTruthy();
      });
    });
  });

  describe('signup navigation', () => {
    it('should navigate to signup on link press', () => {
      render(<LoginScreen />);
      
      const signupLink = screen.getByText('NEW TO THE BUBBLE.');
      fireEvent.press(signupLink);

      expect(mockNavigate).toHaveBeenCalledWith('/signup');
    });
  });

  describe('password visibility toggle', () => {
    it('shows loading indicator instead of AUTHENTICATE text when isLoading is true', () => {
      mockUseAuth.mockReturnValue({
        signIn: mockSignIn,
        confirmAndSignIn: mockConfirmAndSignIn,
        signInWithGoogle: mockSignInWithGoogle,
        isLoading: true,
      });
      render(<LoginScreen />);
      // When isLoading is true, the button shows ActivityIndicator, not the AUTHENTICATE text
      expect(screen.queryByText('AUTHENTICATE')).toBeFalsy();
    });

    it('navigates to forgot-password when FORGET PASSWORD link is pressed', () => {
      render(<LoginScreen />);
      const forgotLink = screen.getByText('FORGET PASSWORD?');
      fireEvent.press(forgotLink);
      expect(mockNavigate).toHaveBeenCalledWith('/forgot-password');
    });
  });

  describe('google sign-in', () => {
    it('should call signInWithGoogle  when button pressed', async () => {
      (Constants.appOwnership as any) = 'native';
      render(<LoginScreen />);
      
      const googleButton = screen.getByText('CONTINUE WITH GOOGLE');
      fireEvent.press(googleButton);

      await waitFor(() => {
        expect(mockSignInWithGoogle).toHaveBeenCalled();
      });
    });
  });

  describe('input handling', () => {
    it('should accept email input', () => {
      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(inputs[0], 'test@example.com');
      
      expect(inputs[0].props.value).toBe('test@example.com');
    });

    it('should accept password input', () => {
      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(inputs[1], 'mypassword123');
      
      expect(inputs[1].props.value).toBe('mypassword123');
    });

    it('should handle special characters in password', () => {
      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      fireEvent.changeText(inputs[1], 'p@ssw0rd!#$%');
      
      expect(inputs[1].props.value).toBe('p@ssw0rd!#$%');
    });

    it('should have text inputs available', () => {
      render(<LoginScreen />);
      
      const inputs = screen.UNSAFE_getAllByType('TextInput');
      expect(inputs.length).toBeGreaterThanOrEqual(2);
    });
  });
});
