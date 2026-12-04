import {
  AuthError,
  AuthTokens,
  AuthUser,
  changePasswordRequest,
  deactivateRequest,
  deleteAccountRequest,
  deleteAvatarRequest,
  loginHistoryRequest,
  logoutRequest,
  meRequest,
  pushTokenRequest,
  refreshRequest,
  secureAccountRequest,
  updateProfileRequest,
  uploadAvatarRequest,
} from './authApi';
import { saveTokens, type AuthSession } from '../storage/authVault';

// The tokens of every account saved on this phone, in memory. The app (AuthContext) and the home
// screen widget's player run in one JS runtime and share them, so a refresh made by one is used
// by the other: the server accepts each refresh token only once.

const tokensById = new Map<number, AuthTokens>();
let activeId: number | null = null;
// One refresh per account at a time: parallel requests that get a 401 wait for the same one.
const refreshing = new Map<number, Promise<boolean>>();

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

/** The `exp` (seconds) inside a JWT, or null when it can't be read. Not checked: only the server
 * can tell a valid token; this only says when it ends. */
const expiryOf = (token: string): number | null => {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const exp = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))).exp;
    return typeof exp === 'number' ? exp : null;
  } catch {
    return null;
  }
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
const sendAsActive = <T,>(call: (token: string) => Promise<T>): Promise<T> => sendAs(activeId, call);

/** sendAsActive for any saved account `userId`. */
const sendAs = async <T,>(userId: number | null, call: (token: string) => Promise<T>): Promise<T> => {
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
 * unless the user logs in again. The reason is saved on the server as feedback. Returns that time
 * (ISO). Throws an AuthError (400: wrong password). */
export const deleteAccount = (password: string, reason: string, otherText?: string) =>
  sendAsActive((token) => deleteAccountRequest(token, password, reason, otherText));

/** Sets the active account's profile picture from a JPEG on this phone. Returns the account with
 * its new picture link. Throws an AuthError (413: too big). */
export const uploadAvatar = (uri: string, type?: string) =>
  sendAsActive((token) => uploadAvatarRequest(token, uri, type));

/** Removes the active account's profile picture. */
export const removeAvatar = () => sendAsActive((token) => deleteAvatarRequest(token));

/** Saves this device's push token for every account logged in on it: a new login to any of them
 * is pushed here. Offline / an ended login: skipped (tried again on the next app start). */
export const registerPushToken = async (pushToken: string, deviceId: string) => {
  await Promise.all(
    [...tokensById.keys()].map((userId) =>
      sendAs(userId, (token) => pushTokenRequest(token, pushToken, deviceId)).catch(() => undefined),
    ),
  );
};

/** New-login alert → "No, secure my account" for the active account: every other login of it
 * ends on the server; this phone keeps going with the new tokens. Throws an AuthError. */
export const secureAccount = async () => {
  const userId = activeId;
  const reply = await sendAsActive((token) => secureAccountRequest(token));
  if (userId !== null) await keepNewTokens(userId, reply.tokens, reply.user);
};

/** Security → Login activity: the active account's own logins on every phone (the server's list). */
export const getServerLoginHistory = () => sendAsActive((token) => loginHistoryRequest(token));

/** Login activity / new-login alert → log logins out. The server can only end every login except
 * this phone's, so that is what happens (secureAccount); this phone stays logged in. Returns false:
 * this phone's login was not logged out. */
export const logoutServerLogins = async (_loginIds: number[]): Promise<boolean> => {
  await secureAccount();
  return false;
};

/** The account `userId` (any saved one, not only the active) as the server has it now: a fresh
 * picture link once the saved one ran out. Null offline or when that login has ended. */
export const fetchUser = async (userId: number): Promise<AuthUser | null> => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getFreshAccessToken(userId);
    if (!token) return null;
    try {
      return await meRequest(token);
    } catch (error) {
      if (!(error instanceof AuthError && error.status === 401)) return null;
      if (!(await refreshTokens(userId, token))) return null;
    }
  }
  return null;
};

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
