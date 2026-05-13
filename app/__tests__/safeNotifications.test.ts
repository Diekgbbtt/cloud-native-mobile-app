// Happy-path: import the real module at the top of the file.
// safeNotifications.ts loads expo-notifications via require() at module evaluation time;
// in the jest-expo environment this succeeds, so isNotificationsAvailable === true.
import { Notifications, isNotificationsAvailable } from '../utils/safeNotifications';

describe('safeNotifications — happy path (expo-notifications available)', () => {
  it('isNotificationsAvailable is true', () => {
    expect(isNotificationsAvailable).toBe(true);
  });

  it('Notifications exposes setNotificationHandler', () => {
    expect(typeof Notifications.setNotificationHandler).toBe('function');
  });

  it('Notifications exposes getPermissionsAsync', () => {
    expect(typeof Notifications.getPermissionsAsync).toBe('function');
  });

  it('Notifications exposes addNotificationReceivedListener', () => {
    expect(typeof Notifications.addNotificationReceivedListener).toBe('function');
  });
});

// Fallback-path: reset the module registry and mock expo-notifications to throw,
// then re-require safeNotifications to exercise the catch branch.
describe('safeNotifications — fallback (expo-notifications unavailable)', () => {
  let consoleSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.resetModules();
    jest.mock('expo-notifications', () => {
      throw new Error('Native module unavailable');
    });
  });

  afterEach(() => {
    consoleSpy.mockRestore();
    jest.resetModules();
  });

  it('isNotificationsAvailable is false when expo-notifications throws', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('../utils/safeNotifications');
    expect(mod.isNotificationsAvailable).toBe(false);
  });

  it('Notifications falls back to the stub implementation', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Notifications: Stub } = require('../utils/safeNotifications');
    expect(typeof Stub.setNotificationHandler).toBe('function');
    expect(typeof Stub.getPermissionsAsync).toBe('function');
    expect(typeof Stub.addNotificationReceivedListener).toBe('function');
    expect(typeof Stub.addNotificationResponseReceivedListener).toBe('function');
  });

  it('fallback getPermissionsAsync resolves with status: undetermined', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Notifications: Stub } = require('../utils/safeNotifications');
    const result = await Stub.getPermissionsAsync();
    expect(result.status).toBe('undetermined');
  });

  it('fallback requestPermissionsAsync resolves with status: undetermined', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Notifications: Stub } = require('../utils/safeNotifications');
    const result = await Stub.requestPermissionsAsync();
    expect(result.status).toBe('undetermined');
  });

  it('fallback addNotificationReceivedListener returns a subscription with remove()', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Notifications: Stub } = require('../utils/safeNotifications');
    const subscription = Stub.addNotificationReceivedListener(() => {});
    expect(typeof subscription.remove).toBe('function');
  });

  it('fallback getLastNotificationResponseAsync resolves to null', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Notifications: Stub } = require('../utils/safeNotifications');
    const result = await Stub.getLastNotificationResponseAsync();
    expect(result).toBeNull();
  });

  it('logs a console warning when expo-notifications is unavailable', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('../utils/safeNotifications');
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('[safeNotifications]')
    );
  });
});
