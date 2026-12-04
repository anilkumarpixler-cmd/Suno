import { File } from 'expo-file-system';
import { API_BASE_URL } from './apiConfig';
import { getDeviceFields, type DeviceType } from './deviceInfo';
import { locationField } from './loginLocation';

/** `avatarUrl`: a signed link to the profile picture (works 1 hour), null without one. Accounts
 * saved before pictures existed have none (undefined). `avatarPath` holds the same link (older
 * screens read that name). */
export type AuthUser = {
  id: number;
  name: string;
  email: string;
  avatarUrl?: string | null;
  avatarPath?: string | null;
};
type UserData = { id: number; name: string; email: string; avatar_url?: string | null };

/** The full address of a user's profile photo, or null (show the first letter). The server sends
 * a full signed link; a bare path ("/auth/…") gets the server address in front. */
export const avatarUri = (
  user: { avatarUrl?: string | null; avatarPath?: string | null } | null | undefined,
): string | null => {
  const link = user?.avatarUrl || user?.avatarPath || null;
  if (!link) return null;
  return /^https?:\/\//.test(link) ? link : `${API_BASE_URL}${link}`;
};
export type AuthTokens = { accessToken: string; refreshToken: string };
/** Login only: this login ended a Deactivate ("reactivated") or a "Delete in 7 days". */
export type AccountRestored = 'reactivated' | 'deletion_cancelled';
/** What login, signup and refresh answer: new tokens and the signed-in user. */
export type AuthReply = { tokens: AuthTokens; user: AuthUser; restored: AccountRestored | null };

const SERVER_NOT_CONNECTED = 'Server not connected';

/** Extra details some errors carry (a login to a deactivated account / one waiting to be deleted). */
export type AuthErrorInfo = { code?: string; deleteAfter?: string };

/** A failed request; `status` 0: the server was not reached. */
export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly info: AuthErrorInfo = {},
  ) {
    super(message);
  }
}

/** The server's message as one short line for the user (and its code, if it sent one). */
const readError = async (response: Response): Promise<{ message: string; info: AuthErrorInfo }> => {
  try {
    const data = await response.json();
    if (typeof data.detail === 'string') return { message: data.detail, info: {} };
    // FastAPI field errors (422): the form already checks the fields, so keep it short.
    if (Array.isArray(data.detail)) return { message: 'Please check the details', info: {} };
    // { code, message, delete_after? }: the login asks before reactivating / cancelling a delete.
    if (data.detail && typeof data.detail.message === 'string') {
      return {
        message: data.detail.message,
        info: { code: data.detail.code, deleteAfter: data.detail.delete_after },
      };
    }
  } catch {
    // Not JSON (a tunnel error page): fall through.
  }
  return {
    message: response.status >= 500 ? 'Something went wrong. Please try again.' : SERVER_NOT_CONNECTED,
    info: {},
  };
};

const request = async (path: string, init: RequestInit) => {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init);
  } catch (error) {
    // The user sees "Server not connected"; the real cause (offline, or a request the phone
    // couldn't even build) is logged while developing.
    if (__DEV__) console.warn(`[auth] ${path} failed before reaching the server:`, error);
    throw new AuthError(SERVER_NOT_CONNECTED, 0);
  }
  if (!response.ok) {
    const { message, info } = await readError(response);
    throw new AuthError(message, response.status, info);
  }
  return response.status === 204 ? null : response.json();
};

const postJson = (path: string, body: object, headers: Record<string, string> = {}) =>
  request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

const toUser = (data: UserData): AuthUser => ({
  id: data.id,
  name: data.name,
  email: data.email,
  avatarUrl: data.avatar_url ?? null,
  avatarPath: data.avatar_url ?? null,
});

const toReply = (data: {
  access_token: string;
  refresh_token: string;
  user: UserData;
  account_restored?: AccountRestored | null;
}): AuthReply => ({
  tokens: { accessToken: data.access_token, refreshToken: data.refresh_token },
  user: toUser(data.user),
  restored: data.account_restored ?? null,
});

/** Creates the account; the server signs it in straight away. This device is sent with it (the
 * server's login activity). */
export const signupRequest = async (name: string, email: string, password: string) =>
  toReply(
    await postJson('/auth/signup', {
      name,
      email,
      password,
      ...(await getDeviceFields()),
      ...(await locationField(true)),
    }),
  );

/** A deactivated account, or one waiting to be deleted, answers status 409 (password was right;
 * `info.code` "deactivated" / "deletion_pending"). Sent again with `reactivate` once the user
 * agrees, it is reactivated (or its delete cancelled) and logged in. A login from a device the
 * account never used makes the server alert the account (email, and a push to its other phones). */
export const loginRequest = async (email: string, password: string, reactivate = false) =>
  toReply(
    await postJson('/auth/login', {
      email,
      password,
      ...(reactivate ? { reactivate } : {}),
      ...(await getDeviceFields()),
      ...(await locationField(true)),
    }),
  );

/** New tokens for an expired access token. The refresh token sent works only once. The device is
 * sent too: a login from before login activity gets its row on the server then. */
export const refreshRequest = async (refreshToken: string) =>
  toReply(
    await postJson('/auth/refresh', {
      refresh_token: refreshToken,
      ...(await getDeviceFields()),
      // Never shows the permission popup: only sent when location was allowed earlier.
      ...(await locationField(false)),
    }),
  );

