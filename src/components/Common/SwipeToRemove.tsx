import React, { useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ThemeColors, theme } from '../../Theme/Index';
import { useThemedStyles } from '../../Theme/ThemeProvider';

// Swiped further than this part of the row (or flicked): removed. Else it springs back.
const REMOVE_RATIO = 0.35;
const FLICK_VELOCITY = 900;
const OUT_MS = 160;

type SwipeToRemoveProps = {
  /** Off (e.g. while selecting): the row doesn't move. */
  enabled: boolean;
  onRemove: () => void;
  children: React.ReactNode;
};

/**
 * A row that is removed by swiping it left or right: a red "Remove" shows behind it, past about a
 * third of its width (or a flick) it slides out and `onRemove` runs. Light on purpose (one gesture,
 * one value per row), so a list of them builds fast; vertical scrolling still works (the drag only
 * starts sideways).
 */
export const SwipeToRemove = ({ enabled, onRemove, children }: SwipeToRemoveProps) => {
  const styles = useThemedStyles(makeStyles);
  const translateX = useSharedValue(0);
  const width = useSharedValue(0);
  // Stable for the gesture: always calls the latest onRemove.
  const onRemoveRef = useRef(onRemove);
  onRemoveRef.current = onRemove;
  const callOnRemove = useRef(() => onRemoveRef.current()).current;

  // Built once per row (and when `enabled` changes), not on every redraw of the list.
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(enabled)
        // Sideways only: a vertical move lets the list scroll instead.
        .activeOffsetX([-12, 12])
        .failOffsetY([-10, 10])
        .onUpdate((event) => {
          translateX.value = event.translationX;
        })
        .onEnd((event) => {
          const far = Math.abs(translateX.value) > width.value * REMOVE_RATIO;
          const flick = Math.abs(event.velocityX) > FLICK_VELOCITY;
          if (width.value > 0 && (far || flick)) {
            const out = (translateX.value + event.velocityX * 0.05 >= 0 ? 1 : -1) * width.value;
            translateX.value = withTiming(out, { duration: OUT_MS }, (done) => {
              if (done) scheduleOnRN(callOnRemove);
            });
          } else {
            translateX.value = withSpring(0, { damping: 20, stiffness: 260 });
          }
        }),
    [enabled],
  );

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: translateX.value }] }));
  // Which side's "Remove" shows: the one the row moves away from.
  const leftLabelStyle = useAnimatedStyle(() => ({ opacity: translateX.value > 0 ? 1 : 0 }));
  const rightLabelStyle = useAnimatedStyle(() => ({ opacity: translateX.value < 0 ? 1 : 0 }));

  return (
    <View
      style={styles.container}
      onLayout={(event) => {
        width.value = event.nativeEvent.layout.width;
      }}>
      {/* Behind the row: red with "Remove" on the side being uncovered. */}
      <View style={[StyleSheet.absoluteFill, styles.behind]}>
        <Animated.View style={[styles.label, leftLabelStyle]}>
          <MaterialIcons name="delete-outline" size={22} color="#FFFFFF" />
          <Text style={styles.labelText}>Remove</Text>
        </Animated.View>
        <Animated.View style={[styles.label, rightLabelStyle]}>
          <Text style={styles.labelText}>Remove</Text>
          <MaterialIcons name="delete-outline" size={22} color="#FFFFFF" />
        </Animated.View>
      </View>
      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
};

const makeStyles = (colors: ThemeColors) => ({
  container: { borderRadius: 16, overflow: 'hidden' as const },
  behind: {
    backgroundColor: colors.danger,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    paddingHorizontal: 20,
  },
  label: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6 },
  labelText: { ...theme.typography.section, color: '#FFFFFF' },
});
