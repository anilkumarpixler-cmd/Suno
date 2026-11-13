import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AuthTokens, AuthUser } from '../services/authApi';

const SESSION_KEY = '@suno_auth_session';

export type AuthSession = AuthTokens & { user: AuthUser };

/** The saved login; null when signed out (or the entry can't be read). */
export const readAuthSession = async (): Promise<AuthSession | null> => {
  try {
    const value = await AsyncStorage.getItem(SESSION_KEY);
    if (!value) return null;
    const session = JSON.parse(value) as AuthSession;
    return session?.accessToken && session.user ? session : null;
  } catch {
    return null;
  }
};

export const saveAuthSession = (session: AuthSession) =>
  AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));

export const clearAuthSession = () => AsyncStorage.removeItem(SESSION_KEY).catch(() => undefined);
