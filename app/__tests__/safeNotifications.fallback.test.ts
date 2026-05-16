// This jest.mock is hoisted to the top of the file by Babel, so it runs
// BEFORE safeNotifications.ts is imported. The module's top-level try/catch
// catches the throw and falls back to the stub implementation.
jest.mock('expo-notifications', () => {
  throw new Error('Native module unavailable in this test environment');
});

// Suppress the expected console.warn that fires at module load time
jest.spyOn(console, 'warn').mockImplementation(() => {});

import { Notifications, isNotificationsAvailable } from '../utils/safeNotifications';

describe('safeNotifications — fallback branch (expo-notifications throws)', () => {
  it('isNotificationsAvailable is false', () => {
    expect(isNotificationsAvailable).toBe(false);
  });

  it('Notifications is the stub object, not the real module', () => {
    expect(Notifications).toBeDefined();
    expect(typeof Notifications.setNotificationHandler).toBe('function');
  });

  it('fallback setNotificationHandler is a no-op', () => {
    expect(() => (Notifications as any).setNotificationHandler({})).not.toThrow();
  });

  it('fallback getPermissionsAsync resolves with undetermined status', async () => {
    const result = await Notifications.getPermissionsAsync();
    expect((result as any).status).toBe('undetermined');
  });

  it('fallback requestPermissionsAsync resolves with undetermined status', async () => {
    const result = await Notifications.requestPermissionsAsync();
    expect((result as any).status).toBe('undetermined');
  });

  it('fallback getExpoPushTokenAsync resolves with placeholder token data', async () => {
    const result = await (Notifications as any).getExpoPushTokenAsync();
    expect(result.data).toBe('mock-token-native-unavailable');
  });

  it('fallback getLastNotificationResponseAsync resolves to null', async () => {
    const result = await Notifications.getLastNotificationResponseAsync();
    expect(result).toBeNull();
  });

  it('fallback addNotificationReceivedListener returns a subscription with remove()', () => {
    const sub = Notifications.addNotificationReceivedListener(() => {});
    expect(typeof sub.remove).toBe('function');
    expect(() => sub.remove()).not.toThrow();
  });

  it('fallback addNotificationResponseReceivedListener returns a subscription', () => {
    const sub = Notifications.addNotificationResponseReceivedListener(() => {});
    expect(typeof sub.remove).toBe('function');
  });

});
