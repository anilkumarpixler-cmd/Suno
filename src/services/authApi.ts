import { API_BASE_URL } from './apiConfig';

export type AuthUser = { id: number; username: string; email: string };
export type AuthTokens = { accessToken: string; refreshToken: string };

const SERVER_NOT_CONNECTED = 'Server not connected';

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
    throw new Error(SERVER_NOT_CONNECTED);
  }
  if (!response.ok) throw new Error(await readError(response));
  return response.json();
};

const postJson = (path: string, body: object) =>
  request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export const signupRequest = async (username: string, email: string, password: string) => {
  await postJson('/auth/signup', { username, email, password });
};

export const loginRequest = async (email: string, password: string): Promise<AuthTokens> => {
  const data = await postJson('/auth/login', { email, password });
  return { accessToken: data.access_token, refreshToken: data.refresh_token };
};

/** The signed-in user's name and email (asked once, right after login). */
export const meRequest = async (accessToken: string): Promise<AuthUser> => {
  const data = await request('/auth/me', {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return { id: data.id, username: data.username, email: data.email };
};
