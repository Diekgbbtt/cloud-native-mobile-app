/**
 * Unit tests for app/complete-profile.tsx
 *
 * Covers:
 * 1. Renders all three sections: username input, account type selector, visibility toggle
 * 2. Username validation — too short (< 3 chars) shows error
 * 3. Username validation — invalid chars (special chars) shows error
 * 4. Location denied — Alert shown and router.replace('/welcome') called
 * 5. INFLUENCER account type — router.push called with '/subscription' and correct params
 * 6. NORMAL account type — authenticatedFetch called with '/user/complete-registration'
 *    and updateUser({ is_new_user: false }) called on success
 * 7. Missing user token — error alert shown (no crash)
 */

import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

// ---------------------------------------------------------------------------
// Imports — after mocks
// ---------------------------------------------------------------------------

import { AuthContext } from '../context/AuthContext';
import CompleteProfileScreen from '../complete-profile';
import * as Location from 'expo-location';
import { authenticatedFetch } from '@/utils/apiClient';

// ---------------------------------------------------------------------------
// Module mocks — must be declared before imports
// ---------------------------------------------------------------------------

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: 'standalone' },
  AppOwnership: { Expo: 'expo', Guest: 'guest', Standalone: 'standalone' },
}));

const mockRouterPush = jest.fn();
const mockRouterReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockRouterPush, replace: mockRouterReplace }),
}));

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}));

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: { Images: 'Images' },
}));

jest.mock('@/utils/apiClient', () => ({
  authenticatedFetch: jest.fn(),
}));

jest.mock('expo-image', () => {
  const { Image } = require('react-native');
  return { Image };
});

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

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

function renderScreen(userOverrides: any = {}) {
  const userValue = userOverrides === null ? null : { ...defaultUser, ...userOverrides };
  return render(
    <AuthContext.Provider value={{ user: userValue, updateUser: mockUpdateUser }}>
      <CompleteProfileScreen />
    </AuthContext.Provider>,
  );
}

const grantedLocation = () => {
  (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
  (Location.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
    coords: { latitude: 47.3769, longitude: 8.5417 },
  });
};

const deniedLocation = () => {
  (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'denied' });
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
});

describe('CompleteProfileScreen — renders correctly', () => {
  it('shows the username input', () => {
    const { getByPlaceholderText } = renderScreen();
    expect(getByPlaceholderText('Enter your username')).toBeTruthy();
  });

  it('shows all three account type buttons', () => {
    const { getByText } = renderScreen();
    expect(getByText('NORMAL')).toBeTruthy();
    expect(getByText('INFLUENCER')).toBeTruthy();
    expect(getByText('BUSINESS')).toBeTruthy();
  });

  it('shows both visibility toggle buttons', () => {
    const { getByText } = renderScreen();
    expect(getByText('PUBLIC')).toBeTruthy();
    expect(getByText('PRIVATE')).toBeTruthy();
  });

  it('pre-fills username with first_name lowercased', () => {
    const { getByDisplayValue } = renderScreen();
    expect(getByDisplayValue('alice')).toBeTruthy();
  });
});

describe('CompleteProfileScreen — username validation too short', () => {
  it('shows error when username is less than 3 characters', async () => {
    const { getByPlaceholderText, getByText, findByText } = renderScreen();

    fireEvent.changeText(getByPlaceholderText('Enter your username'), 'ab');
    fireEvent.press(getByText('Continue to Bubble'));

    const error = await findByText('Username must be at least 3 characters');
    expect(error).toBeTruthy();
  });

  it('shows error when username is empty', async () => {
    const { getByPlaceholderText, getByText, findByText } = renderScreen();

    fireEvent.changeText(getByPlaceholderText('Enter your username'), '');
    fireEvent.press(getByText('Continue to Bubble'));

    const error = await findByText('Username must be at least 3 characters');
    expect(error).toBeTruthy();
  });
});

