/**
 * Unit tests for app/subscription.tsx
 *
 * Covers:
 * 1. Renders role title — "UPGRADE TO INFLUENCER" when role param is INFLUENCER
 * 2. ACTIVATE button calls authenticatedFetch with /user/complete-registration
 *    and correct params from route params
 * 3. Success navigates — updateUser({ is_new_user: false }) and router.replace('/(tabs)')
 * 4. Error shows Alert — when authenticatedFetch throws, Alert.alert is called
 */

import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: 'standalone' },
  AppOwnership: { Expo: 'expo', Guest: 'guest', Standalone: 'standalone' },
}));

const mockRouterReplace = jest.fn();
const mockRouterBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockRouterReplace, back: mockRouterBack }),
  useLocalSearchParams: jest.fn(),
}));

jest.mock('@/utils/apiClient', () => ({
  authenticatedFetch: jest.fn(),
}));

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

jest.mock('react-native-get-random-values', () => {});

jest.mock('@aws-sdk/client-cognito-identity-provider', () => ({
  CognitoIdentityProviderClient: jest.fn().mockImplementation(() => ({ send: jest.fn() })),
  InitiateAuthCommand: jest.fn(),
  SignUpCommand: jest.fn(),
  AdminConfirmSignUpCommand: jest.fn(),
}));

// ---------------------------------------------------------------------------
// Imports — after mocks
// ---------------------------------------------------------------------------

import { AuthContext } from '../context/AuthContext';
import SubscriptionScreen from '../subscription';
import { useLocalSearchParams } from 'expo-router';
import { authenticatedFetch } from '@/utils/apiClient';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const mockUpdateUser = jest.fn();

const defaultUser = {
  user_id: 'u1',
  token: 'tok',
  first_name: 'Alice',
  last_name: 'Smith',
};

const defaultParams = {
  user_id: 'u1',
  username: 'alicesmith',
  account_type: 'INFLUENCER',
  visibility: 'PUBLIC',
  location_lat: '47.3769',
  location_lon: '8.5417',
  role: 'INFLUENCER',
};

function renderScreen(paramOverrides: any = {}, userOverrides: any = {}) {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ ...defaultParams, ...paramOverrides });
  const userValue = { ...defaultUser, ...userOverrides };
  return render(
    <AuthContext.Provider value={{ user: userValue, updateUser: mockUpdateUser }}>
      <SubscriptionScreen />
    </AuthContext.Provider>,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
});

describe('SubscriptionScreen — renders role title', () => {
  it('displays "UPGRADE TO INFLUENCER" when role param is INFLUENCER', () => {
    const { getByText } = renderScreen({ role: 'INFLUENCER' });
    expect(getByText('UPGRADE TO INFLUENCER')).toBeTruthy();
  });

  it('displays "UPGRADE TO BUSINESS" when role param is BUSINESS', () => {
    const { getByText } = renderScreen({ role: 'BUSINESS', account_type: 'BUSINESS' });
    expect(getByText('UPGRADE TO BUSINESS')).toBeTruthy();
  });

  it('renders the ACTIVATE button', () => {
    const { getByText } = renderScreen();
    expect(getByText('ACTIVATE')).toBeTruthy();
  });
});

describe('SubscriptionScreen — ACTIVATE calls complete-registration', () => {
  it('calls authenticatedFetch with /user/complete-registration on ACTIVATE press', async () => {
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const { getByText } = renderScreen();
    fireEvent.press(getByText('ACTIVATE'));

    await waitFor(() => {
      expect(authenticatedFetch).toHaveBeenCalledWith(
        '/user/complete-registration',
        'tok',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  it('sends correct params from route params to complete-registration', async () => {
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const { getByText } = renderScreen();
    fireEvent.press(getByText('ACTIVATE'));

    await waitFor(() => {
      const callArgs = (authenticatedFetch as jest.Mock).mock.calls[0];
      const body = JSON.parse(callArgs[2].body);
      expect(body.user_id).toBe('u1');
      expect(body.username).toBe('alicesmith');
      expect(body.account_type).toBe('INFLUENCER');
      expect(body.visibility).toBe('PUBLIC');
      expect(body.location_lat).toBeCloseTo(47.3769, 3);
      expect(body.location_lon).toBeCloseTo(8.5417, 3);
    });
  });
});

describe('SubscriptionScreen — success navigates to tabs', () => {
  it('calls updateUser({ is_new_user: false }) on successful complete-registration', async () => {
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const { getByText } = renderScreen();
    fireEvent.press(getByText('ACTIVATE'));

    await waitFor(() => {
      expect(mockUpdateUser).toHaveBeenCalledWith({ is_new_user: false });
    });
  });

  it('calls router.replace("/(tabs)") after successful registration', async () => {
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const { getByText } = renderScreen();
    fireEvent.press(getByText('ACTIVATE'));

    await waitFor(() => {
      expect(mockRouterReplace).toHaveBeenCalledWith('/(tabs)');
    });
  });
});

describe('SubscriptionScreen — error shows Alert', () => {
  it('calls Alert.alert with error message when authenticatedFetch throws', async () => {
    (authenticatedFetch as jest.Mock).mockRejectedValue(
      new Error('Registration service unavailable'),
    );
    const alertSpy = jest.spyOn(Alert, 'alert');

    const { getByText } = renderScreen();
    fireEvent.press(getByText('ACTIVATE'));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(
        'Registration Failed',
        'Registration service unavailable',
      );
    });
  });

  it('calls Alert.alert with fallback message when error has no message', async () => {
    (authenticatedFetch as jest.Mock).mockRejectedValue({});
    const alertSpy = jest.spyOn(Alert, 'alert');

    const { getByText } = renderScreen();
    fireEvent.press(getByText('ACTIVATE'));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith('Registration Failed', 'Please try again.');
    });
  });
});