/** Saves this device's Expo push token for the account `accessToken` belongs to: where its
 * new-login alerts go. Not an Expo token: status 400. */
export const pushTokenRequest = async (accessToken: string, token: string, deviceId: string) => {
  await request('/auth/push-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ token, device_id: deviceId }),
  });
};

/** New-login alert → "No, secure my account": the server ends every other login of the account
 * and answers with new tokens for this one. */
export const secureAccountRequest = async (accessToken: string) =>
  toReply(
    await request('/auth/secure-account', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  );

/** Cancels the refresh token on the server (log out). */
export const logoutRequest = async (refreshToken: string) => {
  await postJson('/auth/logout', { refresh_token: refreshToken });
};

/** Forgot password, step 1: the server emails a 6-digit code (valid 10 minutes). It answers the
 * same for an email without an account, so the reply never tells whether one exists. Returns
 * the server's line. */
export const forgotPasswordRequest = async (email: string): Promise<string> => {
  const data = await postJson('/auth/forgot-password', { email: email.trim() });
  return typeof data?.detail === 'string' ? data.detail : 'A reset code was sent to your email';
};

/** Forgot password, step 2: the code from the email and the new password. Every login of the
 * account ends (also on this phone): the user logs in again. Wrong / old code: status 400. */
export const resetPasswordRequest = async (email: string, code: string, newPassword: string): Promise<string> => {
  const data = await postJson('/auth/reset-password', {
    email: email.trim(),
    code,
    new_password: newPassword,
  });
  return typeof data?.detail === 'string' ? data.detail : 'Password changed. Please log in with your new password.';
};

/** Changes the password of the account `accessToken` belongs to. The server ends every other login
 * of that account and answers with new tokens for this one. Wrong current password: status 400. */
export const changePasswordRequest = async (
  accessToken: string,
  currentPassword: string,
  newPassword: string,
) =>
  toReply(
    await request('/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    }),
  );

/** Saves a new name for the account `accessToken` belongs to; returns the account as saved
 * (spaces tidied). Too short: status 400. */
export const updateProfileRequest = async (accessToken: string, name: string): Promise<AuthUser> =>
  toUser(
    await request('/auth/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ name }),
    }),
  );

/** My account → Deactivate: the server ends every login of the account until it logs in again. */
export const deactivateRequest = async (accessToken: string) => {
  await request('/auth/deactivate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
};

/** My account → Delete account: deleted permanently after 7 days unless the user logs in again.
 * `reason` (and `otherText` for "Other") is saved on the server as feedback.
 * Returns that time (ISO). Wrong password: status 400. */
export const deleteAccountRequest = async (
  accessToken: string,
  password: string,
  reason: string,
  otherText?: string,
): Promise<string | null> => {
  const data = await request('/auth/delete-account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(otherText ? { password, reason, other_text: otherText } : { password, reason }),
  });
  return (data?.delete_after as string | null | undefined) ?? null;
};

/** Sets or replaces the profile picture with the photo at `uri` (on this phone). Returns the
 * account with its new `avatarUrl`. Too big: status 413; not a picture: 400 / 415. */
export const uploadAvatarRequest = async (accessToken: string, uri: string, _type = 'image/jpeg'): Promise<AuthUser> => {
  const form = new FormData();
  // A File, not React Native's { uri, name, type }: Expo's fetch (the global fetch in Expo 57) can't
  // send that shape and throws before the request leaves the phone. File gives it the bytes, the
  // file name and the type.
  form.append('file', new File(uri));
  return toUser(
    await request('/auth/me/avatar', {
      method: 'POST',
      // No Content-Type: fetch adds multipart/form-data with its boundary.
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    }),
  );
};

/** Removes the profile picture (no picture: still fine). */
export const deleteAvatarRequest = async (accessToken: string) => {
  await request('/auth/me/avatar', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
};

/** One of the user's own logins, from the server (Security → Login activity). */
export type ServerLogin = {
  id: number;
  deviceName: string;
  platform: string | null;
  /** Phone, tablet or computer; the server doesn't keep it, so null. */
  deviceType: DeviceType | null;
  /** The city ("Ludhiana, Punjab"), from the phone or the login's IP; null if unknown. */
  location: string | null;
  /** ms since epoch. */
  loggedInAt: number;
  loggedOutAt: number | null;
  /** Still logged in. */
  active: boolean;
  /** This phone's login. */
  current: boolean;
};

/** The signed-in user's own latest logins on every phone, newest first (GET /auth/login-activity). */
export const loginHistoryRequest = async (accessToken: string): Promise<ServerLogin[]> => {
  const data = await request('/auth/login-activity', {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const time = (value: unknown) => (typeof value === 'string' ? new Date(value).getTime() : null);
  const rows: {
    id: number;
    device_name: string;
    platform?: string | null;
    location?: string | null;
    logged_in_at: string;
    logged_out_at?: string | null;
    current?: boolean;
  }[] = Array.isArray(data) ? data : [];
  return rows.map((item) => ({
    id: item.id,
    deviceName: item.device_name,
    platform: item.platform ?? null,
    deviceType: null,
    location: item.location || null,
    loggedInAt: time(item.logged_in_at) ?? 0,
    loggedOutAt: time(item.logged_out_at),
    active: !item.logged_out_at,
    current: Boolean(item.current),
  }));
};

/** The signed-in user's name, email and picture link. */
export const meRequest = async (accessToken: string): Promise<AuthUser> =>
  toUser(
    await request('/auth/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  );
