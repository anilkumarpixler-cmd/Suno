import AsyncStorage from '@react-native-async-storage/async-storage';

// The X-Device-Id header is this phone's random id: the server streams one story at a time per
// phone. Voices come from the login (the Authorization header, authSession.ts).
const DEVICE_ID_STORAGE_KEY = '@suno_device_id';

const newDeviceId = () =>
  `${Date.now().toString(16)}${Array.from({ length: 4 }, () =>
    Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0'),
  ).join('')}`;

let deviceIdPromise: Promise<string> | null = null;

/** Made once on first launch and kept; the first call's promise is shared, so it is never made twice. */
export const getDeviceId = () => {
  deviceIdPromise ??= (async () => {
    const saved = await AsyncStorage.getItem(DEVICE_ID_STORAGE_KEY).catch(() => null);
    if (saved) return saved;
    const id = newDeviceId();
    await AsyncStorage.setItem(DEVICE_ID_STORAGE_KEY, id).catch(() => undefined);
    return id;
  })();
  return deviceIdPromise;
};

// The logged-in account (null: signed out): story data on this phone is kept per account.
let voiceOwner: string | null = null;

/** Set on login / session restore, cleared on log out (AuthContext). */
export const setVoiceOwner = (userId: number | null) => {
  voiceOwner = userId === null ? null : `user-${userId}`;
};

/** The logged-in account (`user-<id>`), or null signed out: story data on this phone is kept per account. */
export const getAccountOwner = () => voiceOwner;

/** `headers` plus this phone's X-Device-Id. */
export const withDeviceId = async (headers?: Record<string, string>) => ({
  ...headers,
  'X-Device-Id': await getDeviceId(),
});
