import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { requireOptionalNativeModule } from 'expo';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showToast } from '../components/Common/Toast';
import { theme } from '../Theme/Index';
import { useAppTheme } from '../Theme/ThemeProvider';

// expo-image-manipulator loads its native part on import: only when the APK has it. An older build
// still shows this screen; Save then keeps the whole photo (as before the crop was added).
const Manipulator = requireOptionalNativeModule('ExpoImageManipulator')
  ? (require('expo-image-manipulator') as typeof import('expo-image-manipulator'))
  : null;

// Room around the photo, so the corner handles on its edges can still be grabbed.
const STAGE_PADDING = 24;
// The crop box: never smaller than this (dp), and it starts at this share of the photo's short side.
const MIN_BOX = 80;
const START_BOX = 0.8;
// A corner handle's touch area (dp) and its drawn "L".
const HANDLE = 44;
const HANDLE_LINE = 22;
const HANDLE_THICK = 3;
// The saved avatar: a square at most this many pixels wide (plenty for every avatar in the app).
const OUTPUT_SIZE = 512;
// Photo zoom: pinch between 1× (the whole photo) and 4×; double-tap toggles 1× / 2.5×.
const MAX_ZOOM = 4;
const DOUBLE_TAP_ZOOM = 2.5;
const ZOOM_TIMING = { duration: 240 };

type Corner = { key: string; sx: -1 | 1; sy: -1 | 1; label: string };
const CORNERS: Corner[] = [
  { key: 'tl', sx: -1, sy: -1, label: 'Top left corner' },
  { key: 'tr', sx: 1, sy: -1, label: 'Top right corner' },
  { key: 'bl', sx: -1, sy: 1, label: 'Bottom left corner' },
  { key: 'br', sx: 1, sy: 1, label: 'Bottom right corner' },
];

type AvatarCropViewProps = {
  /** The photo just taken (a local file) and its size in pixels. */
  uri: string;
  width: number;
  height: number;
  /** Back to the camera (or to the photo grid). */
  onRetake: () => void;
  /** The left button's label: "Retake" after the camera, "Back" from the photo grid. */
  backLabel?: string;
  /** The cropped square (a local JPEG). */
  onSave: (uri: string) => void;
};

/**
 * Take a Photo → after the shot: "Crop photo". The whole photo with a square crop box the user
 * sets: drag the box to move it, drag a corner to make it bigger or smaller. Outside the box is
 * dimmed; a circle inside it shows how the avatar will look. Save keeps only the box.
 */