describe('CompleteProfileScreen — username validation invalid chars', () => {
  it('shows error when username contains spaces', async () => {
    const { getByPlaceholderText, getByText, findByText } = renderScreen();

    fireEvent.changeText(getByPlaceholderText('Enter your username'), 'my user!');
    fireEvent.press(getByText('Continue to Bubble'));

    const error = await findByText(
      'Username can only contain letters, numbers, hyphens, and underscores',
    );
    expect(error).toBeTruthy();
  });

  it('shows error when username contains special characters', async () => {
    const { getByPlaceholderText, getByText, findByText } = renderScreen();

    fireEvent.changeText(getByPlaceholderText('Enter your username'), 'bad@name!');
    fireEvent.press(getByText('Continue to Bubble'));

    const error = await findByText(
      'Username can only contain letters, numbers, hyphens, and underscores',
    );
    expect(error).toBeTruthy();
  });
});

describe('CompleteProfileScreen — location permission denied (hard gate)', () => {
  it('shows alert and navigates to /welcome when location permission is denied', async () => {
    deniedLocation();
    (authenticatedFetch as jest.Mock).mockResolvedValue({ available: true });
    jest.spyOn(Alert, 'alert');

    const { getByPlaceholderText, getByText } = renderScreen();
    fireEvent.changeText(getByPlaceholderText('Enter your username'), 'alicesmith');
    fireEvent.press(getByText('Continue to Bubble'));

    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith(
        'Location Required',
        'Location permission is required to join Bubble.',
        expect.any(Array),
      );
    });

    // Trigger the OK callback from the alert
    const alertCalls = (Alert.alert as jest.Mock).mock.calls;
    const lastCall = alertCalls[alertCalls.length - 1];
    const okButton = lastCall[2][0];
    okButton.onPress();

    expect(mockRouterReplace).toHaveBeenCalledWith('/welcome');
    // Username check fires automatically from useEffect — only assert no profile creation call
    expect(authenticatedFetch).not.toHaveBeenCalledWith(
      expect.stringContaining('complete-registration'),
      expect.anything(),
      expect.anything(),
    );
  });
});

describe('CompleteProfileScreen — INFLUENCER routes to subscription', () => {
  it('calls router.push with /subscription and correct params when INFLUENCER is selected', async () => {
    grantedLocation();

    const { getByPlaceholderText, getByText } = renderScreen();
    fireEvent.changeText(getByPlaceholderText('Enter your username'), 'alicesmith');
    fireEvent.press(getByText('INFLUENCER'));
    fireEvent.press(getByText('Continue to Bubble'));

    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith(
        expect.objectContaining({
          pathname: '/subscription',
          params: expect.objectContaining({
            username: 'alicesmith',
            account_type: 'INFLUENCER',
            visibility: 'public',
            location_lat: 47.3769,
            location_lon: 8.5417,
          }),
        }),
      );
    });
  });
});

describe('CompleteProfileScreen — NORMAL calls complete-registration', () => {
  it('calls authenticatedFetch with /user/complete-registration on NORMAL submit', async () => {
    grantedLocation();
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const { getByPlaceholderText, getByText } = renderScreen();
    fireEvent.changeText(getByPlaceholderText('Enter your username'), 'alicesmith');
    // NORMAL is the default — no extra press needed
    fireEvent.press(getByText('Continue to Bubble'));

    await waitFor(() => {
      expect(authenticatedFetch).toHaveBeenCalledWith(
        '/user/complete-registration',
        'tok',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  it('calls updateUser({ is_new_user: false }) on successful NORMAL registration', async () => {
    grantedLocation();
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const { getByPlaceholderText, getByText } = renderScreen();
    fireEvent.changeText(getByPlaceholderText('Enter your username'), 'alicesmith');
    fireEvent.press(getByText('Continue to Bubble'));

    await waitFor(() => {
      expect(mockUpdateUser).toHaveBeenCalledWith({
        is_new_user: false,
        account_type: 'NORMAL',
        is_public: true,
        username: 'alicesmith',
      });
    });
    expect(mockRouterReplace).toHaveBeenCalledWith('/(tabs)');
  });
});

describe('CompleteProfileScreen — missing user token shows error', () => {
  it('shows an Alert error when user has no token', async () => {
    grantedLocation();
    const alertSpy = jest.spyOn(Alert, 'alert');

    const { getByPlaceholderText, getByText } = renderScreen({ token: null, user_id: null });
    fireEvent.changeText(getByPlaceholderText('Enter your username'), 'alicesmith');
    fireEvent.press(getByText('Continue to Bubble'));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(
        'Error',
        expect.stringContaining('User authentication data not available'),
      );
    });
  });
});
