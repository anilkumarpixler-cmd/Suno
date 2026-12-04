import { PermissionsAndroid, Platform, type Permission } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';

// expo-image-picker loads its native part on import: only when the APK has it. In an older build
// the import threw "Cannot find native module 'ExponentImagePicker'" (2026-11-23).
const ImagePicker = requireOptionalNativeModule('ExponentImagePicker')
  ? (require('expo-image-picker') as typeof import('expo-image-picker'))
  : null;

/** This APK has the gallery picker. */
export const galleryAvailable = Boolean(ImagePicker);

// Set once Android's photos question was shown on this phone (see askGalleryPermission).
const ASKED_KEY = '@suno_gallery_permission_asked';

/** The Android permissions behind "Allow access to photos?": Android 14+ also offers "Select
 * photos" (only some); Android 13 photos only; older Android the storage permission. */
const galleryPermissions = (): Permission[] => {
  const version = Number(Platform.Version);
  const P = PermissionsAndroid.PERMISSIONS;
  if (version >= 34) {
    return [P.READ_MEDIA_IMAGES, 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED' as Permission];
  }
  if (version >= 33) return [P.READ_MEDIA_IMAGES];
  return [P.READ_EXTERNAL_STORAGE];
};

/**
 * My account → Choose from Gallery: Android's own "Allow Suno to access photos?" (Allow all /
 * Select photos / Don't allow). 'granted': all or some photos allowed; 'denied': not this time;
 * 'blocked': refused for good, Android shows no dialog any more, so only Settings can turn it on.
 * Not Android (iOS / web): the system picker asks by itself.
 */
export const askGalleryPermission = async (): Promise<'granted' | 'denied' | 'blocked'> => {
  if (Platform.OS !== 'android') return 'granted';
  const permissions = galleryPermissions();
  try {
    const result = await PermissionsAndroid.requestMultiple(permissions);
    const answers = permissions.map((permission) => result[permission]);
    const askedBefore = (await AsyncStorage.getItem(ASKED_KEY).catch(() => null)) === '1';
    const markAsked = () => void AsyncStorage.setItem(ASKED_KEY, '1').catch(() => undefined);
    // "Allow all", or "Select photos" (Android 14+: only the partial permission is granted).
    if (answers.some((answer) => answer === PermissionsAndroid.RESULTS.GRANTED)) {
      markAsked();
      return 'granted';
    }
    if (answers.every((answer) => answer === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)) {
      // "Never ask again" before any dialog was ever shown is no real answer: this APK was built
      // before the permission was added (Android can't show the dialog), so the picker opens as
      // before. Not marked as asked: the new APK still asks the first time.
      return askedBefore ? 'blocked' : 'granted';
    }
    markAsked();
    return 'denied';
  } catch {
    return 'denied';
  }
};

/** My account → Choose from Gallery: the phone's photo picker with a square crop. Null when the
 * user backs out. Asked for with askGalleryPermission first. */
export const pickAvatarFromGallery = async (): Promise<{ uri: string; type: string } | null> => {
  if (!ImagePicker) return null;
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.6,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  const type = asset.mimeType && /^image\/(jpeg|jpg|png|webp)$/.test(asset.mimeType) ? asset.mimeType : 'image/jpeg';
  return { uri: asset.uri, type };
};