export const AvatarCropView = ({
  uri,
  width,
  height,
  onRetake,
  backLabel = 'Retake',
  onSave,
}: AvatarCropViewProps) => {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  // The photo's real shape (expo-image's own size wins over the camera's when they differ).
  const [photoSize, setPhotoSize] = useState({ width: Math.max(1, width), height: Math.max(1, height) });
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [saving, setSaving] = useState(false);

  // The whole photo fits the stage.
  const fit = Math.max(
    0,
    Math.min(
      (stage.width - STAGE_PADDING * 2) / photoSize.width,
      (stage.height - STAGE_PADDING * 2) / photoSize.height,
    ),
  );
  const shownWidth = photoSize.width * fit;
  const shownHeight = photoSize.height * fit;

  // The crop box, in the shown photo's coordinates (dp from its top left).
  const boxX = useSharedValue(0);
  const boxY = useSharedValue(0);
  const boxSize = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startSize = useSharedValue(0);
  // The photo's zoom and its offset from the centre. It always covers the whole photo area, so the
  // box never sits over an empty part.
  const zoom = useSharedValue(1);
  const panX = useSharedValue(0);
  const panY = useSharedValue(0);
  const startZoom = useSharedValue(1);
  const startPanX = useSharedValue(0);
  const startPanY = useSharedValue(0);
  const startFocalX = useSharedValue(0);
  const startFocalY = useSharedValue(0);

  // A new photo or screen size: the box starts centred, 80 % of the short side; the photo unzoomed.
  useEffect(() => {
    if (shownWidth <= 0 || shownHeight <= 0) return;
    const size = Math.max(Math.min(MIN_BOX, shownWidth, shownHeight), Math.min(shownWidth, shownHeight) * START_BOX);
    boxSize.value = size;
    boxX.value = (shownWidth - size) / 2;
    boxY.value = (shownHeight - size) / 2;
    zoom.value = 1;
    panX.value = 0;
    panY.value = 0;
  }, [shownWidth, shownHeight, boxSize, boxX, boxY, zoom, panX, panY]);

  /** The farthest the zoomed photo may move: its edges never come inside the photo area. */
  const clampPanX = (value: number, scale: number) => {
    'worklet';
    const max = Math.max(0, (shownWidth * (scale - 1)) / 2);
    return Math.min(max, Math.max(-max, value));
  };
  const clampPanY = (value: number, scale: number) => {
    'worklet';
    const max = Math.max(0, (shownHeight * (scale - 1)) / 2);
    return Math.min(max, Math.max(-max, value));
  };

  // Two fingers anywhere: zoom the photo in or out around the fingers (and follow a two-finger drag).
  const pinch = Gesture.Pinch()
    .onStart((event) => {
      startZoom.value = zoom.value;
      startPanX.value = panX.value;
      startPanY.value = panY.value;
      startFocalX.value = event.focalX;
      startFocalY.value = event.focalY;
    })
    .onUpdate((event) => {
      const next = Math.min(MAX_ZOOM, Math.max(1, startZoom.value * event.scale));
      const ratio = next / startZoom.value;
      const centerX = shownWidth / 2;
      const centerY = shownHeight / 2;
      const x = event.focalX - centerX - (startFocalX.value - centerX - startPanX.value) * ratio;
      const y = event.focalY - centerY - (startFocalY.value - centerY - startPanY.value) * ratio;
      zoom.value = next;
      panX.value = clampPanX(x, next);
      panY.value = clampPanY(y, next);
    });

  // Double-tap: zoom in on that point, or back to the whole photo.
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((event) => {
      const zoomedIn = zoom.value > 1.01;
      const next = zoomedIn ? 1 : DOUBLE_TAP_ZOOM;
      const ratio = next / zoom.value;
      const fx = event.x - shownWidth / 2;
      const fy = event.y - shownHeight / 2;
      zoom.value = withTiming(next, ZOOM_TIMING);
      panX.value = withTiming(zoomedIn ? 0 : clampPanX(fx - (fx - panX.value) * ratio, next), ZOOM_TIMING);
      panY.value = withTiming(zoomedIn ? 0 : clampPanY(fy - (fy - panY.value) * ratio, next), ZOOM_TIMING);
    });

  const minBox = Math.min(MIN_BOX, shownWidth, shownHeight);

  // Drag inside the box: it moves, always inside the photo.
  const move = Gesture.Pan()
    .maxPointers(1)
    .onStart(() => {
      startX.value = boxX.value;
      startY.value = boxY.value;
    })
    .onUpdate((event) => {
      const maxX = shownWidth - boxSize.value;
      const maxY = shownHeight - boxSize.value;
      boxX.value = Math.min(maxX, Math.max(0, startX.value + event.translationX));
      boxY.value = Math.min(maxY, Math.max(0, startY.value + event.translationY));
    });

  // Drag a corner: the box grows or shrinks (still square); the opposite corner stays put.
  const resize = (sx: -1 | 1, sy: -1 | 1) =>
    Gesture.Pan()
      .maxPointers(1)
      .onStart(() => {
        startX.value = boxX.value;
        startY.value = boxY.value;
        startSize.value = boxSize.value;
      })
      .onUpdate((event) => {
        const anchorX = sx < 0 ? startX.value + startSize.value : startX.value;
        const anchorY = sy < 0 ? startY.value + startSize.value : startY.value;
        const roomX = sx < 0 ? anchorX : shownWidth - anchorX;
        const roomY = sy < 0 ? anchorY : shownHeight - anchorY;
        const wanted = startSize.value + (sx * event.translationX + sy * event.translationY) / 2;
        const size = Math.max(minBox, Math.min(roomX, roomY, wanted));
        boxSize.value = size;
        boxX.value = sx < 0 ? anchorX - size : anchorX;
        boxY.value = sy < 0 ? anchorY - size : anchorY;
      });

  const corners = CORNERS.map((corner) => ({ corner, gesture: resize(corner.sx, corner.sy) }));

  // One finger outside the box on a zoomed photo: moves the photo. Inside the box or on a corner,
  // the box's own drag wins.
  const photoPan = Gesture.Pan()
    .maxPointers(1)
    .requireExternalGestureToFail(move, ...corners.map((item) => item.gesture))
    .onStart(() => {
      startPanX.value = panX.value;
      startPanY.value = panY.value;
    })
    .onUpdate((event) => {
      panX.value = clampPanX(startPanX.value + event.translationX, zoom.value);
      panY.value = clampPanY(startPanY.value + event.translationY, zoom.value);
    });

  const photoGesture = Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, photoPan));

  const photoStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: panX.value }, { translateY: panY.value }, { scale: zoom.value }],
  }));

  const boxStyle = useAnimatedStyle(() => ({
    left: boxX.value,
    top: boxY.value,
    width: boxSize.value,
    height: boxSize.value,
  }));
  const circleStyle = useAnimatedStyle(() => ({ borderRadius: boxSize.value / 2 }));
  // The dim around the box: above, below, left and right of it.
  const dimTop = useAnimatedStyle(() => ({ height: boxY.value }));
  const dimBottom = useAnimatedStyle(() => ({ top: boxY.value + boxSize.value }));
  const dimLeft = useAnimatedStyle(() => ({ top: boxY.value, height: boxSize.value, width: boxX.value }));
  const dimRight = useAnimatedStyle(() => ({
    top: boxY.value,
    height: boxSize.value,
    left: boxX.value + boxSize.value,
  }));

  const save = async () => {
    if (saving) return;
    // An older APK without the cropper: the whole photo, as before.
    if (!Manipulator) {
      onSave(uri);
      return;
    }
    if (shownWidth <= 0 || shownHeight <= 0) return;
    setSaving(true);
    try {
      // The box as fractions of the (zoomed, moved) photo, so it fits the file's real pixel size.
      const scale = zoom.value;
      const photoLeft = shownWidth / 2 + panX.value - (shownWidth * scale) / 2;
      const photoTop = shownHeight / 2 + panY.value - (shownHeight * scale) / 2;
      const left = (boxX.value - photoLeft) / (shownWidth * scale);
      const top = (boxY.value - photoTop) / (shownHeight * scale);
      const sizeX = boxSize.value / (shownWidth * scale);
      const sizeY = boxSize.value / (shownHeight * scale);

      const original = await Manipulator.ImageManipulator.manipulate(uri).renderAsync();
      const side = Math.max(1, Math.floor(Math.min(sizeX * original.width, sizeY * original.height)));
      const originX = Math.min(original.width - side, Math.max(0, Math.round(left * original.width)));
      const originY = Math.min(original.height - side, Math.max(0, Math.round(top * original.height)));
      const cropped = await Manipulator.ImageManipulator.manipulate(original)
        .crop({ originX, originY, width: side, height: side })
        .resize({ width: Math.min(OUTPUT_SIZE, side) })
        .renderAsync();
      const result = await cropped.saveAsync({ compress: 0.8, format: Manipulator.SaveFormat.JPEG });
      onSave(result.uri);
    } catch {
      showToast("Couldn't crop the photo. Try again.", 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <GestureHandlerRootView style={styles.screen}>
      <View style={{ paddingTop: insets.top + 16 }}>
        <Text style={styles.title}>Crop photo</Text>
      </View>

      <View
        style={styles.stage}
        onLayout={(event) => {
          const { width: stageWidth, height: stageHeight } = event.nativeEvent.layout;
          setStage({ width: stageWidth, height: stageHeight });
        }}>
        {shownWidth > 0 ? (
          <GestureDetector gesture={photoGesture}>
          <View style={{ width: shownWidth, height: shownHeight }}>
            {/* The photo, clipped to its area when zoomed in. */}
            <View style={[StyleSheet.absoluteFill, styles.clip]}>
              <Animated.View style={[StyleSheet.absoluteFill, photoStyle]}>
                <Image
                  source={{ uri }}
                  style={StyleSheet.absoluteFill}
                  contentFit="fill"
                  transition={0}
                  onLoad={(event) => {
                    const { width: loadedWidth, height: loadedHeight } = event.source;
                    // Only the shape matters: the camera's numbers may be turned (portrait / landscape).
                    if (
                      loadedWidth > 0 &&
                      loadedHeight > 0 &&
                      Math.abs(loadedWidth / loadedHeight - photoSize.width / photoSize.height) > 0.01
                    ) {
                      setPhotoSize({ width: loadedWidth, height: loadedHeight });
                    }
                  }}
                />
              </Animated.View>
            </View>

            <Animated.View pointerEvents="none" style={[styles.dim, { top: 0, left: 0, right: 0 }, dimTop]} />
            <Animated.View pointerEvents="none" style={[styles.dim, { left: 0, right: 0, bottom: 0 }, dimBottom]} />
            <Animated.View pointerEvents="none" style={[styles.dim, { left: 0 }, dimLeft]} />
            <Animated.View pointerEvents="none" style={[styles.dim, { right: 0 }, dimRight]} />

            {/* The box: drag it to move. The circle shows the avatar's shape. */}
            <GestureDetector gesture={move}>
              <Animated.View
                style={[styles.box, boxStyle]}
                accessibilityLabel="Crop area, drag to move"
                accessibilityHint="Drag a corner to resize">
                <Animated.View pointerEvents="none" style={[styles.circle, circleStyle]} />
              </Animated.View>
            </GestureDetector>

            {/* The corners: drag to resize. Siblings of the box (not inside it), so a corner drag
                never also moves the box. */}
            {corners.map(({ corner, gesture }) => (
              <CornerHandle
                key={corner.key}
                corner={corner}
                gesture={gesture}
                boxX={boxX}
                boxY={boxY}
                boxSize={boxSize}
              />
            ))}
          </View>
          </GestureDetector>
        ) : null}
      </View>

      <Text style={styles.hint}>Pinch to zoom · drag the box or a corner to crop</Text>
      <View style={[styles.actions, { paddingBottom: insets.bottom + 24 }]}>
        <Pressable
          style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}
          onPress={onRetake}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel={backLabel}>
          <Text style={styles.buttonText}>{backLabel}</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.saveButton,
            { backgroundColor: colors.primary },
            (pressed || saving) && styles.pressed,
          ]}
          onPress={() => void save()}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel="Save photo"
          accessibilityState={{ busy: saving }}>
          {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Save</Text>}
        </Pressable>
      </View>
    </GestureHandlerRootView>
  );
};

