import { Platform } from 'react-native';

export type AndroidWidgetModule = typeof import('react-native-android-widget');

let loaded: AndroidWidgetModule | null | undefined;

/**
 * react-native-android-widget, or null where it can't run. Loaded here, not imported at the top:
 * the package reaches its native part as soon as it is imported, and throws where that part is
 * missing (iOS, web, or an Android build made before the widget was added), which would stop the
 * whole app at launch. Without it the app works the same, just without the widget.
 */
export const loadAndroidWidget = (): AndroidWidgetModule | null => {
  if (loaded !== undefined) return loaded;
  if (Platform.OS !== 'android') {
    loaded = null;
    return loaded;
  }
  try {
    loaded = require('react-native-android-widget') as AndroidWidgetModule;
  } catch {
    if (__DEV__) console.warn('Home screen widget is not in this build: rebuild the app (npx expo run:android).');
    loaded = null;
  }
  return loaded;
};
