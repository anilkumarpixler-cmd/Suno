import { API_BASE_URL } from './apiConfig';

export type AuthUser = { id: number; name: string; email: string };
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

const postJson = (path: string, body: object) =>
  request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const toUser = (data: { id: number; name: string; email: string }): AuthUser => ({
  id: data.id,
  name: data.name,
  email: data.email,
});

const toReply = (data: {
  access_token: string;
  refresh_token: string;
  user: { id: number; name: string; email: string };
  account_restored?: AccountRestored | null;
}): AuthReply => ({
  tokens: { accessToken: data.access_token, refreshToken: data.refresh_token },
  user: toUser(data.user),
  restored: data.account_restored ?? null,
});

/** Creates the account; the server signs it in straight away. */
export const signupRequest = async (name: string, email: string, password: string) =>
  toReply(await postJson('/auth/signup', { name, email, password }));

/** A deactivated account, or one waiting to be deleted, answers status 409 (password was right;
 * `info.code` "deactivated" / "deletion_pending"). Sent again with `reactivate` once the user
 * agrees, it is reactivated (or its delete cancelled) and logged in. */
export const loginRequest = async (email: string, password: string, reactivate = false) =>
  toReply(await postJson('/auth/login', reactivate ? { email, password, reactivate } : { email, password }));

/** New tokens for an expired access token. The refresh token sent works only once. */
export const refreshRequest = async (refreshToken: string) =>
  toReply(await postJson('/auth/refresh', { refresh_token: refreshToken }));

/** Cancels the refresh token on the server (log out). */
export const logoutRequest = async (refreshToken: string) => {
  await postJson('/auth/logout', { refresh_token: refreshToken });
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
 * Returns that time (ISO). Wrong password: status 400. */
export const deleteAccountRequest = async (accessToken: string, password: string): Promise<string | null> => {
  const data = await request('/auth/delete-account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ password }),
  });
  return (data?.delete_after as string | null | undefined) ?? null;
};

/** The signed-in user's name and email. */
export const meRequest = async (accessToken: string): Promise<AuthUser> =>
  toUser(
    await request('/auth/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  );
