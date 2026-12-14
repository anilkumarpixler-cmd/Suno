import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AuthError,
  AuthTokens,
  AuthUser,
  answerLoginAlertRequest,
  changePasswordRequest,
  clearLoginAlertsRequest,
  loginAlertsRequest,
  notifiedLoginAlertsRequest,
  removeLoginAlertsRequest,
  viewLoginAlertsRequest,
  deactivateRequest,
  deleteAccountRequest,
  loginHistoryRequest,
  loginLocationRequest,
  removeAvatarRequest,
  uploadAvatarRequest,
  logoutLoginsRequest,
  logoutRequest,
  pushTokenRequest,
  refreshRequest,
  updateProfileRequest,
  type ServerLogin,
} from './authApi';
import { saveTokens, type AuthSession } from '../storage/authVault';

// The tokens of every account saved on this phone, in memory. The app (AuthContext) and the home
// screen widget's player run in one JS runtime and share them, so a refresh made by one is used
// by the other: the server accepts each refresh token only once.

const tokensById = new Map<number, AuthTokens>();
let activeId: number | null = null;
// One refresh per account at a time: parallel requests that get a 401 wait for the same one.
const refreshing = new Map<number, Promise<boolean>>();

// The server's login list is asked for by several callers at once (the 5 s own-login check, the 🔔
// check, Security, Login activity): one request is shared while it is on its way, and its answer is
// used again for a moment (shorter than the 5 s check, so that check still asks the server each time).
const HISTORY_REUSE_MS = 4_000;
const historyInFlight = new Map<number, Promise<ServerLogin[]>>();
const historyCache = new Map<number, { logins: ServerLogin[]; at: number }>();
// Bumped when the list changed on the server (log out / delete, city sent, password change) or the
// account changed: an answer asked for before that is neither shared nor kept.
let historyGeneration = 0;

const forgetLoginHistory = () => {
  historyGeneration += 1;
  historyInFlight.clear();
  historyCache.clear();
};

type RefreshedListener = (userId: number, tokens: AuthTokens, user: AuthUser) => void;
type ExpiredListener = (userId: number) => void;
const refreshedListeners = new Set<RefreshedListener>();
const expiredListeners = new Set<ExpiredListener>();

/** Every saved login and the one in use (null: signed out). Set before the requests made as it. */
export const setSessions = (sessions: AuthSession[], active: number | null) => {
  tokensById.clear();
  for (const session of sessions) {
    tokensById.set(session.user.id, {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    });
  }
  // Another account in use (or signed out): its list is never answered from the old one's.
  if (active !== activeId) forgetLoginHistory();
  activeId = active;
};

/** The account requests are made as now (null: signed out). */
export const getActiveUserId = () => activeId;

/** The access token of `userId` (default: the active account), if it is logged in. */
export const getAccessToken = (userId: number | null = activeId) =>
  userId === null ? undefined : tokensById.get(userId)?.accessToken;

// A token this close to its end counts as expired: it could run out while the request travels.
const EXPIRY_MARGIN_S = 30;
// False once a token straight from the server already looked expired: the phone's clock is off,
// so expiry is left to the server (a 401, then a refresh) instead of refreshing before every call.
let clockTrusted = true;

/** The claims inside a JWT, or null when they can't be read. Not checked: only the server can tell
 * a valid token; this only reads what it says. */
