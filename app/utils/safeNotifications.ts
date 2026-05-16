const fallbackSubscription = {
  remove: () => {},
};

const fallbackNotifications = {
  setNotificationHandler: () => {},
  setNotificationChannelAsync: async () => null,
  getPermissionsAsync: async () => ({ status: 'undetermined' as const }),
  requestPermissionsAsync: async () => ({ status: 'undetermined' as const }),
  getExpoPushTokenAsync: async () => ({ data: 'mock-token-native-unavailable' }),
  getLastNotificationResponseAsync: async () => null,
  addNotificationReceivedListener: () => fallbackSubscription,
  addNotificationResponseReceivedListener: () => fallbackSubscription,
};

let notificationsModule: typeof import('expo-notifications') | typeof fallbackNotifications = fallbackNotifications;
let notificationsAvailable = false;

try {
  notificationsModule = require('expo-notifications');
  notificationsAvailable = true;
} catch (error: any) {
  console.warn(
    '[safeNotifications] expo-notifications native module unavailable. ' +
      'Push notifications will be disabled until a native build is installed.\n' +
      `Reason: ${error?.message ?? 'unknown error'}`
  );
}

export const Notifications = notificationsModule;
export const isNotificationsAvailable = notificationsAvailable;
