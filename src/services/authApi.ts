import { Platform } from 'react-native';
import { FileSystemUploadType, uploadAsync } from 'expo-file-system/legacy';
import { API_BASE_URL } from './apiConfig';
import { getDeviceId } from './deviceId';
import { deviceName, deviceType, type DeviceType } from './deviceInfo';

export type AuthUser = {
  id: number;
  name: string;
  email: string;
  /** The profile photo's path on the server ("/auth/avatars/<key>"); none: the first letter.
   * Kept as a path, so a new server address (tunnel) still finds it: see `avatarUri`. */
  avatarPath?: string | null;
};

/** The full address of a user's profile photo, or null (show the first letter). */
export const avatarUri = (user: { avatarPath?: string | null } | null | undefined): string | null =>
  user?.avatarPath ? `${API_BASE_URL}${user.avatarPath}` : null;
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
  } catch {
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

/** Sent with each login / signup: Security → Login activity shows which phone it was, and the
 * device id lets the server tell a new device (new-login alert) from this one logging in again. In
 * headers, so an older server simply ignores them; URL-encoded, as header values must be plain
 * ASCII (the name has "·"). */
const deviceHeaders = async () => ({
  'X-Device-Id': await getDeviceId(),
  'X-Device-Name': encodeURIComponent(deviceName()),
  'X-Device-Platform': Platform.OS,
  'X-Device-Type': deviceType(),
});

type ServerUser = { id: number; name: string; email: string; avatar_url?: string | null };

const toUser = (data: ServerUser): AuthUser => ({
  id: data.id,
  name: data.name,
  email: data.email,
  avatarPath: data.avatar_url || null,
});

const toReply = (data: {
  access_token: string;
  refresh_token: string;
  user: ServerUser;
  account_restored?: AccountRestored | null;
}): AuthReply => ({
  tokens: { accessToken: data.access_token, refreshToken: data.refresh_token },
  user: toUser(data.user),
  restored: data.account_restored ?? null,
});

/** Creates the account; the server signs it in straight away. */
export const signupRequest = async (name: string, email: string, password: string) =>
  toReply(await postJson('/auth/signup', { name, email, password }, await deviceHeaders()));

/** A deactivated account, or one waiting to be deleted, answers status 409 (password was right;
 * `info.code` "deactivated" / "deletion_pending"). Sent again with `reactivate` once the user
 * agrees, it is reactivated (or its delete cancelled) and logged in. */
export const loginRequest = async (email: string, password: string, reactivate = false) =>
  toReply(
    await postJson(
      '/auth/login',
      reactivate ? { email, password, reactivate } : { email, password },
      await deviceHeaders(),
    ),
  );

/** New tokens for an expired access token. The refresh token sent works only once. */
export const refreshRequest = async (refreshToken: string) =>
  toReply(await postJson('/auth/refresh', { refresh_token: refreshToken }));

/** Cancels the refresh token on the server (log out). */
export const logoutRequest = async (refreshToken: string) => {
  await postJson('/auth/logout', { refresh_token: refreshToken });
};

/** Forgot password, step 1: the server emails a 6-digit code (valid 10 minutes). An email without
 * an account: status 404 "This email is not registered", nothing is sent. Returns the server's line. */
export const forgotPasswordRequest = async (email: string): Promise<string> => {
  const data = await postJson('/auth/forgot-password', { email: email.trim() });
  return typeof data?.detail === 'string' ? data.detail : 'A reset code was sent to your email';
};

/** Forgot password → Verify code: checks the code with the server (not used up; Reset password
 * sends it again). Wrong / old code or too many tries: status 400 with the server's message. */
export const verifyResetCodeRequest = async (email: string, code: string) => {
  await postJson('/auth/verify-reset-code', { email: email.trim(), code });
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
 * `reason` (and `otherText` for "Other") is saved as the user's feedback. Returns that time (ISO).
 * Wrong password: status 400. */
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

/** One of the user's own logins, from the server (Security → Login activity). */
export type ServerLogin = {
  id: number;
  deviceName: string;
  platform: string | null;
  /** Phone, tablet or computer; null for older logins. */
  deviceType: DeviceType | null;
  /** The city ("Ludhiana, Punjab") when that phone allowed location; null otherwise. */
  location: string | null;
  /** ms since epoch. */
  loggedInAt: number;
  loggedOutAt: number | null;
  /** Still logged in. */
  active: boolean;
  /** This phone's login. */
  current: boolean;
};

/** The signed-in user's own logins on every phone, newest first. */
export const loginHistoryRequest = async (accessToken: string): Promise<ServerLogin[]> => {
  const data = await request('/auth/login-history', {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const time = (value: unknown) => (typeof value === 'string' ? new Date(value).getTime() : null);
  return (data?.logins ?? []).map(
    (item: {
      id: number;
      device_name: string;
      platform?: string | null;
      device_type?: string | null;
      location?: string | null;
      logged_in_at: string;
      logged_out_at?: string | null;
      active?: boolean;
      current?: boolean;
    }) => ({
      id: item.id,
      deviceName: item.device_name,
      platform: item.platform ?? null,
      deviceType:
        item.device_type === 'phone' || item.device_type === 'tablet' || item.device_type === 'computer'
          ? item.device_type
          : null,
      location: item.location || null,
      loggedInAt: time(item.logged_in_at) ?? 0,
      loggedOutAt: time(item.logged_out_at),
      active: Boolean(item.active),
      current: Boolean(item.current),
    }),
  );
};

/** Logs these logins of the signed-in user out, on whatever phone they are; true when this phone's
 * login was one of them. */
export const logoutLoginsRequest = async (accessToken: string, loginIds: number[]): Promise<boolean> => {
  const data = await request('/auth/login-history/logout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ login_ids: loginIds }),
  });
  return Boolean(data?.logged_out_current);
};

/** new: not answered yet; confirmed: "Yes, it's me"; denied: "Not my device" (logged out);
 * ended: that phone logged out before an answer. */
export type AlertStatus = 'new' | 'confirmed' | 'denied' | 'ended';

/** One of the account's new-login alerts (🔔 / Notifications), as the server keeps it: the same on
 * every phone of the account; `notified` is for this phone only. */
export type ServerLoginAlert = {
  /** The new login's id (the same id as in the login history and the server's push). */
  loginId: number;
  deviceName: string;
  /** That phone's city, when it allowed location (often known a few seconds after the login). */
  location: string | null;
  /** ms since epoch. */
  loggedInAt: number;
  status: AlertStatus;
  /** Notifications was opened while it showed (the 🔔 badge doesn't count it). */
  viewed: boolean;
  answeredAt: number | null;
  /** This phone already showed it as an Android notification. */
  notified: boolean;
};

const alertStatus = (value: unknown): AlertStatus =>
  value === 'confirmed' || value === 'denied' || value === 'ended' ? value : 'new';

/** The account's login alerts, newest first (never this phone's own login). */
export const loginAlertsRequest = async (accessToken: string, deviceId: string): Promise<ServerLoginAlert[]> => {
  const data = await request(`/auth/login-alerts?device_id=${encodeURIComponent(deviceId)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const time = (value: unknown) => (typeof value === 'string' ? new Date(value).getTime() : null);
  return (data?.alerts ?? []).map(
    (item: {
      login_id: number;
      device_name: string;
      location?: string | null;
      logged_in_at: string;
      status?: string;
      viewed?: boolean;
      answered_at?: string | null;
      notified?: boolean;
    }) => ({
      loginId: item.login_id,
      deviceName: item.device_name,
      location: item.location || null,
      loggedInAt: time(item.logged_in_at) ?? 0,
      status: alertStatus(item.status),
      viewed: Boolean(item.viewed),
      answeredAt: time(item.answered_at),
      notified: Boolean(item.notified),
    }),
  );
};

/** "Yes, it's me" / "Not my device" (that login is logged out). True when it was this phone's. */
export const answerLoginAlertRequest = async (
  accessToken: string,
  loginId: number,
  answer: 'confirmed' | 'denied',
): Promise<boolean> => {
  const data = await request('/auth/login-alerts/answer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ login_id: loginId, answer }),
  });
  return Boolean(data?.logged_out_current);
};

/** Sends `loginIds` to one of the alert lists' POST endpoints (viewed / remove). */
const loginAlertIdsRequest = async (accessToken: string, path: string, loginIds: number[]): Promise<void> => {
  await request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ login_ids: loginIds }),
  });
};

/** Notifications was opened while these showed: the 🔔 badge stops counting them. */
export const viewLoginAlertsRequest = (accessToken: string, loginIds: number[]) =>
  loginAlertIdsRequest(accessToken, '/auth/login-alerts/viewed', loginIds);

/** Notifications → swipe away. */
export const removeLoginAlertsRequest = (accessToken: string, loginIds: number[]) =>
  loginAlertIdsRequest(accessToken, '/auth/login-alerts/remove', loginIds);

/** Notifications → Clear all (alerts still waiting for an answer stay). */
export const clearLoginAlertsRequest = async (accessToken: string): Promise<void> => {
  await request('/auth/login-alerts/clear', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
};

/** This phone showed these alerts as Android notifications (never shown twice on it). */
export const notifiedLoginAlertsRequest = async (
  accessToken: string,
  loginIds: number[],
  deviceId: string,
): Promise<void> => {
  await request('/auth/login-alerts/notified', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ login_ids: loginIds, device_id: deviceId }),
  });
};

/** After login, location allowed: the city goes on this phone's own login (text only). */
export const loginLocationRequest = async (accessToken: string, location: string): Promise<void> => {
  await request('/auth/login-location', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ location }),
  });
};

/** This phone's Expo push token for the signed-in account: where the server sends a new-login
 * alert. `deviceId` is the same id logins send as X-Device-Id, so a phone is never warned about
 * its own login. */
export const pushTokenRequest = async (accessToken: string, token: string, deviceId: string): Promise<void> => {
  await request('/auth/push-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ token, device_id: deviceId }),
  });
};

/** My account → Take a Photo / Choose from Gallery: uploads the photo (a local file `uri`) as the
 * account's profile photo. Returns the account with its new photo. */
export const uploadAvatarRequest = async (accessToken: string, uri: string, type = 'image/jpeg'): Promise<AuthUser> => {
  const name = type === 'image/png' ? 'avatar.png' : type === 'image/webp' ? 'avatar.webp' : 'avatar.jpg';

  // Web: the picked photo is a blob / data URL; a real Blob in a FormData works with fetch.
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    const form = new FormData();
    form.append('file', blob, name);
    return toUser(
      await request('/auth/me/avatar', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      }),
    );
  }

  // Phone: the app's fetch is expo/fetch (Expo SDK 57), which can't send React Native's
  // { uri, name, type } file parts: it threw before sending, and that looked like "No internet".
  // expo-file-system's native uploader reads the file and sends it as multipart itself.
  let result: Awaited<ReturnType<typeof uploadAsync>>;
  try {
    result = await uploadAsync(`${API_BASE_URL}/auth/me/avatar`, uri, {
      httpMethod: 'PUT',
      uploadType: FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType: type,
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    // Not sent at all: offline, or the server isn't there.
    throw new AuthError(SERVER_NOT_CONNECTED, 0);
  }
  let data: { detail?: unknown } & Partial<ServerUser> = {};
  try {
    data = JSON.parse(result.body);
  } catch {
    // Not JSON (a tunnel's error page): handled by the status below.
  }
  if (result.status < 200 || result.status >= 300) {
    // The server's reason ("This file is not a photo"…); a 401 lets sendAsActive refresh and retry.
    const message =
      typeof data.detail === 'string'
        ? data.detail
        : result.status >= 500
          ? 'Something went wrong. Please try again.'
          : SERVER_NOT_CONNECTED;
    throw new AuthError(message, result.status);
  }
  return toUser(data as ServerUser);
};

/** My account → Remove image: back to the first letter. */
export const removeAvatarRequest = async (accessToken: string): Promise<AuthUser> =>
  toUser(
    await request('/auth/me/avatar', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  );

/** The signed-in user's name and email. */
export const meRequest = async (accessToken: string): Promise<AuthUser> =>
  toUser(
    await request('/auth/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  );
