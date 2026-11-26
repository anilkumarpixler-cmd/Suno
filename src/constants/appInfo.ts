import Constants from 'expo-constants';

// From app.json, so Profile and About always match the installed build.
export const APP_NAME = Constants.expoConfig?.name ?? 'Suno Story';
export const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0';
/** Who made the app (About page). */
export const APP_AUTHOR = 'PixlerLab';
/** Help & Support's "Email support" row. Fill in to show the Contact section (empty: hidden). */
export const SUPPORT_EMAIL = '';
/** Where people get Suno (e.g. the GitHub "latest" APK link). Share story and Share profile add a
 * "Get Suno Stories: <link>" line once it is set; empty: no link line. */
export const APP_DOWNLOAD_URL = '';

/** The closing lines of every shared message: the download link (once set) and the sign-off. */
export const shareFooter = () =>
  [APP_DOWNLOAD_URL ? `Get Suno Stories: ${APP_DOWNLOAD_URL}` : '', 'Shared from Suno Stories']
    .filter(Boolean)
    .join('\n');
