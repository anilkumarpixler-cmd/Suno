import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { getActiveUserId, sendLoginLocation } from './authSession';

/**
 * Security → Login activity: the city of each login. Right after a login (once Home shows),
 * Android asks for approximate location: Allow → the phone turns its rough position into a city
 * name here on the phone ("Ludhiana, Punjab") and only that text goes to the server, on this
 * login; Deny → nothing is sent and Login activity shows "Location unknown". Never on every app
 * open, never coordinates.
 */

// expo-location loads its native part on import: only when the APK has it (an older build: no crash).
const Location =
  Platform.OS !== 'web' && requireOptionalNativeModule('ExpoLocation')
    ? (require('expo-location') as typeof import('expo-location'))
    : null;

// The account that just logged in (null: nothing to ask).
let justLoggedIn: number | null = null;

// Login activity open while the city is sent: it reloads to show it.
const sentListeners = new Set<() => void>();

/** Called once a login's city reached the server. Returns the unsubscribe. */
export const onLoginLocationSent = (listener: () => void) => {
  sentListeners.add(listener);
  return () => {
    sentListeners.delete(listener);
  };
};

/** A login (or signup) just happened for this account: the next Home asks for its location. */
export const markJustLoggedIn = (userId: number) => {
  justLoggedIn = userId;
};

/** "Ludhiana, Punjab": the city (or district / area) and the state, else the country. */
const placeName = (address: {
  city?: string | null;
  district?: string | null;
  subregion?: string | null;
  region?: string | null;
  country?: string | null;
}): string => {
  const place = address.city || address.district || address.subregion || '';
  const area = address.region || address.country || '';
  return [place, area !== place ? area : ''].filter(Boolean).join(', ');
};

/** Right after a login: the location question (Android's own dialog), then the city to the
 * server. Silent on every failure (no module, denied, no fix, offline). */
export const askLocationAfterLogin = async () => {
  const userId = justLoggedIn;
  justLoggedIn = null;
  if (!Location || userId === null || getActiveUserId() !== userId) return;
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return;
    // A recent known position first (instant); else one rough fix.
    const position =
      (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }));
    if (!position) return;
    const [address] = await Location.reverseGeocodeAsync({
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
    });
    const place = address ? placeName(address) : '';
    // Another account may be in use by now: the city belongs to the one that logged in.
    if (!place || getActiveUserId() !== userId) return;
    await sendLoginLocation(place);
    sentListeners.forEach((listener) => listener());
  } catch {
    // Location is extra: Login activity shows "Location unknown".
  }
};
