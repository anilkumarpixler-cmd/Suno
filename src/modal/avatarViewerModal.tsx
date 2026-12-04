import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDecay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { avatarUri } from '@/services/authApi';

/** Where the small avatar is on the screen (window coordinates): the photo grows out of it. */
export type AvatarOrigin = { x: number; y: number; width: number; height: number };

type AvatarViewerModalProps = {
  visible: boolean;
  /** The account's name (not shown: its first letter if the photo can't load, and for screen readers). */
  name: string;
  /** The profile photo's server path. */
  avatarPath?: string | null;
  /** The small avatar's place; null: the photo grows from the middle. */
  origin?: AvatarOrigin | null;
  onClose: () => void;
};

const HEADER_HEIGHT = 56;
const OPEN_MS = 420;
const CLOSE_MS = 260;
// The grow waits for the big photo at most this long after the modal is up.
const GROW_WAIT_MS = 250;
const EASE_IN_OUT = Easing.bezier(0.4, 0, 0.2, 1);
const MAX_ZOOM = 4;
// A pinch may go a little under 1×, then springs back.
const MIN_PINCH = 0.85;
const DOUBLE_TAP_ZOOM = 2.5;
const ZOOM_TIMING = { duration: 260, easing: EASE_IN_OUT };
const ZOOM_SPRING = { duration: 320, dampingRatio: 1 };

/**
 * Profile → long press the avatar: the whole profile photo under a "← Profile photo" bar. It grows
 * out of the small round avatar (and shrinks back into it on close). Pinch or double-tap to zoom,
 * drag to move a zoomed photo. ←, a tap beside the photo or Back closes it. The photo is already
 * in memory (UserAvatar / preloadAvatar).
 */
