import * as Location from 'expo-location';
import { Platform } from 'react-native';

/** The city a login comes from, from the phone's GPS ("Sahibzada Ajit Singh Nagar, Punjab, India").
 * Sent with signup / login / refresh; the server shows it in login activity and new-login alerts.
 * null when the user did not allow location, on the web (the server uses the IP there) or when it
 * fails: the server then uses the location of the IP. After the permission answer, finding the
 * city never holds the login up more than TIMEOUT_MS. */
const TIMEOUT_MS = 5000;
const MAX_LENGTH = 120;

const readCity = async (): Promise<string | null> => {
  const position =
    (await Location.getLastKnownPositionAsync()) ??
    (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }));
  const [address] = await Location.reverseGeocodeAsync(position.coords);
  if (!address) return null;

  const parts: string[] = [];
  for (const name of [address.city ?? address.subregion ?? address.district, address.region, address.country]) {
    const value = name?.trim();
    if (value && !parts.includes(value)) parts.push(value);
  }
  return parts.join(', ').slice(0, MAX_LENGTH) || null;
};

const withTimeout = async <T>(work: Promise<T>): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

/** `ask`: show the permission popup if not answered yet (login / signup). Refresh passes false, so a
 * token refresh never shows a popup. */
export const getLoginLocation = async (ask: boolean): Promise<string | null> => {
  if (Platform.OS === 'web') return null;
  try {
    const permission = ask
      ? await Location.requestForegroundPermissionsAsync()
      : await Location.getForegroundPermissionsAsync();
    if (!permission.granted) return null;
    return await withTimeout(readCity());
  } catch {
    return null;
  }
};

/** `{ location }` for a request body, or nothing when it is not known. */
export const locationField = async (ask: boolean): Promise<{ location?: string }> => {
  const location = await getLoginLocation(ask);
  return location ? { location } : {};
};
