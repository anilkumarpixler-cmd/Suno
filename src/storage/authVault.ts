import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AuthTokens, AuthUser } from '../services/authApi';

// ---------------------------------------------------------------------------------------------
// Login storage: expo-secure-store only (Keychain on iOS, Keystore on Android), never AsyncStorage.
// Several accounts can be saved on the phone; one of them is active. Login adds (or refreshes)
// an account, app start reads them, logout removes only the active one. Without SecureStore (web,
// or a build without its native part) nothing is saved: the login lasts while the app / tab runs.
// ---------------------------------------------------------------------------------------------

type SecureStoreModule = typeof import('expo-secure-store');

// Loaded here, not imported at the top: an app built before expo-secure-store was added has no
// native part for it, and the import would throw and stop the whole app at launch. Such a build
// saves no login (log in after each start) until the next native build.
const loadSecureStore = (): SecureStoreModule | null => {
  if (Platform.OS === 'web') return null;
  try {
    return require('expo-secure-store') as SecureStoreModule;
  } catch {
    if (__DEV__) console.warn('expo-secure-store is not in this build: rebuild the app (npx expo run:android).');
    return null;
  }
};

const SecureStore = loadSecureStore();

// Each value under its own SecureStore key, far below its 2 KB limit: the account list (users
// only), the active id, and each account's tokens.
const ACCOUNTS_KEY = 'suno_auth_accounts';
const ACTIVE_KEY = 'suno_auth_active';
const accessKey = (id: number) => `suno_auth_access_token_${id}`;
const refreshKey = (id: number) => `suno_auth_refresh_token_${id}`;
// Where builds without SecureStore kept every login (AsyncStorage, not encrypted). Only read once
// to move it into SecureStore, then deleted; never written any more.
const INSECURE_ACCOUNTS_KEY = '@suno_auth_accounts';

// The single login of builds before accounts: read once and moved into the list above.
const OLD_ACCESS_TOKEN_KEY = 'suno_auth_access_token';
const OLD_REFRESH_TOKEN_KEY = 'suno_auth_refresh_token';
const OLD_USER_KEY = 'suno_auth_user';
const OLD_SECURE_KEYS = [OLD_ACCESS_TOKEN_KEY, OLD_REFRESH_TOKEN_KEY, OLD_USER_KEY];
// Where even older builds kept that login (AsyncStorage).
const LEGACY_SESSION_KEY = '@suno_auth_session';

export type AuthSession = AuthTokens & { user: AuthUser };
type SavedSession = { user?: AuthUser } & Partial<AuthTokens>;
/** Every saved login, newest first, and which one is in use (null: signed out). */
export type Vault = { activeId: number | null; sessions: AuthSession[] };

export const EMPTY_VAULT: Vault = { activeId: null, sessions: [] };

/** A user as saved: builds before the server's rename saved `username` instead of `name`. */
const toUser = (saved: AuthUser & { username?: string }): AuthUser => ({
  id: saved.id,
  name: saved.name ?? saved.username ?? '',
  email: saved.email,
  avatarPath: saved.avatarPath ?? null,
});

const readLegacy = async (): Promise<SavedSession | null> => {
  const value = await AsyncStorage.getItem(LEGACY_SESSION_KEY);
  return value ? (JSON.parse(value) as SavedSession) : null;
};

/** The single login an older build saved (its SecureStore keys, else AsyncStorage), if any. */
const readOldSession = async (): Promise<AuthSession | null> => {
  const [accessToken, refreshToken, user] = SecureStore
    ? await Promise.all(OLD_SECURE_KEYS.map((key) => SecureStore.getItemAsync(key)))
    : [null, null, null];
  if (accessToken && user) {
    return { accessToken, refreshToken: refreshToken ?? '', user: toUser(JSON.parse(user)) };
  }
  const legacy = await readLegacy();
  const legacyToken = legacy?.accessToken || accessToken;
  if (!legacy?.user || !legacyToken) return null;
  return {
    accessToken: legacyToken,
    refreshToken: legacy.refreshToken || refreshToken || '',
    user: toUser(legacy.user),
  };
};

const clearOldSession = async () => {
  const store = SecureStore;
  if (store) {
    await Promise.all(OLD_SECURE_KEYS.map((key) => store.deleteItemAsync(key).catch(() => undefined)));
  }
  await AsyncStorage.removeItem(LEGACY_SESSION_KEY).catch(() => undefined);
};

