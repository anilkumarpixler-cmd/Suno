import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { AuthUser, loginRequest, meRequest, signupRequest } from '../services/authApi';
import { clearAuthSession, readAuthSession, saveAuthSession } from '../storage/authSession';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

type AuthContextValue = {
  status: AuthStatus;
  user: AuthUser | null;
  login: (email: string, password: string) => Promise<void>;
  /** Creates the account, then logs in with it. */
  signup: (username: string, email: string, password: string) => Promise<void>;
  /** The only way a session ends: the user taps Log out. */
  logout: () => Promise<void>;
  /** Set right after a login / signup (not a restored session): the welcome splash shows it. */
  welcomeName: string | null;
  /** The welcome splash finished. */
  clearWelcome: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [welcomeName, setWelcomeName] = useState<string | null>(null);

  // A saved login stays signed in: no server check and no expiry, so the app never logs out
  // by itself (also offline).
  useEffect(() => {
    let mounted = true;
    void readAuthSession().then((session) => {
      if (!mounted) return;
      setUser(session?.user ?? null);
      setStatus(session ? 'signedIn' : 'signedOut');
    });
    return () => {
      mounted = false;
    };
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    const login = async (email: string, password: string) => {
      const tokens = await loginRequest(email.trim().toLowerCase(), password);
      const current = await meRequest(tokens.accessToken);
      await saveAuthSession({ ...tokens, user: current });
      setUser(current);
      setWelcomeName(current.username);
      setStatus('signedIn');
    };
    return {
      status,
      user,
      welcomeName,
      clearWelcome: () => setWelcomeName(null),
      login,
      signup: async (username, email, password) => {
        await signupRequest(username.trim(), email.trim().toLowerCase(), password);
        await login(email, password);
      },
      logout: async () => {
        await clearAuthSession();
        setUser(null);
        setWelcomeName(null);
        setStatus('signedOut');
      },
    };
  }, [status, user, welcomeName]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
};
