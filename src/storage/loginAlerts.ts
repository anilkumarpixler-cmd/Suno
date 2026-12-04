import AsyncStorage from '@react-native-async-storage/async-storage';

// Home → 🔔 login alerts, per account on this phone: from when alerts count (`since`, set at the
// account's first check, so its older logins don't all show up at once) and the logins already
// answered ("Yes, it's me" / "Not my device").
const keyFor = (userId: number) => `@suno_login_alerts:${userId}`;
const MAX_SEEN = 100;

export type LoginAlertState = { since: number; seen: number[] };

/** The account's alert state; the first call sets `since` to now. */
export const getAlertState = async (userId: number): Promise<LoginAlertState> => {
  try {
    const value = await AsyncStorage.getItem(keyFor(userId));
    if (value) {
      const state = JSON.parse(value) as LoginAlertState;
      if (typeof state.since === 'number' && Array.isArray(state.seen)) return state;
    }
  } catch {
    // Unreadable: start again from now.
  }
  const fresh: LoginAlertState = { since: Date.now(), seen: [] };
  await AsyncStorage.setItem(keyFor(userId), JSON.stringify(fresh)).catch(() => undefined);
  return fresh;
};

/** A login that is a 🔔 alert: on another phone, still going, after `since`, not answered. The one
 * rule for the bell and the Android notifications. */
export const isNewLoginAlert = (
  login: { id: number; current: boolean; active: boolean; loggedInAt: number },
  state: LoginAlertState,
) => !login.current && login.active && login.loggedInAt > state.since && !state.seen.includes(login.id);

// The alerts already shown as an Android notification (never twice).
const notifiedKey = (userId: number) => `@suno_login_alerts_notified:${userId}`;

