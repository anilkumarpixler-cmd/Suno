import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeColors } from '../../Theme/Index';
import { useThemedStyles } from '../../Theme/ThemeProvider';

// Full height: this much of the screen (the rest shows the dimmed page above it).
const FULL_RATIO = 0.92;
// Until the top part is measured.
const TOP_ESTIMATE = 380;
// A flick faster than this (points / s) goes the way it was flicked.
const FLICK_VELOCITY = 800;
const SPRING = { damping: 22, stiffness: 220, mass: 0.8 };
const OPEN_MS = 260;
const CLOSE_MS = 200;
const CLOSE_THEN_MS = 130;
// A drag that ends in "close" finishes in this much time at most, less after a fast flick.
const DRAG_CLOSE_MIN_MS = 80;
// If the content's layout never arrives, the sheet opens anyway after this.
const OPEN_FALLBACK_MS = 300;

/** Slides the sheet away (with the backdrop), then closes it and runs `action`: a row that opens
 * a page uses it, so the page doesn't change under a sheet that vanishes in one frame. */
export type CloseThen = (action: () => void) => void;

/** A function gets `closeThen`, and `inScroll`: true when the sheet doesn't fit (landscape, small
 * screens) and all its content is in one scrolling body (then no inner flex / ScrollView). */
type SheetContent = React.ReactNode | ((closeThen: CloseThen, inScroll: boolean) => React.ReactNode);

// The handle strip's height when it is the only drag area (paddings 14 + 14, handle 4).
const HANDLE_TALL_HEIGHT = 32;

type DraggableSheetProps = {
  visible: boolean;
  onClose: () => void;
  /** The part that opens at half and takes the drag (rows inside still get their taps). */
  top: SheetContent;
  /** Seen only when dragged up to full; without it the sheet has no full height (half / closed). */
  children?: SheetContent;
  /** The drag works on the handle strip only (forms: fields and their scrolling stay free). */
  dragHandleOnly?: boolean;
  /** Text fields inside (no full height): the sheet moves up above the keyboard, its height is its
   * content's (at most the screen below the status bar) and its content may shrink and scroll. */
  avoidKeyboard?: boolean;
};

/**
 * A sheet from the bottom (Now Playing ⋮, Home's account switcher). It slides up to half (`top`);
 * with `children` it can be dragged up to full height. Drag / flick down goes back to half or
 * closes; tap outside and Android Back close it too. Gesture Handler + Reanimated: the drag and
 * the slides run on the UI thread.
 */