type SharedNumber = ReturnType<typeof useSharedValue<number>>;

/** One corner of the crop box: a white "L" with a large touch area centred on the corner. */
const CornerHandle = ({
  corner,
  gesture,
  boxX,
  boxY,
  boxSize,
}: {
  corner: Corner;
  gesture: ReturnType<typeof Gesture.Pan>;
  boxX: SharedNumber;
  boxY: SharedNumber;
  boxSize: SharedNumber;
}) => {
  const { sx, sy } = corner;
  const placeStyle = useAnimatedStyle(() => ({
    left: (sx < 0 ? boxX.value : boxX.value + boxSize.value) - HANDLE / 2,
    top: (sy < 0 ? boxY.value : boxY.value + boxSize.value) - HANDLE / 2,
  }));
  // The "L" sits just inside the box's corner.
  const inset = HANDLE / 2 - HANDLE_THICK;
  const lineStyle = {
    ...(sx < 0 ? { left: inset, borderLeftWidth: HANDLE_THICK } : { right: inset, borderRightWidth: HANDLE_THICK }),
    ...(sy < 0 ? { top: inset, borderTopWidth: HANDLE_THICK } : { bottom: inset, borderBottomWidth: HANDLE_THICK }),
  };
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.handle, placeStyle]} accessibilityLabel={corner.label}>
        <View style={[styles.handleLine, lineStyle]} />
      </Animated.View>
    </GestureDetector>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  title: { ...theme.typography.cardTitle, color: '#FFFFFF', textAlign: 'center' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  clip: { overflow: 'hidden' },
  dim: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.6)' },
  box: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)' },
  circle: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
    borderStyle: 'dashed',
  },
  handle: { position: 'absolute', width: HANDLE, height: HANDLE },
  handleLine: { position: 'absolute', width: HANDLE_LINE, height: HANDLE_LINE, borderColor: '#FFFFFF' },
  hint: { ...theme.typography.caption, color: 'rgba(255,255,255,0.75)', textAlign: 'center', marginTop: 8 },
  actions: { flexDirection: 'row', gap: 12, paddingHorizontal: 24, paddingTop: 20 },
  outlineButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButton: { flex: 1, minHeight: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  buttonText: { ...theme.typography.section, color: '#FFFFFF' },
  pressed: { opacity: 0.6 },
});
