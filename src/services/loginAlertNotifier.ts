import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { ServerLogin } from './authApi';
import { getActiveUserId, getServerLoginHistory, setSessions } from './authSession';
import { setVoiceOwner } from './deviceId';
import { readActiveSession } from '../storage/authVault';
import {
  addNotifiedAlerts,
  getAlertState,
  getNotifiedAlerts,
  isNewLoginAlert,
  recordAlerts,
} from '../storage/loginAlerts';

/**
 * Home → 🔔 login alerts as Android notifications (local, no push server): shown when the app's
 * check finds a new login on another phone, also while Suno is closed through a background task
 * (Android runs it about every 15 minutes; not after a Force stop). Tapping one opens
 * Notifications. Each login notifies once.
 */
export const LOGIN_ALERTS_TASK = 'suno-login-alerts';
// v2: the first channel was made with `sound: 'default'`, which Android channels read as a sound
// file (res/raw/default) that doesn't exist, so it could be silent. A channel's sound can't change
// once made, hence a new id and the old one deleted.
const CHANNEL_ID = 'login-alerts-v2';
const OLD_CHANNEL_ID = 'login-alerts';
const CHECK_EVERY_MIN = 15;

// These libraries load their native parts as soon as they are imported: in an APK built before
// they were added, importing them would crash the app. They load only when the parts are there.
const available =
  Platform.OS === 'android' &&
  Boolean(requireOptionalNativeModule('ExpoNotificationScheduler')) &&
  Boolean(requireOptionalNativeModule('ExpoTaskManager')) &&
  Boolean(requireOptionalNativeModule('ExpoBackgroundTask'));

const Notifications = available
  ? (require('expo-notifications') as typeof import('expo-notifications'))
  : null;
const TaskManager = available ? (require('expo-task-manager') as typeof import('expo-task-manager')) : null;
const BackgroundTask = available
  ? (require('expo-background-task') as typeof import('expo-background-task'))
  : null;

let channelReady = false;

const ensureChannel = async () => {
  if (!Notifications || channelReady) return;
  await Notifications.deleteNotificationChannelAsync(OLD_CHANNEL_ID).catch(() => undefined);
  // No `sound`: Android plays the phone's own notification sound.
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Login alerts',
    description: 'A new login on your account from another phone',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
  });
  channelReady = true;
};

const notificationId = (userId: number, loginId: number) => `login-alert-${userId}-${loginId}`;

// While Suno is open the notification still shows (as from a push).
Notifications?.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Shows a notification for each alert not notified yet (needs the notification permission). */
export const notifyLoginAlerts = async (userId: number, alerts: ServerLogin[]) => {
  if (!Notifications || alerts.length === 0) return;
  try {
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;
    const notified = await getNotifiedAlerts(userId);
    const fresh = alerts.filter((alert) => !notified.includes(alert.id));
    if (fresh.length === 0) return;
    await ensureChannel();
    for (const alert of fresh) {
      const clock = new Date(alert.loggedInAt).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      });
      await Notifications.scheduleNotificationAsync({
        identifier: notificationId(userId, alert.id),
        content: {
          title: 'New login on your account',
          // The city when that phone allowed location: "Samsung A51 · Ludhiana, Punjab · 7:05 pm".
          body: `${[alert.deviceName, alert.location, clock].filter(Boolean).join(' · ')}. Was this you?`,
          data: { screen: 'Notifications', userId, loginId: alert.id },
        },
        trigger: { channelId: CHANNEL_ID },
      });
    }
    await addNotifiedAlerts(
      userId,
      fresh.map((alert) => alert.id),
    );
  } catch {
    // Notifications are extra: the bell still shows the alert.
  }
};

/** The alert was answered (Yes / Not my device): its notification leaves the bar. */
export const dismissLoginAlertNotification = (userId: number, loginId: number) => {
  if (!Notifications) return;
  void Notifications.dismissNotificationAsync(notificationId(userId, loginId)).catch(() => undefined);
};

type AlertResponse = { notification: { request: { content: { data?: unknown } } } };

/** The tapped notification's login id, if it is a login alert (else undefined; null: no id). */
const tappedLogin = (response: AlertResponse): number | null | undefined => {
  const data = response.notification.request.content.data as { screen?: string; loginId?: unknown } | undefined;
  if (data?.screen !== 'Notifications') return undefined;
  return typeof data.loginId === 'number' ? data.loginId : null;
};

/** A tap on a login alert notification (also the one that started Suno): `onTap(loginId)`, so
 * Notifications can highlight that login. Returns the unsubscribe. */
export const listenLoginAlertTaps = (onTap: (loginId: number | null) => void) => {
  if (!Notifications) return () => undefined;
  // The tap that started Suno (once).
  try {
    const response = Notifications.getLastNotificationResponse();
    const loginId = response ? tappedLogin(response) : undefined;
    if (loginId !== undefined) {
      Notifications.clearLastNotificationResponse();
      onTap(loginId);
    }
  } catch {
    // No last response.
  }
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const loginId = tappedLogin(response);
    if (loginId !== undefined) onTap(loginId);
  });
  return () => subscription.remove();
};

/** One check with Suno closed: the saved login, the server's history, the alert rule. */
const checkInBackground = async () => {
  const saved = await readActiveSession();
  if (!saved) return;
  const userId = saved.active.user.id;
  // Suno itself may be running (its logins already loaded): don't reset them.
  if (getActiveUserId() === null) {
    setSessions(saved.vault.sessions, userId);
    setVoiceOwner(userId);
  }
  if (getActiveUserId() !== userId) return;
  const [logins, state] = await Promise.all([getServerLoginHistory(), getAlertState(userId)]);
  const found = logins.filter((login) => isNewLoginAlert(login, state));
  // Kept in Notifications → Earlier even if that login ends before Suno opens.
  await recordAlerts(userId, found);
  await notifyLoginAlerts(userId, found);
};

// Defined at app start (index.ts imports this file), so Android can run it with Suno closed.
if (TaskManager && BackgroundTask) {
  TaskManager.defineTask(LOGIN_ALERTS_TASK, async () => {
    try {
      await checkInBackground();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

/** Signed in: Android checks for login alerts about every 15 minutes, also with Suno closed. */
export const registerLoginAlertsTask = async () => {
  if (!TaskManager || !BackgroundTask) return;
  try {
    if (await TaskManager.isTaskRegisteredAsync(LOGIN_ALERTS_TASK)) return;
    await BackgroundTask.registerTaskAsync(LOGIN_ALERTS_TASK, { minimumInterval: CHECK_EVERY_MIN });
  } catch {
    // A build without the module (web, an old APK): the in-app check still works.
  }
};
