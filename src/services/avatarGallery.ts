import { PermissionsAndroid, Platform, type Permission } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';

// expo-image-picker loads its native part on import: only when the APK has it. In an older build
// the import threw "Cannot find native module 'ExponentImagePicker'" (2026-11-23).
const ImagePicker = requireOptionalNativeModule('ExponentImagePicker')
  ? (require('expo-image-picker') as typeof import('expo-image-picker'))
  : null;

// expo-media-library (2026-12-07): Suno's own photo grid on Android. It reads the phone's photos
// itself, so Android's "Select photos" answer counts: only the photos the user picked show.
// Android's own photo picker (expo-image-picker) always shows every photo, whatever was allowed.
const MediaLibrary =
  Platform.OS === 'android' && requireOptionalNativeModule('ExpoMediaLibraryNext')
    ? (require('expo-media-library') as typeof import('expo-media-library'))
    : null;

/** This APK can pick a photo from the gallery (Suno's grid, or the phone's picker). */
export const galleryAvailable = Boolean(MediaLibrary || ImagePicker);

/** Android with expo-media-library: Choose from Gallery opens Suno's grid (AvatarGalleryModal). */
export const sunoGalleryAvailable = Boolean(MediaLibrary);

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
  if (MediaLibrary) {
    try {
      // Already allowed (all, or "Select photos"): straight to the grid. Asking again would make
      // Android 14+ show its "Select photos" dialog on every tap; more photos come from the grid's
      // "Allow access to more photos" link instead.
      const current = await MediaLibrary.getPermissionsAsync(false, ['photo']);
      // "Select photos" with none left (all removed from the selection, or deleted): Android's
      // question shows again (Allow all / Select photos / Don't allow), not an empty grid.
      const noneSelected =
        current.granted &&
        current.accessPrivileges === 'limited' &&
        (await loadGalleryPhotos(0, 1).catch(() => [])).length === 0;
      if (current.granted && !noneSelected) return 'granted';
      const result = await MediaLibrary.requestPermissionsAsync(false, ['photo']);
      if (result.granted) return 'granted';
      return result.canAskAgain === false ? 'blocked' : 'denied';
    } catch {
      return 'denied';
    }
  }
  // An APK without expo-media-library: the phone's picker, after the same question.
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

/** What Suno may read now: every photo, only the ones picked with "Select photos", or none. */
export const getGalleryAccess = async (): Promise<'all' | 'limited' | 'none'> => {
  if (!MediaLibrary) return 'none';
  try {
    const result = await MediaLibrary.getPermissionsAsync(false, ['photo']);
    if (!result.granted) return 'none';
    return result.accessPrivileges === 'limited' ? 'limited' : 'all';
  } catch {
    return 'none';
  }
};

/** Android 14+ "Select photos" again (add or remove photos); resolves once the user is done. */
export const selectMorePhotos = async () => {
  if (!MediaLibrary) return;
  try {
    await MediaLibrary.presentPermissionsPicker(['photo']);
  } catch {
    // Not offered (Android 13 and older, or full access): nothing to change.
  }
};

/** A photo in Suno's grid: its content:// address and size in pixels (0 when not known). */
export type GalleryPhoto = { uri: string; width: number; height: number };

/** One page of the photos Suno may read, newest first. With "Select photos" only those come back
 * (Android itself filters them). */
export const loadGalleryPhotos = async (offset: number, limit: number): Promise<GalleryPhoto[]> => {
  if (!MediaLibrary) return [];
  const { Query, AssetField, MediaType } = MediaLibrary;
  const items = await new Query()
    .eq(AssetField.MEDIA_TYPE, MediaType.IMAGE)
    .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
    .offset(offset)
    .limit(limit)
    .exeForMetadata();
  return items.map((item) => ({ uri: item.id, width: item.width ?? 0, height: item.height ?? 0 }));
};

/** iOS, or an APK without expo-media-library: the phone's photo picker with a square crop. Null
 * when the user backs out. Asked for with askGalleryPermission first. */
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
