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
// Imports — after mocks
// ---------------------------------------------------------------------------

import { AuthContext } from '../context/AuthContext';
import SubscriptionScreen from '../subscription';
import { useLocalSearchParams } from 'expo-router';
import { authenticatedFetch } from '@/utils/apiClient';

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

jest.setTimeout(10000);

describe('SubscriptionScreen — renders role title', () => {
  it('displays "UPGRADE TO INFLUENCER" when role param is INFLUENCER', () => {
    const { getByText } = renderScreen({ role: 'INFLUENCER' });
    expect(getByText('UPGRADE // INFLUENCER')).toBeTruthy();
  });

  it('displays "UPGRADE TO BUSINESS" when role param is BUSINESS', () => {
    const { getByText } = renderScreen({ role: 'BUSINESS', account_type: 'BUSINESS' });
    expect(getByText('UPGRADE // BUSINESS')).toBeTruthy();
  });

  it('renders the CONTINUE TO PAYMENT button', () => {
    const { getByText } = renderScreen();
    expect(getByText('CONTINUE TO PAYMENT')).toBeTruthy();
  });
});

describe('SubscriptionScreen — step 1 navigation', () => {
  it('navigates back to complete-profile when NOT NOW is pressed', () => {
    const { getByText } = renderScreen();
    fireEvent.press(getByText('NOT NOW — GO BACK'));
    expect(mockRouterReplace).toHaveBeenCalledWith('/complete-profile');
  });

  it('uses INFLUENCER benefits when accountType is unknown', () => {
    const { getByText } = renderScreen({ account_type: 'UNKNOWN', role: 'UNKNOWN' });
    // INFLUENCER benefits should be shown as fallback
    expect(getByText('Verified profile badge')).toBeTruthy();
  });
});

describe('SubscriptionScreen — step 2 navigation', () => {
  it('shows step 2 payment form after pressing CONTINUE TO PAYMENT', async () => {
    const screen = renderScreen();
    fireEvent.press(screen.getByText('CONTINUE TO PAYMENT'));

    await waitFor(() => {
      expect(screen.getByText('PAYMENT /')).toBeTruthy();
    });
  });

  it('returns to step 1 when BACK TO PLAN is pressed in step 2', async () => {
    const screen = renderScreen();
    fireEvent.press(screen.getByText('CONTINUE TO PAYMENT'));

    await waitFor(() => {
      expect(screen.getByText('BACK TO PLAN')).toBeTruthy();
    });

    fireEvent.press(screen.getByText('BACK TO PLAN'));

    await waitFor(() => {
      expect(screen.getByText('CONTINUE TO PAYMENT')).toBeTruthy();
    });
  });

  it('returns to step 1 when BACK TO PLAN OVERVIEW cancel link is pressed', async () => {
    const screen = renderScreen();
    fireEvent.press(screen.getByText('CONTINUE TO PAYMENT'));

    await waitFor(() => {
      expect(screen.getByText('BACK TO PLAN OVERVIEW')).toBeTruthy();
    });

    fireEvent.press(screen.getByText('BACK TO PLAN OVERVIEW'));

    await waitFor(() => {
      expect(screen.getByText('CONTINUE TO PAYMENT')).toBeTruthy();
    });
  });
});

