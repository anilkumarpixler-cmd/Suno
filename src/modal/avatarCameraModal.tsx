import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { requireOptionalNativeModule } from 'expo';
import { SafeAreaView } from 'react-native-safe-area-context';
import { showToast } from '../components/Common/Toast';
import { useAppTheme } from '../Theme/ThemeProvider';
import { AvatarCropView } from './avatarCropView';

// expo-camera loads its native part on import: only when the APK has it (an older build: no
// crash, My account says "Update Suno to add a photo" instead).
const ExpoCamera = requireOptionalNativeModule('ExpoCamera')
  ? (require('expo-camera') as typeof import('expo-camera'))
  : null;

/** This APK has the camera (a build made after expo-camera was added). */
export const cameraAvailable = Boolean(ExpoCamera);

/** Asks for the camera the first time. 'granted': it may be used; 'denied': refused this time;
 * 'blocked': refused for good ("Don't ask again"), Android shows no dialog any more, so only
 * Settings can turn it on. */
export const askCameraPermission = async (): Promise<'granted' | 'denied' | 'blocked'> => {
  if (!ExpoCamera) return 'denied';
  try {
    const result = await ExpoCamera.Camera.requestCameraPermissionsAsync();
    if (result.granted) return 'granted';
    return result.canAskAgain === false ? 'blocked' : 'denied';
  } catch {
    return 'denied';
  }
};

type AvatarCameraModalProps = {
  visible: boolean;
  /** The photo taken and kept with "Use photo" (a local file). */
  onUse: (uri: string) => void;
  onClose: () => void;
};

/** My account → Take a Photo: Suno's own camera screen (expo-camera). The full camera view (no
 * round frame) with a shutter, flip and ✕; after the shot "Move and scale" (AvatarCropView): the
 * photo in a round frame to drag and pinch, then Retake / Save (only the circle's square is kept). */
export const AvatarCameraModal = ({ visible, onUse, onClose }: AvatarCameraModalProps) => {
  const { colors } = useAppTheme();
  const cameraRef = useRef<import('expo-camera').CameraView | null>(null);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [photo, setPhoto] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [taking, setTaking] = useState(false);
  const [ready, setReady] = useState(false);

  const close = () => {
    setPhoto(null);
    setTaking(false);
    setReady(false);
    onClose();
  };

  const takePhoto = async () => {
    if (!cameraRef.current || taking || !ready) return;
    setTaking(true);
    try {
      // Good quality here: the crop is made smaller (512 px) before it is uploaded.
      const result = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      if (result?.uri) setPhoto({ uri: result.uri, width: result.width, height: result.height });
    } catch {
      showToast("Couldn't take the photo. Try again.", 'error');
    } finally {
      setTaking(false);
    }
  };

  /** The cropped square: kept, the camera closes and My account uploads it. */
  const keepPhoto = (uri: string) => {
    setPhoto(null);
    setReady(false);
    onUse(uri);
  };

  // Back to the camera (Retake, or Android Back on the crop screen).
  const retake = () => {
    setPhoto(null);
    setReady(false);
  };

  if (!ExpoCamera) return null;
  const { CameraView } = ExpoCamera;

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={photo ? retake : close}>
      <View style={styles.screen}>
        {photo ? (
          // After the shot: "Move and scale" in the round frame, then Retake / Save.
          <AvatarCropView
            uri={photo.uri}
            width={photo.width}
            height={photo.height}
            onRetake={retake}
            onSave={keepPhoto}
          />
        ) : (
          <>
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing={facing}
              onCameraReady={() => setReady(true)}
            />
            <SafeAreaView style={styles.controls} pointerEvents="box-none">
              <View style={styles.topBar}>
                <Pressable
                  style={styles.roundButton}
                  onPress={close}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Close camera">
                  <MaterialIcons name="close" size={26} color="#FFFFFF" />
                </Pressable>
              </View>
              <View style={styles.bottomBar}>
                <View style={styles.side} />
                <Pressable
                  style={({ pressed }) => [styles.shutter, (pressed || taking) && styles.pressed]}
                  onPress={() => void takePhoto()}
                  disabled={taking || !ready}
                  accessibilityRole="button"
                  accessibilityLabel="Take photo">
                  {taking ? <ActivityIndicator color={colors.primary} /> : <View style={styles.shutterInner} />}
                </Pressable>
                <Pressable
                  style={[styles.roundButton, styles.side]}
                  onPress={() => {
                    setReady(false);
                    setFacing((current) => (current === 'front' ? 'back' : 'front'));
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Flip camera">
                  <MaterialIcons name="flip-camera-android" size={26} color="#FFFFFF" />
                </Pressable>
              </View>
            </SafeAreaView>
          </>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  controls: { flex: 1, justifyContent: 'space-between' },
  topBar: { flexDirection: 'row', justifyContent: 'flex-start', padding: 16, paddingTop: 40 },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 36,
    paddingBottom: 40,
  },
  side: { width: 48 },
  roundButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutter: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#FFFFFF' },
  pressed: { opacity: 0.6 },
});
