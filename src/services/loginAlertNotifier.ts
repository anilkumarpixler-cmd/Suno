import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import { getActiveUserId, getLoginId, sendPushToken, setSessions } from './authSession';
import { getDeviceId, setVoiceOwner } from './deviceId';
import { fetchLoginAlerts, markAlertsNotified, type ServerLoginAlert } from './loginAlerts';
import { readActiveSession } from '../storage/authVault';

/**
 * Home → 🔔 login alerts as Android notifications. The alerts and which phone already showed which
 * are kept on the server (services/loginAlerts.ts). Two ways in, each login notified once:
 * - the server's push (Firebase through Expo): at once, also with Suno closed or force-stopped, for
 *   a login from a new device. This phone's token is sent by `registerPushToken`.
 * - the app's own check (local): when Suno is open, and while it's closed through a background task
 *   (Android runs it about every 15 minutes; not after a Force stop). A login already in the bar as
 *   a push isn't shown again.
 * Tapping either opens Notifications.
 */
export const LOGIN_ALERTS_TASK = 'suno-login-alerts';
// v2: the first channel was made with `sound: 'default'`, which Android channels read as a sound
// file (res/raw/default) that doesn't exist, so it could be silent. A channel's sound can't change
// once made, hence a new id and the old one deleted.
const CHANNEL_ID = 'login-alerts-v2';
const OLD_CHANNEL_ID = 'login-alerts';
// The server's new-login push (suno-tts services/push.py) is sent on this channel: Android shows a
// push only on a channel the app made.
const PUSH_CHANNEL_ID = 'security';
const CHECK_EVERY_MIN = 15;

// These libraries load their native parts as soon as they are imported: in an APK built before
// they were added, importing them would crash the app. They load only when the parts are there.
const NATIVE_MODULES = ['ExpoNotificationScheduler', 'ExpoTaskManager', 'ExpoBackgroundTask'] as const;
const missingModules =
  Platform.OS === 'android' ? NATIVE_MODULES.filter((name) => !requireOptionalNativeModule(name)) : [];
const available = Platform.OS === 'android' && missingModules.length === 0;

// Dev builds only: say why push is off instead of switching it off silently.
if (__DEV__ && Platform.OS === 'android' && missingModules.length > 0) {
  console.warn(`[push] off: this APK has no ${missingModules.join(', ')}. Build a new APK.`);
}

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
  await Notifications.setNotificationChannelAsync(PUSH_CHANNEL_ID, {
    name: 'Security alerts',
    description: 'A new login on your account, sent by Suno even while the app is closed',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
  });
  channelReady = true;
};

// The new-login push's data (suno-tts services/login_alert.py): `sid` is the login's id, the same
// id the 🔔 and the local notifications use.
type LoginPushData = { type?: unknown; user_id?: unknown; sid?: unknown };

/** The login id and account of a server new-login push, else null. */
const pushedLogin = (data: unknown): { userId: number; loginId: number } | null => {
  const push = data as LoginPushData | undefined;
  if (push?.type !== 'new_login' || typeof push.sid !== 'number' || typeof push.user_id !== 'number') {
    return null;
  }
  return { userId: push.user_id, loginId: push.sid };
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

/** Login ids of this account's new-login pushes now in the notification bar. */
const pushedLoginsShown = async (userId: number): Promise<number[]> => {
  if (!Notifications) return [];
  try {
    const shown = await Notifications.getPresentedNotificationsAsync();
    return shown
      .map((notification) => pushedLogin(notification.request.content.data))
      .filter((login): login is { userId: number; loginId: number } => login?.userId === userId)
      .map((login) => login.loginId);
  } catch {
    return [];
  }
};

// Logins notified on this phone this app run (the server's mark may not have arrived yet, or the
// phone was offline): never shown twice either way.
const notifiedThisRun = new Set<string>();

/** Marks these logins notified on this phone (here at once, on the server when it can be). Only for
 * the account in use: the server's mark goes with its login. */
const markNotified = (userId: number, loginIds: number[]) => {
  if (loginIds.length === 0) return;
  loginIds.forEach((loginId) => notifiedThisRun.add(notificationId(userId, loginId)));
  if (getActiveUserId() !== userId) return;
  void markAlertsNotified(loginIds).catch(() => undefined);
};

/** Shows a notification for each new alert this phone hasn't shown yet (the server's `notified`;
 * needs the notification permission). */
export const notifyLoginAlerts = async (userId: number, alerts: ServerLoginAlert[]) => {
  if (!Notifications || alerts.length === 0) return;
  try {
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;
    const unnotified = alerts.filter(
      (alert) =>
        alert.status === 'new' &&
        !alert.notified &&
        !notifiedThisRun.has(notificationId(userId, alert.loginId)),
    );
    if (unnotified.length === 0) return;
    // Already in the notification bar as the server's push (it came while Suno was closed, so no
    // code ran then): only counted as notified, never shown a second time.
    const pushed = await pushedLoginsShown(userId);
    const fresh = unnotified.filter((alert) => !pushed.includes(alert.loginId));
    markNotified(
      userId,
      unnotified.filter((alert) => pushed.includes(alert.loginId)).map((alert) => alert.loginId),
    );
    if (fresh.length === 0) return;
    await ensureChannel();
    for (const alert of fresh) {
      const clock = new Date(alert.loggedInAt).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      });
      await Notifications.scheduleNotificationAsync({
        identifier: notificationId(userId, alert.loginId),
        content: {
          title: 'New login on your account',
          // The city when that phone allowed location: "Samsung A51 · Ludhiana, Punjab · 7:05 pm".
          body: `${[alert.deviceName, alert.location, clock].filter(Boolean).join(' · ')}. Was this you?`,
          data: { screen: 'Notifications', userId, loginId: alert.loginId },
        },
        trigger: { channelId: CHANNEL_ID },
      });
    }
    markNotified(
      userId,
      fresh.map((alert) => alert.loginId),
    );
  } catch {
    // Notifications are extra: the bell still shows the alert.
  }
};

