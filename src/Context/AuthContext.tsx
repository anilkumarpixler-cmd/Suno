import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AuthReply, AuthUser, loginRequest, signupRequest } from '../services/authApi';
import {
  onSessionExpired,
  onTokensRefreshed,
  revokeOnServer,
  setSessions,
  updateProfile,
} from '../services/authSession';
import { showToast } from '../components/Common/Toast';
import { setVoiceOwner } from '../services/deviceId';
import { EMPTY_VAULT, readVault, Vault, writeVault } from '../storage/authVault';

/** Accounts kept on one phone. */
export const MAX_ACCOUNTS = 5;

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

type AuthContextValue = {
  status: AuthStatus;
  user: AuthUser | null;
  /** Every account saved on this phone, newest login first (the active one included). */
  accounts: AuthUser[];
  /** `reactivate`: the user agreed to reactivate a deactivated account (a first try is refused
   * with an AuthError of status 409). */
  login: (email: string, password: string, reactivate?: boolean) => Promise<void>;
  /** Creates the account; the server signs it in straight away. */
  signup: (name: string, email: string, password: string) => Promise<void>;
  /** Logs out of the active account only: the next saved one becomes active, if any (returned);
   * with none left the app is signed out. */
  logout: () => Promise<AuthUser | null>;
  /** Makes a saved account the active one, without a password. */
  switchAccount: (userId: number) => Promise<void>;
  /** Edit account: a new name for the active account, saved on the server (PATCH /auth/me) and
   * then on this phone. Throws (AuthError) when the server can't save it. */
  renameAccount: (name: string) => Promise<void>;
  /** Login / Signup are open from Profile to add another account (the current one stays in). */
  addingAccount: boolean;
  /** False when the phone already keeps MAX_ACCOUNTS accounts. */
  startAddAccount: () => boolean;
  cancelAddAccount: () => void;
  /** Set right after a login / signup (not a restored session): the welcome splash shows it. */
  welcomeName: string | null;
  /** The welcome splash finished. */
  clearWelcome: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accounts, setAccounts] = useState<AuthUser[]>([]);
  const [welcomeName, setWelcomeName] = useState<string | null>(null);
  const [addingAccount, setAddingAccount] = useState(false);
  // The saved logins as last written: changes build on it, not on a render's copy.
  const vaultRef = useRef<Vault>(EMPTY_VAULT);

  /** Shows the active login. setSessions / setVoiceOwner first: every request after this (the
   * account's voices and stories) is made as that account. */
  const show = (vault: Vault) => {
    vaultRef.current = vault;
    const active = vault.sessions.find((session) => session.user.id === vault.activeId) ?? null;
    setSessions(vault.sessions, active?.user.id ?? null);
    setVoiceOwner(active?.user.id ?? null);
    setAccounts(vault.sessions.map((session) => session.user));
    setUser(active?.user ?? null);
    setStatus(active ? 'signedIn' : 'signedOut');
    return active?.user ?? null;
  };

  /** Saves the logins and shows the active one. */
  const apply = async (vault: Vault, removedIds: number[] = []) => {
    vaultRef.current = vault;
    let written = vault;
    await writeVault(written, removedIds).catch(() => undefined);
    // A refresh (or another change) came in while saving: save the latest copy too, so the phone
    // never keeps a cancelled refresh token.
    while (vaultRef.current !== written) {
      written = vaultRef.current;
      await writeVault(written).catch(() => undefined);
    }
    // The latest logins, with any tokens refreshed meanwhile (never the copy from the start).
    return show(vaultRef.current);
  };

  // A saved login stays signed in at app start, also offline: no server check here. An expired
  // access token is refreshed by the first request that needs it (authSession.ts).
  useEffect(() => {
    let mounted = true;
    void readVault().then((vault) => {
      if (!mounted) return;
      // The last active account, else the newest one saved.
      const active =
        vault.sessions.find((session) => session.user.id === vault.activeId) ?? vault.sessions[0];
      show({ ...vault, activeId: active?.user.id ?? null });
    });

    // A refresh saved new tokens: kept here too, so a later save never writes back the old,
    // now cancelled refresh token.
    const offRefreshed = onTokensRefreshed((userId, tokens) => {
      const vault = vaultRef.current;
      vaultRef.current = {
        ...vault,
        sessions: vault.sessions.map((session) =>
          session.user.id === userId ? { ...session, ...tokens } : session,
        ),
      };
    });
    // The server ended this login (refresh token expired or cancelled): it is removed like a
    // log out. The active one: the next saved account takes over, else the Login screen shows.
    const offExpired = onSessionExpired((userId) => {
      const vault = vaultRef.current;
      if (!vault.sessions.some((session) => session.user.id === userId)) return;
      const rest = vault.sessions.filter((session) => session.user.id !== userId);
      const activeId = vault.activeId === userId ? rest[0]?.user.id ?? null : vault.activeId;
      void apply({ activeId, sessions: rest }, [userId]);
    });
    return () => {
      mounted = false;
      offRefreshed();
      offExpired();
    };
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    /** Keeps the login the server just made and makes it the active account. */
    const signIn = async ({ tokens, user: current }: AuthReply) => {
      const others = vaultRef.current.sessions.filter((session) => session.user.id !== current.id);
      if (others.length >= MAX_ACCOUNTS) {
        revokeOnServer(tokens.refreshToken);
        throw new Error(`Up to ${MAX_ACCOUNTS} accounts. Log out of one first.`);
      }
      // Already saved: its tokens are replaced and it moves to the top.
      await apply({ activeId: current.id, sessions: [{ ...tokens, user: current }, ...others] });
      setWelcomeName(current.name);
      setAddingAccount(false);
    };
    return {
      status,
      user,
      accounts,
      welcomeName,
      clearWelcome: () => setWelcomeName(null),
      login: async (email, password, reactivate = false) => {
        const reply = await loginRequest(email.trim().toLowerCase(), password, reactivate);
        await signIn(reply);
        // The server ended a Deactivate / "Delete in 7 days" with this login.
        if (reply.restored === 'reactivated') {
          showToast('Welcome back! Your account is active again.', 'success');
        } else if (reply.restored === 'deletion_cancelled') {
          showToast('Account deletion cancelled.', 'success');
        }
      },
      signup: async (name, email, password) => {
        await signIn(await signupRequest(name.trim(), email.trim().toLowerCase(), password));
      },
      logout: async () => {
        const { activeId, sessions } = vaultRef.current;
        const leaving = sessions.find((session) => session.user.id === activeId);
        const rest = sessions.filter((session) => session.user.id !== activeId);
        revokeOnServer(leaving?.refreshToken);
        setWelcomeName(null);
        setAddingAccount(false);
        return apply(
          { activeId: rest[0]?.user.id ?? null, sessions: rest },
          activeId === null ? [] : [activeId],
        );
      },
      switchAccount: async (userId) => {
        const vault = vaultRef.current;
        if (userId === vault.activeId) return;
        if (!vault.sessions.some((session) => session.user.id === userId)) return;
        await apply({ ...vault, activeId: userId });
      },
      renameAccount: async (name) => {
        // Saved on the server first (throws when it can't be): then this phone keeps the name
        // exactly as the server saved it.
        const saved = await updateProfile(name);
        const vault = vaultRef.current;
        await apply({
          ...vault,
          sessions: vault.sessions.map((session) =>
            session.user.id === saved.id ? { ...session, user: { ...session.user, name: saved.name } } : session,
          ),
        });
      },
      addingAccount,
      startAddAccount: () => {
        if (vaultRef.current.sessions.length >= MAX_ACCOUNTS) return false;
        setAddingAccount(true);
        return true;
      },
      cancelAddAccount: () => setAddingAccount(false),
    };
  }, [status, user, accounts, welcomeName, addingAccount]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
};
