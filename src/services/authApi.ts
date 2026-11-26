import { API_BASE_URL } from './apiConfig';

export type AuthUser = { id: number; name: string; email: string };
export type AuthTokens = { accessToken: string; refreshToken: string };
/** What login, signup and refresh answer: new tokens and the signed-in user. */
export type AuthReply = { tokens: AuthTokens; user: AuthUser };

const SERVER_NOT_CONNECTED = 'Server not connected';

/** A failed request; `status` 0: the server was not reached. */
export class AuthError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** The server's message as one short line for the user. */
const readError = async (response: Response) => {
  try {
    const data = await response.json();
    if (typeof data.detail === 'string') return data.detail;
    // FastAPI field errors (422): the form already checks the fields, so keep it short.
    if (Array.isArray(data.detail)) return 'Please check the details';
  } catch {
    // Not JSON (a tunnel error page): fall through.
  }
  return response.status >= 500 ? 'Something went wrong. Please try again.' : SERVER_NOT_CONNECTED;
};

const request = async (path: string, init: RequestInit) => {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init);
  } catch {
    throw new AuthError(SERVER_NOT_CONNECTED, 0);
  }
  if (!response.ok) throw new AuthError(await readError(response), response.status);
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
}): AuthReply => ({
  tokens: { accessToken: data.access_token, refreshToken: data.refresh_token },
  user: toUser(data.user),
});

/** Creates the account; the server signs it in straight away. */
export const signupRequest = async (name: string, email: string, password: string) =>
  toReply(await postJson('/auth/signup', { name, email, password }));

export const loginRequest = async (email: string, password: string) =>
  toReply(await postJson('/auth/login', { email, password }));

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

/** The signed-in user's name and email. */
export const meRequest = async (accessToken: string): Promise<AuthUser> =>
  toUser(
    await request('/auth/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  );
