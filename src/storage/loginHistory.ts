import AsyncStorage from '@react-native-async-storage/async-storage';
import { deviceName } from '../services/deviceInfo';

// Security → Login activity → Recent logins: this phone's own logins and logouts. Kept on the
// phone only (the server has no login history yet).
const LOGIN_HISTORY_KEY = '@suno_login_history';
const MAX_ENTRIES = 20;

export type LoginHistoryEntry = {
  id: string;
  userId: number;
  name: string;
  email: string;
  deviceName: string;
  /** ms since epoch. */
  loggedInAt: number;
  /** Set when that login was logged out (or ended by the server); null while still logged in. */
  loggedOutAt: number | null;
};

const read = async (): Promise<LoginHistoryEntry[]> => {
  try {
    const value = await AsyncStorage.getItem(LOGIN_HISTORY_KEY);
    const list = value ? (JSON.parse(value) as LoginHistoryEntry[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

// One change at a time, so a login and a logout at almost the same moment can't overwrite each
// other's save.
let queue: Promise<unknown> = Promise.resolve();
const change = (update: (list: LoginHistoryEntry[]) => LoginHistoryEntry[]) => {
  const task = queue.then(async () => {
    const next = update(await read());
    await AsyncStorage.setItem(LOGIN_HISTORY_KEY, JSON.stringify(next)).catch(() => undefined);
  });
  queue = task.catch(() => undefined);
  return task;
};

/** A login (or signup) on this phone. An earlier still-open login of the same account ends here:
 * logging in again replaces it. */
export const addLogin = (user: { id: number; name: string; email: string }) =>
  change((list) => {
    const now = Date.now();
    const closed = list.map((entry) =>
      entry.userId === user.id && entry.loggedOutAt === null ? { ...entry, loggedOutAt: now } : entry,
    );
    const entry: LoginHistoryEntry = {
      id: `${now}-${user.id}`,
      userId: user.id,
      name: user.name,
      email: user.email,
      deviceName: deviceName(),
      loggedInAt: now,
      loggedOutAt: null,
    };
    return [entry, ...closed].slice(0, MAX_ENTRIES);
  });

/** These accounts logged out on this phone. */
export const markLoggedOut = (userIds: number[]) =>
  change((list) => {
    if (userIds.length === 0) return list;
    const now = Date.now();
    return list.map((entry) =>
      userIds.includes(entry.userId) && entry.loggedOutAt === null ? { ...entry, loggedOutAt: now } : entry,
    );
  });

// The server's login time and this phone's clock can differ a little.
const SAME_LOGIN_MS = 2 * 60 * 1000;

/** Login activity → Select → Delete removed these logins (by their login time) on the server:
 * gone from this phone's list too, so the offline list doesn't bring them back. */
export const removeLogins = (userId: number, loggedInAts: number[]) =>
  change((list) => {
    if (loggedInAts.length === 0) return list;
    return list.filter(
      (entry) =>
        entry.userId !== userId ||
        !loggedInAts.some((time) => Math.abs(entry.loggedInAt - time) <= SAME_LOGIN_MS),
    );
  });

/** Newest first. With `userId`: only that account's logins (each user sees only their own). */
export const getLoginHistory = async (userId?: number): Promise<LoginHistoryEntry[]> => {
  await queue;
  const list = await read();
  return userId === undefined ? list : list.filter((entry) => entry.userId === userId);
};
