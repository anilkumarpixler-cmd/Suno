import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { getDeviceId } from './deviceId';

/** What kind of device a login was on (Security → Login activity shows its icon). */
export type DeviceType = 'phone' | 'tablet' | 'computer';

// expo-device loads its native part on import: only when the APK has it (an older build: no crash).
const ExpoDevice = requireOptionalNativeModule('ExpoDevice')
  ? (require('expo-device') as typeof import('expo-device'))
  : null;

/** The browser and computer from the web build's user agent, e.g. "Chrome on Windows". */
const webName = (): string => {
  const agent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (!agent) return 'Web browser';
  // Order matters: Edge and Opera say "Chrome" too, Chrome says "Safari" too.
  const browser = /Edg\//.test(agent)
    ? 'Edge'
    : /OPR\//.test(agent)
      ? 'Opera'
      : /Firefox\//.test(agent)
        ? 'Firefox'
        : /Chrome\//.test(agent)
          ? 'Chrome'
          : /Safari\//.test(agent)
            ? 'Safari'
            : 'Browser';
  const system = /Windows/.test(agent)
    ? 'Windows'
    : /Android/.test(agent)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(agent)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(agent)
          ? 'macOS'
          : /CrOS/.test(agent)
            ? 'Chromebook'
            : /Linux/.test(agent)
              ? 'Linux'
              : '';
  return system ? `${browser} on ${system}` : browser;
};

/** This phone's name for Security → Login activity, from React Native's own Platform info (no
 * extra native module), e.g. "Samsung SM-A515F · Android 14"; on the web "Chrome on Windows". */
export const deviceName = (): string => {
  const info = (Platform.constants ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof info[key] === 'string' ? (info[key] as string).trim() : '');

  if (Platform.OS === 'android') {
    const brand = text('Brand') || text('Manufacturer');
    const model = text('Model');
    // The model often already starts with the brand ("Pixel 8" vs "Google Pixel 8").
    const name =
      brand && model && !model.toLowerCase().startsWith(brand.toLowerCase())
        ? `${brand.charAt(0).toUpperCase()}${brand.slice(1)} ${model}`
        : model || brand || 'Android phone';
    const release = text('Release') || String(Platform.Version ?? '');
    return `${name} · Android ${release}`.trim();
  }
  if (Platform.OS === 'ios') {
    const kind = text('interfaceIdiom') === 'pad' ? 'iPad' : 'iPhone';
    return `${kind} · iOS ${text('osVersion') || String(Platform.Version ?? '')}`.trim();
  }
  if (Platform.OS === 'web') return webName();
  return Platform.OS;
};

/** Phone, tablet or computer: the web build is a computer (its browser), an iPad or a tablet by
 * expo-device's screen size is a tablet, anything else a phone. */
export const deviceType = (): DeviceType => {
  if (Platform.OS === 'web') {
    const agent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    // The web build opened on a phone or tablet browser.
    if (/iPad|Tablet/.test(agent)) return 'tablet';
    if (/Mobi|iPhone|Android/.test(agent)) return 'phone';
    return 'computer';
  }
  const info = (Platform.constants ?? {}) as Record<string, unknown>;
  if (Platform.OS === 'ios' && info.interfaceIdiom === 'pad') return 'tablet';
  if (ExpoDevice) {
    if (ExpoDevice.deviceType === ExpoDevice.DeviceType.TABLET) return 'tablet';
    if (ExpoDevice.deviceType === ExpoDevice.DeviceType.DESKTOP) return 'computer';
  }
  return 'phone';
};

/** The icon for a login: its saved type, else guessed from its name (older logins). */
export const deviceTypeOf = (type: DeviceType | null, name: string): DeviceType => {
  if (type) return type;
  if (/ipad|tablet/i.test(name)) return 'tablet';
  if (/web browser| on (windows|macos|linux|chromebook)/i.test(name)) return 'computer';
  return 'phone';
};

/** What a login / signup / refresh sends about this phone (the server keeps it in login activity
 * and names it in a new-login alert). */
export type DeviceFields = {
  device_id: string;
  device_name: string;
  platform: string;
  device_type: DeviceType;
};

let cached: Promise<DeviceFields> | null = null;

export const getDeviceFields = () => {
  cached ??= (async () => ({
    device_id: await getDeviceId(),
    device_name: deviceName().slice(0, 100),
    platform: Platform.OS,
    device_type: deviceType(),
  }))();
  return cached;
};