export const AvatarViewerModal = ({ visible, name, avatarPath, origin, onClose }: AvatarViewerModalProps) => {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const uri = avatarUri({ avatarPath });
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  // The modal stays up while the photo shrinks back (the parent's `visible` turns false after).
  const [shown, setShown] = useState(false);

  // The photo's place when open: a square, as big as fits under the bar, in the middle.
  const bodyTop = insets.top + HEADER_HEIGHT;
  const size = Math.max(120, Math.min(width - 32, height - bodyTop - 48));
  const left = (width - size) / 2;
  const top = bodyTop + (height - bodyTop - size) / 2;
  // Where it starts: the small avatar (centre and size), else smaller in the middle.
  const from = origin ?? {
    x: left + size * 0.3,
    y: top + size * 0.3,
    width: size * 0.4,
    height: size * 0.4,
  };
  const startX = from.x + from.width / 2 - (left + size / 2);
  const startY = from.y + from.height / 2 - (top + size / 2);
  const startScale = Math.max(0.05, from.width / size);

  // 0: the small avatar, 1: open.
  const progress = useSharedValue(0);
  // Zoom inside the open photo.
  const zoom = useSharedValue(1);
  const zoomStart = useSharedValue(1);
  const panX = useSharedValue(0);
  const panY = useSharedValue(0);
  const panStartX = useSharedValue(0);
  const panStartY = useSharedValue(0);
  // Where the pinch began, from the photo's centre.
  const focusX = useSharedValue(0);
  const focusY = useSharedValue(0);

  // The grow starts when the modal is up AND the big photo is drawn (else its first frames were
  // an empty frame, then the photo popped in); never later than GROW_WAIT_MS after the modal.
  const modalUpRef = useRef(false);
  const photoReadyRef = useRef(false);
  const grewRef = useRef(false);
  const waitRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!visible) return;
    progress.value = 0;
    zoom.value = 1;
    panX.value = 0;
    panY.value = 0;
    modalUpRef.current = false;
    photoReadyRef.current = !uri;
    grewRef.current = false;
    setShown(true);
  }, [visible, uri, progress, zoom, panX, panY]);

  useEffect(
    () => () => {
      if (waitRef.current) clearTimeout(waitRef.current);
    },
    [],
  );

  const grow = () => {
    if (grewRef.current) return;
    grewRef.current = true;
    if (waitRef.current) clearTimeout(waitRef.current);
    // A soft spring, no bounce: quick at first, settling gently into place.
    progress.value = reduceMotion
      ? 1
      : withSpring(1, { duration: OPEN_MS, dampingRatio: 1, overshootClamping: true });
  };
  const growWhenReady = () => {
    if (modalUpRef.current && photoReadyRef.current) grow();
  };
  const onModalShow = () => {
    modalUpRef.current = true;
    waitRef.current = setTimeout(grow, GROW_WAIT_MS);
    growWhenReady();
  };
  const onPhotoReady = () => {
    photoReadyRef.current = true;
    growWhenReady();
  };

  const finish = () => {
    setShown(false);
    onClose();
  };

  const close = () => {
    zoom.value = withTiming(1, ZOOM_TIMING);
    panX.value = withTiming(0, ZOOM_TIMING);
    panY.value = withTiming(0, ZOOM_TIMING);
    if (reduceMotion || !grewRef.current) {
      progress.value = 0;
      finish();
      return;
    }
    progress.value = withTiming(0, { duration: CLOSE_MS, easing: EASE_IN_OUT }, (done) => {
      if (done) scheduleOnRN(finish);
    });
  };

  // How far a zoomed photo can move: its edges never come inside the square.
  const limit = (value: number, scale: number) => {
    'worklet';
    const max = Math.max(0, (size * (scale - 1)) / 2);
    return Math.min(max, Math.max(-max, value));
  };

  // Pinch zooms around the fingers (the spot under them stays under them), and moving both fingers
  // moves the photo too.
  const pinch = Gesture.Pinch()
    .onStart((event) => {
      zoomStart.value = zoom.value;
      panStartX.value = panX.value;
      panStartY.value = panY.value;
      focusX.value = event.focalX - size / 2;
      focusY.value = event.focalY - size / 2;
    })
    .onUpdate((event) => {
      const next = Math.min(MAX_ZOOM, Math.max(MIN_PINCH, zoomStart.value * event.scale));
      const ratio = next / zoomStart.value;
      const fx = event.focalX - size / 2;
      const fy = event.focalY - size / 2;
      zoom.value = next;
      panX.value = limit(fx - (focusX.value - panStartX.value) * ratio, Math.max(1, next));
      panY.value = limit(fy - (focusY.value - panStartY.value) * ratio, Math.max(1, next));
    })
    .onEnd(() => {
      if (zoom.value < 1) {
        zoom.value = withSpring(1, ZOOM_SPRING);
        panX.value = withSpring(0, ZOOM_SPRING);
        panY.value = withSpring(0, ZOOM_SPRING);
      }
    });

  // One finger moves a zoomed photo; let go and it glides to a stop (never past its edges).
  const pan = Gesture.Pan()
    .maxPointers(1)
    .onStart(() => {
      panStartX.value = panX.value;
      panStartY.value = panY.value;
    })
    .onUpdate((event) => {
      if (zoom.value <= 1) return;
      panX.value = limit(panStartX.value + event.translationX, zoom.value);
      panY.value = limit(panStartY.value + event.translationY, zoom.value);
    })
    .onEnd((event) => {
      if (zoom.value <= 1) return;
      const max = Math.max(0, (size * (zoom.value - 1)) / 2);
      panX.value = withDecay({ velocity: event.velocityX, clamp: [-max, max] });
      panY.value = withDecay({ velocity: event.velocityY, clamp: [-max, max] });
    });

  // Double tap: zooms into the tapped spot; again: back to the whole photo.
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((event) => {
      if (zoom.value > 1.01) {
        zoom.value = withTiming(1, ZOOM_TIMING);
        panX.value = withTiming(0, ZOOM_TIMING);
        panY.value = withTiming(0, ZOOM_TIMING);
        return;
      }
      const tx = event.x - size / 2;
      const ty = event.y - size / 2;
      zoom.value = withTiming(DOUBLE_TAP_ZOOM, ZOOM_TIMING);
      panX.value = withTiming(limit(tx * (1 - DOUBLE_TAP_ZOOM), DOUBLE_TAP_ZOOM), ZOOM_TIMING);
      panY.value = withTiming(limit(ty * (1 - DOUBLE_TAP_ZOOM), DOUBLE_TAP_ZOOM), ZOOM_TIMING);
    });

  const gestures = Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, pan));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.8], [0, 1], 'clamp'),
  }));
  // The bar slides down a little as it fades in.
  const headerStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.35, 1], [0, 1], 'clamp'),
    transform: [{ translateY: interpolate(progress.value, [0.35, 1], [-12, 0], 'clamp') }],
  }));
  // Round (as the avatar) while small, the open photo's rounded square when open. Corners in the
  // photo's full size: scaled down they match the small circle exactly.
  const frameStyle = useAnimatedStyle(() => ({
    borderRadius: interpolate(progress.value, [0, 0.7, 1], [size / 2, size / 6, 16], 'clamp'),
    transform: [
      { translateX: interpolate(progress.value, [0, 1], [startX, 0]) },
      { translateY: interpolate(progress.value, [0, 1], [startY, 0]) },
      { scale: interpolate(progress.value, [0, 1], [startScale, 1]) },
    ],
  }));
  const zoomStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: panX.value }, { translateY: panY.value }, { scale: zoom.value }],
  }));

  return (
    <Modal
      visible={shown}
      transparent
      animationType="none"
      statusBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
      onShow={onModalShow}
      onRequestClose={close}>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close photo" />

        <Animated.View
          style={[styles.header, { paddingTop: insets.top, height: bodyTop }, headerStyle]}>
          <Pressable
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
            onPress={close}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Back">
            <MaterialIcons name="arrow-back" size={24} color="#FFFFFF" />
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>
            Profile photo
          </Text>
        </Animated.View>

        <Animated.View style={[styles.frame, { left, top, width: size, height: size }, frameStyle]}>
          {uri && !failed ? (
            // Gestures on a still layer (the moving photo is inside it), so finger positions are
            // measured on the square itself.
            <GestureDetector gesture={gestures}>
              <View style={StyleSheet.absoluteFill} collapsable={false}>
                <Animated.View style={[StyleSheet.absoluteFill, zoomStyle]}>
                  <Image
                    source={{ uri }}
                    style={StyleSheet.absoluteFill}
                    contentFit="contain"
                    cachePolicy="memory-disk"
                    priority="high"
                    transition={0}
                    onDisplay={onPhotoReady}
                    onError={() => {
                      setFailed(true);
                      onPhotoReady();
                    }}
                    accessibilityLabel={`${name}'s profile photo`}
                    accessibilityHint="Pinch or double-tap to zoom"
                    accessibilityIgnoresInvertColors
                  />
                </Animated.View>
              </View>
            </GestureDetector>
          ) : (
            <Text style={styles.letter}>{(name || '?').charAt(0).toUpperCase()}</Text>
          )}
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.94)' },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  title: { marginLeft: 8, fontSize: 18, fontWeight: '600', color: '#FFFFFF', flex: 1 },
  frame: {
    position: 'absolute',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  letter: { fontSize: 120, fontWeight: 'bold', color: '#FFFFFF' },
});