const claimsOf = (token: string): Record<string, unknown> | null => {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims: unknown = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
    return claims && typeof claims === 'object' ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/** The `exp` (seconds) inside a JWT: when it ends. */
const expiryOf = (token: string): number | null => {
  const exp = claimsOf(token)?.exp;
  return typeof exp === 'number' ? exp : null;
};

/** The server's id of `userId`'s login on this phone (`sid` in its tokens; the same after a
 * refresh, a new one for every login), or null when it isn't known. */
export const getLoginId = (userId: number | null = activeId): number | null => {
  const token = getAccessToken(userId);
  const sid = token ? claimsOf(token)?.sid : undefined;
  return typeof sid === 'number' ? sid : null;
};

const isExpiring = (token: string) => {
  const exp = expiryOf(token);
  return exp !== null && exp - EXPIRY_MARGIN_S <= Date.now() / 1000;
};

/** The access token of `userId` to send now. An expired one (an account not used for a while, e.g.
 * just switched to) is refreshed first, so the request doesn't fail with a 401 and get sent again.
 * Offline the old token is returned (the request then fails as before). */
export const getFreshAccessToken = async (userId: number | null = activeId) => {
  const token = getAccessToken(userId);
  if (userId === null || !token || !clockTrusted || !isExpiring(token)) return token;
  await refreshTokens(userId, token);
  return getAccessToken(userId);
};

/** New tokens the server just made for `userId` (a refresh or a password change): used, saved and
 * passed on at once, because the refresh token they replace no longer works on the server. False
 * when the account was logged out meanwhile (they are not kept). */
const keepNewTokens = async (userId: number, tokens: AuthTokens, user: AuthUser) => {
  if (!tokensById.has(userId)) return false;
  if (isExpiring(tokens.accessToken)) clockTrusted = false;
  tokensById.set(userId, tokens);
  await saveTokens(userId, tokens).catch(() => undefined);
  refreshedListeners.forEach((listener) => listener(userId, tokens, user));
  return true;
};

/** After a 401 with `usedToken`: true when `userId` has a newer access token to retry with. False
 * offline (the login is kept) or when the server ends the login (expired listeners are told). */
export const refreshTokens = (userId: number, usedToken: string | undefined): Promise<boolean> => {
  const current = tokensById.get(userId);
  if (!current) return Promise.resolve(false);
  // Another request refreshed meanwhile: its new token is used.
  if (usedToken && current.accessToken !== usedToken) return Promise.resolve(true);
  const running = refreshing.get(userId);
  if (running) return running;

  const task = (async () => {
    try {
      const { tokens, user } = await refreshRequest(current.refreshToken);
      return keepNewTokens(userId, tokens, user);
    } catch (error) {
      // 401: the refresh token is expired or cancelled, so this login has ended (log in again).
      // Anything else (offline, server error): the login is kept for the next try.
      if (error instanceof AuthError && error.status === 401 && tokensById.delete(userId)) {
        expiredListeners.forEach((listener) => listener(userId));
      }
      return false;
    } finally {
      refreshing.delete(userId);
    }
  })();
  refreshing.set(userId, task);
  return task;
};

/** Changes the active account's password. The server ends its logins on other phones; this one
 * keeps going with the new tokens. An expired access token is refreshed once and the change sent
 * again. Throws an AuthError (400: wrong current password). */
export const changePassword = async (currentPassword: string, newPassword: string) => {
  const userId = activeId;
  if (userId === null) throw new AuthError('Please log in again', 401);
  const send = async () => {
    const token = await getFreshAccessToken(userId);
    if (!token) throw new AuthError('Please log in again', 401);
    try {
      return await changePasswordRequest(token, currentPassword, newPassword);
    } catch (error) {
      if (error instanceof AuthError && error.status === 401) {
        if (await refreshTokens(userId, token)) return null;
      }
      throw error;
    }
  };
  const reply = (await send()) ?? (await send());
  if (!reply) throw new AuthError('Please log in again', 401);
  // Other phones were logged out: the next list comes from the server.
  forgetLoginHistory();
  await keepNewTokens(userId, reply.tokens, reply.user);
};

/** Saves a new name for the active account on the server (every phone and the next login show
 * it). An expired access token is refreshed once and the change sent again. Returns the account as
 * the server saved it; throws an AuthError (status 0: server not reached). */
export const updateProfile = async (name: string): Promise<AuthUser> => {
  const userId = activeId;
  if (userId === null) throw new AuthError('Please log in again', 401);
  const send = async () => {
    const token = await getFreshAccessToken(userId);
    if (!token) throw new AuthError('Please log in again', 401);
    try {
      return await updateProfileRequest(token, name);
    } catch (error) {
      if (error instanceof AuthError && error.status === 401) {
        if (await refreshTokens(userId, token)) return null;
      }
      throw error;
    }
  };
  const user = (await send()) ?? (await send());
  if (!user) throw new AuthError('Please log in again', 401);
  return user;
};

/** Sends `call` with the active account's access token; an expired one is refreshed once and the
 * call sent again. Throws an AuthError (status 0: server not reached). */
const sendAsActive = async <T,>(call: (token: string) => Promise<T>): Promise<T> => {
  const userId = activeId;
  if (userId === null) throw new AuthError('Please log in again', 401);
  const send = async (): Promise<{ value: T } | null> => {
    const token = await getFreshAccessToken(userId);
    if (!token) throw new AuthError('Please log in again', 401);
    try {
      return { value: await call(token) };
    } catch (error) {
      if (error instanceof AuthError && error.status === 401) {
        if (await refreshTokens(userId, token)) return null;
      }
      throw error;
    }
  };
  const result = (await send()) ?? (await send());
  if (!result) throw new AuthError('Please log in again', 401);
  return result.value;
};

/** My account → Deactivate on the server: every login of the account ends (this phone then logs
 * out). Logging in again reactivates it. */
export const deactivateAccount = () => sendAsActive((token) => deactivateRequest(token));

/** My account → Delete account on the server, after checking the password: deleted after 7 days
 * unless the user logs in again. Returns that time (ISO). Throws an AuthError (400: wrong password). */
export const deleteAccount = (password: string, reason: string, otherText?: string) =>
  sendAsActive((token) => deleteAccountRequest(token, password, reason, otherText));

/** This login ended on the server while its tokens still work (a password change on another
 * phone, "Not my device", Login activity → log out): logged out here at once, as when a refresh is
 * refused, instead of when the access token runs out (up to 10 minutes). */
const endLoginHere = (userId: number) => {
  forgetLoginHistory();
  if (tokensById.delete(userId)) expiredListeners.forEach((listener) => listener(userId));
};

// The server's login list holds the account's newest logins only (suno-tts login_activity.recent).
const SERVER_HISTORY_LIMIT = 20;

// The logins of this phone already seen in the server's list, per account (kept on the phone, so
// a phone logged out while Suno was closed leaves as soon as it opens). A login only counts as
// deleted once it was seen: right after a login the server answers before it has saved it, so for
// a moment the new login isn't in the list yet (both earlier versions logged out there).
const seenKey = (userId: number) => `@suno_own_login_seen:${userId}`;
const seenLogins = new Map<number, number>();

const getSeenLogin = async (userId: number): Promise<number | null> => {
  const cached = seenLogins.get(userId);
  if (cached !== undefined) return cached;
  const saved = Number(await AsyncStorage.getItem(seenKey(userId)).catch(() => null));
  return Number.isInteger(saved) && saved > 0 ? saved : null;
};

const setSeenLogin = (userId: number, loginId: number) => {
  if (seenLogins.get(userId) === loginId) return;
  seenLogins.set(userId, loginId);
  void AsyncStorage.setItem(seenKey(userId), String(loginId)).catch(() => undefined);
};

/** This phone's login `loginId` has ended, by the server's list: marked logged out (a password
 * change on another phone), or gone from it after it was seen there (Login activity → Log out,
 * "Not my device": the server deletes those rows). Gone also needs the list to be one that would
 * show it: login ids grow with time, so one newer than the list's oldest, or any while the list
 * isn't full. An older login past the list's end is never taken as ended (its refresh tells). */
const loginEnded = async (userId: number, loginId: number, logins: ServerLogin[]) => {
  const own = logins.find((login) => login.id === loginId);
  if (own) {
    setSeenLogin(userId, loginId);
    return !own.active;
  }
  if ((await getSeenLogin(userId)) !== loginId) return false;
  if (logins.length < SERVER_HISTORY_LIMIT) return true;
  return loginId > Math.min(...logins.map((login) => login.id));
};

const fetchServerLoginHistory = async (userId: number | null) => {
  const logins = await sendAsActive((token) => loginHistoryRequest(token));
  // An older token without a login id is never taken as ended.
  const loginId = getLoginId(userId);
  if (userId !== null && loginId !== null && (await loginEnded(userId, loginId, logins))) {
    endLoginHere(userId);
    throw new AuthError('Please log in again', 401);
  }
  return logins;
};

/** Security → Login activity: the active account's own logins on every phone (the server's list).
 * Also the check that this phone's own login is still going (every 5 s while Suno is open,
 * useOwnLoginCheck; the 🔔 check): when it has ended, the account logs out and this throws (401). */
export const getServerLoginHistory = async () => {
  const userId = activeId;
  if (userId === null) return fetchServerLoginHistory(userId);
  const cached = historyCache.get(userId);
  if (cached && Date.now() - cached.at < HISTORY_REUSE_MS) return cached.logins;
  const running = historyInFlight.get(userId);
  if (running) return running;

  const generation = historyGeneration;
  const task = fetchServerLoginHistory(userId)
    .then((logins) => {
      if (generation === historyGeneration) historyCache.set(userId, { logins, at: Date.now() });
      return logins;
    })
    .finally(() => {
      if (historyInFlight.get(userId) === task) historyInFlight.delete(userId);
    });
  historyInFlight.set(userId, task);
  return task;
};

/** Is this phone's login still going? Logged out here at once when another phone logged it out
 * (Login activity → Log out, "Log out all other devices", "Not my device", a password change).
 * Quiet offline. */
export const checkOwnLogin = async () => {
  if (activeId === null) return;
  await getServerLoginHistory().catch(() => undefined);
};

/** Logs these logins out (Recent logins → Select → Log out). True when this phone's login was one
 * of them: the caller then logs out here too. */
export const logoutServerLogins = (loginIds: number[]) =>
  sendAsActive((token) => logoutLoginsRequest(token, loginIds)).finally(forgetLoginHistory);

/** My account → the active account's profile photo: upload one (a local file) or remove it.
 * Returns the account as the server saved it. */
export const uploadAvatar = (uri: string, type?: string) =>
  sendAsActive((token) => uploadAvatarRequest(token, uri, type));
export const removeAvatar = () => sendAsActive((token) => removeAvatarRequest(token));

/** Home → 🔔 / Notifications: the active account's login alerts, kept on the server (the same on
 * every phone of the account; `notified` is for `deviceId`, this phone). */
export const getServerLoginAlerts = (deviceId: string) =>
  sendAsActive((token) => loginAlertsRequest(token, deviceId));

/** "Yes, it's me" / "Not my device" (denied: that login is logged out, as Login activity does).
 * True when it was this phone's own login: the caller then logs out here too. */
export const answerServerLoginAlert = (loginId: number, answer: 'confirmed' | 'denied') =>
  sendAsActive((token) => answerLoginAlertRequest(token, loginId, answer)).finally(() => {
    if (answer === 'denied') forgetLoginHistory();
  });

export const viewServerLoginAlerts = (loginIds: number[]) =>
  sendAsActive((token) => viewLoginAlertsRequest(token, loginIds));

export const removeServerLoginAlerts = (loginIds: number[]) =>
  sendAsActive((token) => removeLoginAlertsRequest(token, loginIds));

export const clearServerLoginAlerts = () => sendAsActive((token) => clearLoginAlertsRequest(token));

export const notifiedServerLoginAlerts = (loginIds: number[], deviceId: string) =>
  sendAsActive((token) => notifiedLoginAlertsRequest(token, loginIds, deviceId));

/** After login, location allowed: this login's city for Login activity. */
export const sendLoginLocation = (location: string) =>
  sendAsActive((token) => loginLocationRequest(token, location)).finally(forgetLoginHistory);

/** This phone's push token for the active account (new-login alerts reach it with Suno closed). */
export const sendPushToken = (token: string, deviceId: string) =>
  sendAsActive((accessToken) => pushTokenRequest(accessToken, token, deviceId));

/** Cancels a refresh token on the server (log out). Offline it simply runs out there. */
export const revokeOnServer = (refreshToken: string | undefined) => {
  if (refreshToken) void logoutRequest(refreshToken).catch(() => undefined);
};

export const onTokensRefreshed = (listener: RefreshedListener) => {
  refreshedListeners.add(listener);
  return () => {
    refreshedListeners.delete(listener);
  };
};

export const onSessionExpired = (listener: ExpiredListener) => {
  expiredListeners.add(listener);
  return () => {
    expiredListeners.delete(listener);
  };
};