/** The alert was answered (Yes / Not my device): its notification leaves the bar. */
export const dismissLoginAlertNotification = (userId: number, loginId: number) => {
  if (!Notifications) return;
  void Notifications.dismissNotificationAsync(notificationId(userId, loginId)).catch(() => undefined);
  // The server's push for the same login has its own id: found in the bar by its data.
  void (async () => {
    const shown = await Notifications.getPresentedNotificationsAsync();
    for (const notification of shown) {
      const login = pushedLogin(notification.request.content.data);
      if (login?.userId === userId && login.loginId === loginId) {
        await Notifications.dismissNotificationAsync(notification.request.identifier);
      }
    }
  })().catch(() => undefined);
};

type AlertResponse = { notification: { request: { content: { data?: unknown } } } };

/** The tapped notification's login id, if it is a login alert, local or the server's push (else
 * undefined; null: no id). A tapped push counts as notified, so the app's check doesn't show it
 * again. */
const tappedLogin = (response: AlertResponse): number | null | undefined => {
  const content = response.notification.request.content.data;
  const pushed = pushedLogin(content);
  if (pushed) {
    markNotified(pushed.userId, [pushed.loginId]);
    return pushed.loginId;
  }
  const data = content as { screen?: string; loginId?: unknown } | undefined;
  if (data?.screen !== 'Notifications') return undefined;
  return typeof data.loginId === 'number' ? data.loginId : null;
};

type PushListener = (userId: number) => void;
const pushListeners = new Set<PushListener>();

/** A new-login push came while Suno is running: `listener(userId)` (the 🔔 checks again at once).
 * Returns the unsubscribe. */
export const onLoginAlertPush = (listener: PushListener) => {
  pushListeners.add(listener);
  return () => {
    pushListeners.delete(listener);
  };
};

// While Suno runs, a push shows as a banner (setNotificationHandler above): counted as notified, so
// the 60-second check doesn't show it a second time.
Notifications?.addNotificationReceivedListener((notification) => {
  const login = pushedLogin(notification.request.content.data);
  if (!login) return;
  markNotified(login.userId, [login.loginId]);
  pushListeners.forEach((listener) => listener(login.userId));
});

// The token last sent for each account this app run, and for which login (sent again after a
// restart: it may change). The server deletes this phone's token when that login ends (log out here,
// logged out from another phone, a password change), so every new login sends it again; otherwise
// a log out and log in without closing Suno left the server with no token and no instant alerts.
const sentPushTokens = new Map<number, { token: string; loginId: number | null }>();

/**
 * Signed in, notifications allowed: this phone's Expo push token goes to the server for `userId`,
 * so its new-login alerts arrive at once, also with Suno closed or force-stopped (Firebase, through
 * Expo). Quiet when it can't: an APK without Firebase or push, no permission, offline. The local
 * checks then still notify.
 */
export const registerPushToken = async (userId: number) => {
  if (!Notifications || !requireOptionalNativeModule('ExpoPushTokenManager')) {
    if (__DEV__) console.warn('[push] skipped: no push module in this APK');
    return;
  }
  // Which step failed, for the dev log below.
  let step = 'permission';
  try {
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) {
      if (__DEV__) console.warn('[push] skipped: notifications not allowed');
      return;
    }
    // The push's channel must exist before the first push comes.
    step = 'channel';
    await ensureChannel();
    step = 'token';
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    // Sent for the active account only: another account in use since then sends its own.
    if (getActiveUserId() !== userId) return;
    const loginId = getLoginId(userId);
    const sent = sentPushTokens.get(userId);
    if (sent?.token === token && sent.loginId === loginId) return;
    step = 'send';
    await sendPushToken(token, await getDeviceId());
    sentPushTokens.set(userId, { token, loginId });
    if (__DEV__) console.log(`[push] token saved on the server for user ${userId}`);
  } catch (error) {
    // Still quiet for the user (the 60 s / 15 min checks keep notifying) and tried again next time
    // Suno comes to the front; dev builds say why (no Firebase in this APK, offline…).
    if (__DEV__) {
      console.warn(`[push] failed at "${step}":`, error instanceof Error ? error.message : error);
    }
  }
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

/** One check with Suno closed: the saved login, then the account's alerts on the server. */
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
  await notifyLoginAlerts(userId, await fetchLoginAlerts());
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