export const getNotifiedAlerts = async (userId: number): Promise<number[]> => {
  try {
    const value = await AsyncStorage.getItem(notifiedKey(userId));
    const list = value ? (JSON.parse(value) as number[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

export const addNotifiedAlerts = async (userId: number, loginIds: number[]) => {
  const list = await getNotifiedAlerts(userId);
  const next = [...loginIds, ...list.filter((id) => !loginIds.includes(id))].slice(0, MAX_SEEN);
  await AsyncStorage.setItem(notifiedKey(userId), JSON.stringify(next)).catch(() => undefined);
};

// Notifications → Earlier: every alert this phone found, kept until the user removes it (swipe /
// Clear all); never removed by itself.
const historyKey = (userId: number) => `@suno_login_alert_history:${userId}`;

/** new: not answered yet; confirmed: "Yes, it's me"; denied: "Not my device" (logged out);
 * ended: that phone logged out before an answer. */
export type AlertStatus = 'new' | 'confirmed' | 'denied' | 'ended';

export type AlertHistoryEntry = {
  loginId: number;
  deviceName: string;
  /** That phone's city, when it allowed location (often known a few seconds after the login). */
  location?: string | null;
  loggedInAt: number;
  status: AlertStatus;
  answeredAt?: number;
};

/** The account's alert history, newest first. */
export const getAlertHistory = async (userId: number): Promise<AlertHistoryEntry[]> => {
  try {
    const value = await AsyncStorage.getItem(historyKey(userId));
    const list = value ? (JSON.parse(value) as AlertHistoryEntry[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

const saveHistory = (userId: number, list: AlertHistoryEntry[]) =>
  AsyncStorage.setItem(historyKey(userId), JSON.stringify(list)).catch(() => undefined);

// One change at a time, so two checks (Home and Notifications, or the background task) never
// overwrite each other's update.
let historyQueue: Promise<unknown> = Promise.resolve();
const updateHistory = (userId: number, change: (list: AlertHistoryEntry[]) => AlertHistoryEntry[]) => {
  const run = historyQueue.then(async () => {
    const next = change(await getAlertHistory(userId));
    await saveHistory(userId, next);
    return next;
  });
  historyQueue = run.catch(() => undefined);
  return run;
};

/** Alerts found by a check: new ones go in as "new" (each login once); a city the server learned
 * since is filled in on the one already kept. */
export const recordAlerts = (
  userId: number,
  alerts: Array<{ id: number; deviceName: string; loggedInAt: number; location?: string | null }>,
) =>
  updateHistory(userId, (list) => {
    const known = new Set(list.map((entry) => entry.loginId));
    const cityOf = new Map(alerts.filter((alert) => alert.location).map((alert) => [alert.id, alert.location]));
    const updated = list.map((entry) =>
      !entry.location && cityOf.has(entry.loginId) ? { ...entry, location: cityOf.get(entry.loginId) } : entry,
    );
    const added: AlertHistoryEntry[] = alerts
      .filter((alert) => !known.has(alert.id))
      .map((alert) => ({
        loginId: alert.id,
        deviceName: alert.deviceName,
        location: alert.location ?? null,
        loggedInAt: alert.loggedInAt,
        status: 'new',
      }));
    return added.length === 0
      ? updated
      : [...added, ...updated].sort((a, b) => b.loggedInAt - a.loggedInAt);
  });

/** "Yes, it's me" / "Not my device" on that login. */
export const setAlertStatus = (userId: number, loginId: number, status: AlertStatus) =>
  updateHistory(userId, (list) =>
    list.map((entry) =>
      entry.loginId === loginId ? { ...entry, status, answeredAt: Date.now() } : entry,
    ),
  );

/** After a check that reached the server: "new" entries no longer alerts (that phone logged out,
 * or was logged out elsewhere) become "ended". */
export const endMissingAlerts = (userId: number, currentIds: number[]) =>
  updateHistory(userId, (list) =>
    list.map((entry) =>
      entry.status === 'new' && !currentIds.includes(entry.loginId)
        ? { ...entry, status: 'ended' as const }
        : entry,
    ),
  );

/** The user's own removes (swipe / Clear all). */
export const removeAlertHistory = (userId: number, loginIds: number[]) =>
  updateHistory(userId, (list) => list.filter((entry) => !loginIds.includes(entry.loginId)));

export const clearAlertHistory = (userId: number) =>
  updateHistory(userId, (list) => list.filter((entry) => entry.status === 'new'));

// Home 🔔 badge: the alerts already seen (Notifications opened), so the count shows only ones
// that came in after. Seen is not answered: they stay under NEW until "Yes" / "Not my device".
const viewedKey = (userId: number) => `@suno_login_alerts_viewed:${userId}`;

export const getViewedAlerts = async (userId: number): Promise<number[]> => {
  try {
    const value = await AsyncStorage.getItem(viewedKey(userId));
    const list = value ? (JSON.parse(value) as number[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

let viewedQueue: Promise<unknown> = Promise.resolve();
/** These alerts were seen (one change at a time, as the history). */
export const markAlertsViewed = (userId: number, loginIds: number[]) => {
  const run = viewedQueue.then(async () => {
    if (loginIds.length === 0) return;
    const list = await getViewedAlerts(userId);
    if (loginIds.every((id) => list.includes(id))) return;
    const next = [...loginIds, ...list.filter((id) => !loginIds.includes(id))].slice(0, MAX_SEEN);
    await AsyncStorage.setItem(viewedKey(userId), JSON.stringify(next)).catch(() => undefined);
  });
  viewedQueue = run.catch(() => undefined);
  return run;
};

/** These logins were answered: their alerts don't come back. */
export const markAlertsSeen = async (userId: number, loginIds: number[]) => {
  const state = await getAlertState(userId);
  const seen = [...loginIds, ...state.seen.filter((id) => !loginIds.includes(id))].slice(0, MAX_SEEN);
  await AsyncStorage.setItem(keyFor(userId), JSON.stringify({ ...state, seen })).catch(() => undefined);
};
