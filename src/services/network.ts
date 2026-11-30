import { NativeModules, TurboModuleRegistry } from 'react-native';

// Is the phone online at all (Wi-Fi / mobile data)? Tells "No network connection" apart from
// "Server not connected" (the network works but the suno-tts server isn't reachable).
//
// @react-native-community/netinfo has a native part: it only works after a rebuild
// (`npx expo run:android`). Before that its import would throw, so it is loaded only when its
// native module is in the build; without it a quick check answers instead (a little slower).

type NetInfoModule = typeof import('@react-native-community/netinfo');
type NetInfoState = import('@react-native-community/netinfo').NetInfoState;

const loadNetInfo = (): NetInfoModule | null => {
  try {
    const inBuild = TurboModuleRegistry.get('RNCNetInfo') != null || NativeModules.RNCNetInfo != null;
    if (!inBuild) return null;
    const module = require('@react-native-community/netinfo') as NetInfoModule & { default?: NetInfoModule };
    return module.default ?? module;
  } catch {
    return null;
  }
};

const NetInfo = loadNetInfo();

/** True when the network library is in the build (after `npx expo run:android`): Android then
 * tells the app about every change, so it needn't watch the network itself. */
export const hasNetworkEvents = NetInfo !== null;

/** Offline: no Wi-Fi / data, or connected but no internet behind it. Unknown (null) counts as
 * online, so a slow check never shows "No network connection" by mistake. */
const isOffline = (state: NetInfoState) =>
  state.isConnected === false || state.isInternetReachable === false;

// Without NetInfo: Android's own connectivity check (an empty answer, nothing about the user).
const CHECK_URL = 'https://connectivitycheck.gstatic.com/generate_204';
// Long enough for a slow mobile answer: a slow answer is still "internet on".
const CHECK_TIMEOUT_MS = 5000;
let runningCheck: Promise<boolean> | null = null;

const fetchCheck = () => {
  runningCheck ??= (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
    try {
      // A fresh connection each time: one left over from before the internet went off is never
      // reused, so the first check after it's back can answer.
      await fetch(CHECK_URL, {
        method: 'GET',
        headers: { Connection: 'close' },
        cache: 'no-store',
        signal: controller.signal,
      });
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      runningCheck = null;
    }
  })();
  return runningCheck;
};

/** True when the phone has a working network (asked after a server request failed). */
export const hasInternet = async (): Promise<boolean> => {
  if (NetInfo) {
    try {
      return !isOffline(await NetInfo.fetch());
    } catch {
      // Fall through to the quick check.
    }
  }
  return fetchCheck();
};

// Right after Wi-Fi / data comes back, Android is still checking the network and NetInfo can say
// "connected, no internet" for a few seconds: only one that lasts this long, and that Android still
// reports when asked again, is passed on (no green → red flash). Wi-Fi / data switched off: at once.
const OFFLINE_SETTLE_MS = 5000;

/** Why the network library says offline: Wi-Fi / data switched off, or connected but Android says
 * there's no internet behind it (also what it says for a few seconds while checking a network
 * that just came back). */
export type OfflineReason = 'switchedOff' | 'noInternet';

/** Called with true the moment the network is back, and with false (and why) once it has really
 * been gone for OFFLINE_SETTLE_MS (NetInfo only; without it, nothing: the app's checks notice
 * instead). Returns the unsubscribe. */
export const onNetworkChange = (
  listener: (online: boolean, reason?: OfflineReason) => void,
): (() => void) => {
  if (!NetInfo) return () => undefined;
  let last: boolean | null = null;
  let offlineTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelOffline = () => {
    if (offlineTimer) clearTimeout(offlineTimer);
    offlineTimer = null;
  };
  const unsubscribe = NetInfo.addEventListener((state) => {
    // Dev only: the real order of Android's reports, to see what a reconnect looks like.
    if (__DEV__) {
      console.log(
        `[NETWORK] connected=${state.isConnected} reachable=${state.isInternetReachable} type=${state.type}`,
      );
    }
    const online = !isOffline(state);
    if (online) {
      // Back (or a blip that already ended): at once, and a pending "offline" is dropped.
      cancelOffline();
      if (last !== true) {
        last = true;
        listener(true);
      }
      return;
    }
    if (last === false) return;
    // Wi-Fi / data really switched off: at once (nothing to wait for).
    if (state.isConnected === false) {
      cancelOffline();
      last = false;
      listener(false, 'switchedOff');
      return;
    }
    // Connected but "no internet" for now: often Android still checking a network that just came
    // back, so only once it lasts and Android still says so when asked again.
    if (offlineTimer) return;
    offlineTimer = setTimeout(() => {
      offlineTimer = null;
      void NetInfo.fetch()
        .then((latest) => {
          // Back meanwhile, or already reported (switched off): nothing to do.
          if (!isOffline(latest) || last === false) return;
          last = false;
          listener(false, latest.isConnected === false ? 'switchedOff' : 'noInternet');
        })
        .catch(() => undefined);
    }, OFFLINE_SETTLE_MS);
  });
  return () => {
    cancelOffline();
    unsubscribe();
  };
};