describe('SubscriptionScreen — payment flow', () => {
  function fillPaymentForm(getByPlaceholderText: any) {
    fireEvent.changeText(getByPlaceholderText('JANE DOE'), 'Jane Doe');
    fireEvent.changeText(getByPlaceholderText('XXXX XXXX XXXX XXXX'), '4242 4242 4242 4242');
    fireEvent.changeText(getByPlaceholderText('MM/YY'), '12/30');
    fireEvent.changeText(getByPlaceholderText('123'), '123');
  }

  async function openPaymentForm() {
    const screen = renderScreen();
    fireEvent.press(screen.getByText('CONTINUE TO PAYMENT'));
    return screen;
  }

  it('calls authenticatedFetch with /user/subscription/mock-pay on PAY $10.00 press', async () => {
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const screen = await openPaymentForm();
    fillPaymentForm(screen.getByPlaceholderText);
    fireEvent.press(screen.getByText('PAY $10.00'));

    await waitFor(() => {
      expect(authenticatedFetch).toHaveBeenCalledWith(
        '/user/subscription/mock-pay',
        'tok',
        expect.objectContaining({ method: 'POST' }),
      );
    }, { timeout: 6000 });
  });

  it('sends correct params from route params to mock-pay', async () => {
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const screen = await openPaymentForm();
    fillPaymentForm(screen.getByPlaceholderText);
    fireEvent.press(screen.getByText('PAY $10.00'));

    await waitFor(() => {
      const callArgs = (authenticatedFetch as jest.Mock).mock.calls[0];
      const body = JSON.parse(callArgs[2].body);
      expect(body.user_id).toBe('u1');
      expect(body.account_type).toBe('INFLUENCER');
      expect(body.is_public).toBe(true);
    }, { timeout: 6000 });
  });

  it('calls updateUser({ is_new_user: false }) on successful payment', async () => {
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const screen = await openPaymentForm();
    fillPaymentForm(screen.getByPlaceholderText);
    fireEvent.press(screen.getByText('PAY $10.00'));

    await waitFor(() => {
      expect(mockUpdateUser).toHaveBeenCalledWith({
        is_new_user: false,
        account_type: 'INFLUENCER',
        is_public: true,
      });
    }, { timeout: 6000 });
  });

  it('calls router.replace("/(tabs)") after successful payment', async () => {
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const screen = await openPaymentForm();
    fillPaymentForm(screen.getByPlaceholderText);
    fireEvent.press(screen.getByText('PAY $10.00'));

    await waitFor(() => {
      expect(mockRouterReplace).toHaveBeenCalledWith('/(tabs)');
    }, { timeout: 6000 });
  });

  it('calls Alert.alert with error message when authenticatedFetch throws', async () => {
    (authenticatedFetch as jest.Mock).mockRejectedValue(
      new Error('Registration service unavailable'),
    );
    const alertSpy = jest.spyOn(Alert, 'alert');

    const screen = await openPaymentForm();
    fillPaymentForm(screen.getByPlaceholderText);
    fireEvent.press(screen.getByText('PAY $10.00'));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith('Payment Failed', 'Registration service unavailable');
    }, { timeout: 6000 });
  });

  it('calls Alert.alert with fallback message when error has no message', async () => {
    (authenticatedFetch as jest.Mock).mockRejectedValue({});
    const alertSpy = jest.spyOn(Alert, 'alert');

    const screen = await openPaymentForm();
    fillPaymentForm(screen.getByPlaceholderText);
    fireEvent.press(screen.getByText('PAY $10.00'));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith('Payment Failed', 'PAYMENT FAILED. PLEASE TRY AGAIN.');
    }, { timeout: 6000 });
  });

  it('throws SESSION EXPIRED error when no auth token is available', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert');

    // Render with no token and no accessToken
    const screen = renderScreen({}, { token: null, accessToken: null });
    fireEvent.press(screen.getByText('CONTINUE TO PAYMENT'));

    await waitFor(() => {
      expect(screen.getByText('PAY $10.00')).toBeTruthy();
    });

    fillPaymentForm(screen.getByPlaceholderText);
    fireEvent.press(screen.getByText('PAY $10.00'));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(
        'Payment Failed',
        'SESSION EXPIRED. PLEASE GO BACK AND TRY AGAIN.',
      );
    }, { timeout: 6000 });
  });

  it('throws USER ID MISSING error when user_id is absent', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert');

    const screen = renderScreen({}, { user_id: null });
    fireEvent.press(screen.getByText('CONTINUE TO PAYMENT'));

    await waitFor(() => {
      expect(screen.getByText('PAY $10.00')).toBeTruthy();
    });

    fillPaymentForm(screen.getByPlaceholderText);
    fireEvent.press(screen.getByText('PAY $10.00'));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(
        'Payment Failed',
        'USER ID MISSING. PLEASE GO BACK AND TRY AGAIN.',
      );
    }, { timeout: 6000 });
  });

  it('sends is_public=false when visibility is private', async () => {
    (authenticatedFetch as jest.Mock).mockResolvedValue({});

    const screen = renderScreen({ visibility: 'private' });
    fireEvent.press(screen.getByText('CONTINUE TO PAYMENT'));

    await waitFor(() => {
      expect(screen.getByText('PAY $10.00')).toBeTruthy();
    });

    fillPaymentForm(screen.getByPlaceholderText);
    fireEvent.press(screen.getByText('PAY $10.00'));

    await waitFor(() => {
      const callArgs = (authenticatedFetch as jest.Mock).mock.calls[0];
      const body = JSON.parse(callArgs[2].body);
      expect(body.is_public).toBe(false);
    }, { timeout: 6000 });
  });
});
