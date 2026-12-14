import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AlertStatus, ServerLogin, ServerLoginAlert } from './authApi';
import { getServerLoginAlerts, notifiedServerLoginAlerts } from './authSession';
import { getDeviceId } from './deviceId';

/**
 * Home → 🔔 / Notifications login alerts, kept on the server (suno-tts app/services/login_alerts.py):
 * made when another phone logs in to the account, the same moment its push goes out. One state for
 * the whole account (answered, seen, swiped, Clear all are the same on every phone of it); only
 * "already shown as an Android notification" is per phone (`notified`). Nothing is kept in
 * AsyncStorage any more.
 */

export type { AlertStatus, ServerLoginAlert };

/** Notifications → an answered / ended alert's row. */
export type AlertHistoryEntry = {
  loginId: number;
  deviceName: string;
  location?: string | null;
  loggedInAt: number;
  status: AlertStatus;
  answeredAt?: number;
};

/** The account's alerts (the active account), with `notified` for this phone. */
export const fetchLoginAlerts = async () => getServerLoginAlerts(await getDeviceId());

/** This phone showed these alerts as Android notifications (or got their push): never again here. */
export const markAlertsNotified = async (loginIds: number[]) => {
  if (loginIds.length === 0) return;
  await notifiedServerLoginAlerts(loginIds, await getDeviceId());
};

/** A new (unanswered) alert in the shape the 🔔 cards use (the login it is about). */
export const toAlertLogin = (alert: ServerLoginAlert): ServerLogin => ({
  id: alert.loginId,
  deviceName: alert.deviceName,
  platform: null,
  deviceType: null,
  location: alert.location,
  loggedInAt: alert.loggedInAt,
  loggedOutAt: null,
  active: true,
  current: false,
});

/** An answered / ended alert as its Notifications row. */
export const toHistoryEntry = (alert: ServerLoginAlert): AlertHistoryEntry => ({
  loginId: alert.loginId,
  deviceName: alert.deviceName,
  location: alert.location,
  loggedInAt: alert.loggedInAt,
  status: alert.status,
  answeredAt: alert.answeredAt ?? undefined,
});

// The phone-only lists of earlier builds (alerts, answers, history, seen, notified): the server
// keeps all of that now. Removed once per app run.
const OLD_KEY_PREFIXES = [
  '@suno_login_alerts:',
  '@suno_login_alerts_notified:',
  '@suno_login_alert_history:',
  '@suno_login_alerts_viewed:',
];
let oldKeysRemoved = false;

export const removeOldLocalAlerts = async () => {
  if (oldKeysRemoved) return;
  oldKeysRemoved = true;
  try {
    const keys = await AsyncStorage.getAllKeys();
    const old = keys.filter((key) => OLD_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)));
    if (old.length > 0) await AsyncStorage.multiRemove(old);
  } catch {
    // Only old leftovers: tried again next run.
    oldKeysRemoved = false;
  }
};