export const DraggableSheet = ({
  visible,
  onClose,
  top,
  children,
  dragHandleOnly = false,
  avoidKeyboard = false,
}: DraggableSheetProps) => {
  const styles = useThemedStyles(makeStyles);
  const { bottom, top: topInset, left, right } = useSafeAreaInsets();
  // Landscape: rows never under the camera cut-out on either side.
  const sidePad = { paddingLeft: Math.max(20, left), paddingRight: Math.max(20, right) };
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const expandable = Boolean(children);
  // Forms: the sheet sits in a KeyboardAvoidingView and takes its content's height.
  const keyboardMode = avoidKeyboard && !expandable;

  const [topHeight, setTopHeight] = useState(TOP_ESTIMATE);
  const bottomPad = Math.max(bottom, 16);
  const fullHeight = Math.round(windowHeight * FULL_RATIO);
  const halfHeight = Math.min(fullHeight, topHeight + bottomPad);
  // Without full content the sheet is just as tall as its top part (a form: exactly its measured
  // height, which may be taller than FULL_RATIO).
  const sheetHeight = keyboardMode ? topHeight + bottomPad : expandable ? fullHeight : halfHeight;
  // Offsets from the sheet's top position: 0 = full (or the only open height), halfY = half.
  const halfY = sheetHeight - halfHeight;
  // The top part is taller than the sheet may be (landscape, small screens): the sheet opens at
  // full height with one scrolling body (top, then children), dragged by its handle only.
  const scrollMode = !keyboardMode && topHeight + bottomPad > fullHeight;
  // Hidden: a whole screen down, so no height change can ever show a piece of it.
  const hiddenY = windowHeight;

  const translateY = useSharedValue(hiddenY);
  const dragStart = useSharedValue(0);
  // Every opening waits for the top part's real height (the content may have changed since last
  // time, e.g. an account added), so the slide goes straight there: no guess, then a jump.
  // `openedRef`: this opening's slide has started (once per opening).
  const openedRef = useRef(false);
  const topHeightRef = useRef(TOP_ESTIMATE);
  // Once a close has started: rows, the backdrop, Back and the drag are ignored, so a second tap
  // can't cancel the first one's page (or open another), and a grab can't stop the slide.
  const closingRef = useRef(false);
  const [closing, setClosing] = useState(false);

  // Stable for the gesture (which is built once per size): always calls the latest onClose.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const callOnClose = useRef(() => onCloseRef.current()).current;
  const markClosing = useRef(() => {
    closingRef.current = true;
    setClosing(true);
    // A form's keyboard goes with the sheet.
    Keyboard.dismiss();
  }).current;

  // Where the open sheet rests (half / full), kept across a turn of the screen; and the half
  // position it was last put at (a later halfY change is a real change, not the opening's own).
  const restRef = useRef<'half' | 'full'>('half');
  const lastHalfYRef = useRef(0);
  const setRest = useRef((full: boolean) => {
    restRef.current = full ? 'full' : 'half';
  }).current;

  const slideOpen = (toY: number) => {
    translateY.value = hiddenY;
    translateY.value = reduceMotion
      ? toY
      : withTiming(toY, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) });
  };

  /** This opening's slide up, to the half for a top part `height` tall (once per opening). */
  const startOpen = (height: number) => {
    if (openedRef.current || closingRef.current) return;
    openedRef.current = true;
    restRef.current = 'half';
    const half = Math.min(fullHeight, height + bottomPad);
    const toY = expandable ? fullHeight - half : 0;
    lastHalfYRef.current = toY;
    slideOpen(toY);
  };

  useEffect(() => {
    // Closed (also by a row's own action, without a slide down): back out of sight, so the next
    // opening never shows a frame of the sheet where it was; ready to take input again.
    closingRef.current = false;
    setClosing(false);
    if (!visible) {
      openedRef.current = false;
      translateY.value = hiddenY;
      return;
    }
    // Normally the content's onLayout starts the slide (onTopLayout). If no layout ever arrives,
    // open anyway with the last known height: an open Modal must never stay invisible (it would
    // take every tap and look like a frozen screen).
    const fallback = setTimeout(() => startOpen(topHeightRef.current), OPEN_FALLBACK_MS);
    return () => clearTimeout(fallback);
  }, [visible]);

  // The screen turned (or the content changed size) while open: the sheet goes straight to its new
  // resting place, in the same frame (no slide from a stale position, no backdrop flash). The
  // opening's own first measurement is skipped (lastHalfYRef): its slide is left alone.
  useEffect(() => {
    if (!visible || !openedRef.current || closingRef.current) return;
    if (halfY === lastHalfYRef.current) return;
    lastHalfYRef.current = halfY;
    cancelAnimation(translateY);
    translateY.value = restRef.current === 'full' ? 0 : halfY;
  }, [halfY, sheetHeight]);

  // Starts the slide from the layout itself (`visible` is this render's own value), so it never
  // depends on whether the effect above ran first.
  const onTopLayout = (height: number) => {
    topHeightRef.current = height;
    setTopHeight(height);
    if (visible) startOpen(height);
  };

  /** Slides down in `duration` ms, then closes and runs `after`. Only the first close counts. */
  const slideAway = (duration: number, after: () => void) => {
    if (closingRef.current) return;
    markClosing();
    const finish = () => {
      onClose();
      after();
    };
    if (reduceMotion) {
      finish();
      return;
    }
    translateY.value = withTiming(sheetHeight, { duration, easing: Easing.in(Easing.cubic) }, (done) => {
      if (done) scheduleOnRN(finish);
    });
  };

  /** Tap outside, Back. */
  const close = () => slideAway(CLOSE_MS, () => undefined);

  // Quicker when a page opens next: the page shouldn't wait long for the sheet.
  const closeThen: CloseThen = (action) => slideAway(CLOSE_THEN_MS, action);

  const render = (content: SheetContent) =>
    typeof content === 'function' ? content(closeThen, scrollMode) : content;

  // Built once per size (not on every render: Now Playing redraws ~4×/s while a story plays).
  const pan = useMemo(
    () =>
      Gesture.Pan()
        // Off once a close has started: a grab can't stop the slide (and lose the page to open).
        .enabled(!closing)
        // Only a real vertical drag takes over: taps on the rows still work.
        .activeOffsetY([-10, 10])
        .onStart(() => {
          dragStart.value = translateY.value;
        })
        .onUpdate((event) => {
          translateY.value = Math.min(sheetHeight, Math.max(0, dragStart.value + event.translationY));
        })
        .onEnd((event) => {
          const y = translateY.value;
          const velocity = event.velocityY;
          let target: number;
          if (velocity < -FLICK_VELOCITY) {
            target = 0;
          } else if (velocity > FLICK_VELOCITY) {
            // Down from (near) full: back to half; from half: closed.
            target = expandable && dragStart.value < halfY / 2 ? halfY : sheetHeight;
          } else {
            // A slow drag: the nearest resting point.
            const points = expandable ? [0, halfY, sheetHeight] : [0, sheetHeight];
            target = points.reduce((best, point) => (Math.abs(point - y) < Math.abs(best - y) ? point : best), points[0]);
          }
          if (target === sheetHeight) {
            scheduleOnRN(markClosing);
            // Carries on at the finger's speed (a flick ends fast, never slowing down first);
            // a slow drag still finishes within CLOSE_MS.
            const remaining = Math.max(0, sheetHeight - y);
            const speed = Math.max(velocity, 1);
            const duration = Math.min(CLOSE_MS, Math.max(DRAG_CLOSE_MIN_MS, (remaining / speed) * 1000));
            translateY.value = withTiming(
              sheetHeight,
              { duration, easing: Easing.out(Easing.quad) },
              (done) => {
                if (done) scheduleOnRN(callOnClose);
              },
            );
          } else {
            // Remembered for a turn of the screen: back to the same place (half / full).
            scheduleOnRN(setRest, expandable && halfY > 0 && target === 0);
            translateY.value = withSpring(target, { ...SPRING, velocity });
          }
        }),
    [closing, sheetHeight, halfY, expandable],
  );

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));
  // The backdrop darkens as the sheet comes up and fades as it goes down.
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.value, [halfY, sheetHeight], [1, 0], 'clamp'),
  }));

  return (
    <Modal
      visible={visible}
      transparent
      // The sheet animates itself (slide, drag).
      animationType="none"
      statusBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={close}>
      {/* Android needs its own gesture root inside a Modal. */}
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" />
        </Animated.View>

        {keyboardMode ? (
          // Forms: at the bottom of a KeyboardAvoidingView (moves up with the keyboard), as tall as
          // its content but never taller than the screen below the status bar (then it scrolls).
          <KeyboardAvoidingView behavior="padding" style={StyleSheet.absoluteFill} pointerEvents="box-none">
            <View style={styles.bottomAlign} pointerEvents="box-none">
              <Animated.View
                style={[
                  styles.sheetInFlow,
                  sidePad,
                  { maxHeight: windowHeight - topInset - 8, paddingBottom: bottomPad },
                  sheetStyle,
                ]}
                pointerEvents={closing ? 'none' : 'auto'}
                onLayout={(event) => onTopLayout(Math.round(event.nativeEvent.layout.height) - bottomPad)}
                accessibilityViewIsModal>
                <GestureDetector gesture={pan}>
                  <View style={[styles.handleArea, styles.handleAreaTall]}>
                    <View style={styles.handle} />
                  </View>
                </GestureDetector>
                <View style={styles.shrink}>{render(top)}</View>
              </Animated.View>
            </View>
          </KeyboardAvoidingView>
        ) : scrollMode ? (
          // Doesn't fit (landscape, small screens): full height, the handle drags, everything else
          // (top, then children) scrolls in one body. The top is measured inside the scroll, at its
          // natural height, so the fit check never loops.
          <Animated.View
            style={[styles.sheet, sidePad, { height: sheetHeight }, sheetStyle]}
            pointerEvents={closing ? 'none' : 'auto'}
            accessibilityViewIsModal>
            <GestureDetector gesture={pan}>
              <View style={[styles.handleArea, styles.handleAreaTall]}>
                <View style={styles.handle} />
              </View>
            </GestureDetector>
            <ScrollView
              style={styles.full}
              contentContainerStyle={{ paddingBottom: bottomPad }}
              showsVerticalScrollIndicator={false}>
              <View onLayout={(event) => onTopLayout(Math.round(event.nativeEvent.layout.height) + HANDLE_TALL_HEIGHT)}>
                {render(top)}
              </View>
              {children ? render(children) : null}
            </ScrollView>
          </Animated.View>
        ) : (
          <Animated.View
            style={[styles.sheet, sidePad, { height: sheetHeight }, sheetStyle]}
            // While closing, its rows take no more taps.
            pointerEvents={closing ? 'none' : 'auto'}
            accessibilityViewIsModal>
            <View onLayout={(event) => onTopLayout(Math.round(event.nativeEvent.layout.height))}>
              {dragHandleOnly ? (
                <>
                  <GestureDetector gesture={pan}>
                    <View style={[styles.handleArea, styles.handleAreaTall]}>
                      <View style={styles.handle} />
                    </View>
                  </GestureDetector>
                  {render(top)}
                </>
              ) : (
                <GestureDetector gesture={pan}>
                  <View>
                    {/* A taller strip than the handle itself, so it is easy to grab. */}
                    <View style={styles.handleArea}>
                      <View style={styles.handle} />
                    </View>
                    {render(top)}
                  </View>
                </GestureDetector>
              )}
            </View>
            {children ? <View style={[styles.full, { paddingBottom: bottomPad }]}>{render(children)}</View> : null}
          </Animated.View>
        )}
      </GestureHandlerRootView>
    </Modal>
  );
};

// The look of the earlier sheets (accountSwitcherModal).
const makeStyles = (colors: ThemeColors) => ({
  root: { flex: 1 },
  backdrop: { backgroundColor: colors.overlay },
  sheet: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.cardBg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.borderLight,
    paddingHorizontal: 20,
  },
  // A form sheet (keyboardMode): in the layout flow, at the bottom of the screen.
  bottomAlign: { flex: 1, justifyContent: 'flex-end' as const },
  sheetInFlow: {
    backgroundColor: colors.cardBg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.borderLight,
    paddingHorizontal: 20,
  },
  // The content may shrink under the height cap (it scrolls inside).
  shrink: { flexShrink: 1 },
  handleArea: { paddingTop: 10, paddingBottom: 14, alignItems: 'center' as const },
  // Drag on the handle only: a taller strip, easier to grab.
  handleAreaTall: { paddingTop: 14, paddingBottom: 14 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderLight },
  full: { flex: 1 },
});