/** The logins an older build kept in AsyncStorage (not encrypted), if any. */
const readInsecureVault = async (): Promise<Vault | null> => {
  try {
    const value = await AsyncStorage.getItem(INSECURE_ACCOUNTS_KEY);
    if (!value) return null;
    const vault = JSON.parse(value) as Vault;
    return { ...vault, sessions: vault.sessions.map((session) => ({ ...session, user: toUser(session.user) })) };
  } catch {
    return null;
  }
};

/** No tokens left unencrypted: the AsyncStorage copies of older builds go. */
const removeInsecureCopies = () =>
  AsyncStorage.multiRemove([INSECURE_ACCOUNTS_KEY, LEGACY_SESSION_KEY]).catch(() => undefined);

/** Saves every login; `removedIds`: accounts logged out, whose tokens go too. No SecureStore:
 * nothing is saved (the login stays in memory while the app runs). */
export const writeVault = async (vault: Vault, removedIds: number[] = []) => {
  const store = SecureStore;
  if (!store) return;
  for (const session of vault.sessions) {
    await store.setItemAsync(accessKey(session.user.id), session.accessToken);
    await store.setItemAsync(refreshKey(session.user.id), session.refreshToken ?? '');
  }
  await store.setItemAsync(ACCOUNTS_KEY, JSON.stringify(vault.sessions.map((session) => session.user)));
  await store.setItemAsync(ACTIVE_KEY, vault.activeId === null ? '' : String(vault.activeId));
  await Promise.all(
    removedIds.flatMap((id) => [
      store.deleteItemAsync(accessKey(id)).catch(() => undefined),
      store.deleteItemAsync(refreshKey(id)).catch(() => undefined),
    ]),
  );
};

/** New tokens of one saved account (a refresh): the old refresh token no longer works on the
 * server, so it is replaced on the phone at once. */
export const saveTokens = async (userId: number, tokens: AuthTokens) => {
  const store = SecureStore;
  if (!store) return;
  await store.setItemAsync(accessKey(userId), tokens.accessToken);
  await store.setItemAsync(refreshKey(userId), tokens.refreshToken);
};

const readSavedVault = async (): Promise<Vault | null> => {
  const store = SecureStore;
  if (!store) return null;
  const accounts = await store.getItemAsync(ACCOUNTS_KEY);
  if (!accounts) return null;
  const users = (JSON.parse(accounts) as AuthUser[]).map(toUser);
  const activeValue = await store.getItemAsync(ACTIVE_KEY);
  const sessions: AuthSession[] = [];
  for (const user of users) {
    const [accessToken, refreshToken] = await Promise.all([
      store.getItemAsync(accessKey(user.id)),
      store.getItemAsync(refreshKey(user.id)),
    ]);
    // An account whose token is gone can't be used: left out (log in to it again).
    if (accessToken) sessions.push({ accessToken, refreshToken: refreshToken ?? '', user });
  }
  const activeId = activeValue ? Number(activeValue) : null;
  return { activeId: Number.isFinite(activeId) ? activeId : null, sessions };
};

/** App start: every saved login. The first start after an update moves an older login into
 * SecureStore (and deletes the old copy), so the user stays logged in. */
export const readVault = async (): Promise<Vault> => {
  try {
    // Web, or a build without SecureStore: nothing is saved, and no old copy is kept unencrypted.
    if (!SecureStore) {
      await removeInsecureCopies();
      return EMPTY_VAULT;
    }
    const saved = await readSavedVault();
    if (saved) {
      await removeInsecureCopies();
      return saved;
    }
    // Logins a build without SecureStore kept in AsyncStorage: moved into SecureStore once.
    const insecure = await readInsecureVault();
    if (insecure) {
      await writeVault(insecure);
      await removeInsecureCopies();
      return insecure;
    }
    const old = await readOldSession();
    if (!old) return EMPTY_VAULT;
    const vault: Vault = { activeId: old.user.id, sessions: [old] };
    await writeVault(vault);
    await clearOldSession();
    return vault;
  } catch {
    return EMPTY_VAULT;
  }
};

/** The account app start would restore (the last active one, else the newest), with every saved
 * login, or null signed out. Read only, nothing is written: for the home screen widget's player,
 * which plays a story with no Suno screen (and so without AuthProvider). */
export const readActiveSession = async (): Promise<{ active: AuthSession; vault: Vault } | null> => {
  try {
    const vault = await readSavedVault();
    if (!vault) return null;
    const active =
      vault.sessions.find((session) => session.user.id === vault.activeId) ?? vault.sessions[0];
    return active ? { active, vault } : null;
  } catch {
    return null;
  }
};
