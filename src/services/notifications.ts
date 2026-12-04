import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

// New-login alerts come as pushes from the server (suno-tts app/services/push.py), through Expo's
// push service. Android and iOS only: there are no pushes on the web.
export const pushSupported = Platform.OS === 'android' || Platform.OS === 'ios';

/** The Android channel the server sends these on (push.py SECURITY_CHANNEL). */
const SECURITY_CHANNEL = 'security';

/** What a new-login push carries (login_alert.py queue_alert). */
export type LoginAlert = {
  userId: number;
  deviceName: string;
  location: string | null;
  at: string;
};

if (pushSupported) {
  // A push that arrives while the app is open still shows as a banner.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** Made before asking for a token: on Android 13+ it must exist first. */
const ensureChannel = async () => {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(SECURITY_CHANNEL, {
    name: 'Account security',
    description: 'New logins to your account',
    importance: Notifications.AndroidImportance.HIGH,
  });
};

/** This device's Expo push token, or null: no permission, the web, Expo Go, or no network. On
 * Android the permission is asked by useNotificationPermission; on iOS it is asked here once. */
export const getPushToken = async (): Promise<string | null> => {
  if (!pushSupported) return null;
  try {
    await ensureChannel();
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && Platform.OS === 'ios' && permission.canAskAgain) {
      permission = await Notifications.requestPermissionsAsync();
    }
    if (!permission.granted) return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch (error) {
    if (__DEV__) console.warn('[push] no push token:', error);
    return null;
  }
};

/** The new-login alert in a tapped push, else null (another kind of notification). */
const loginAlertOf = (response: Notifications.NotificationResponse | null): LoginAlert | null => {
  const data = response?.notification.request.content.data as Record<string, unknown> | undefined;
  if (!data || data.type !== 'new_login' || typeof data.user_id !== 'number') return null;
  return {
    userId: data.user_id,
    deviceName: typeof data.device_name === 'string' ? data.device_name : 'A new device',
    location: typeof data.location === 'string' ? data.location : null,
    at: typeof data.at === 'string' ? data.at : new Date().toISOString(),
  };
};

/** Calls `listener` when a new-login push is tapped, also the one that opened the app. */
export const onLoginAlertTapped = (listener: (alert: LoginAlert) => void) => {
  if (!pushSupported) return () => undefined;
  let active = true;
  // Tapped while the app was closed: it started with that response.
  void Notifications.getLastNotificationResponseAsync().then((response) => {
    const alert = loginAlertOf(response);
    if (!active || !alert) return;
    listener(alert);
    void Notifications.clearLastNotificationResponseAsync();
  });
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const alert = loginAlertOf(response);
    if (alert) listener(alert);
  });
  return () => {
    active = false;
    subscription.remove();
  };
};
