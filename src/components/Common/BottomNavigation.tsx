import React, { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { RootScreen } from '../../Types';
import { theme, ThemeColors } from '../../Theme/Index';
import { useAppTheme, useThemedStyles } from '../../Theme/ThemeProvider';

// Icon + label row, above the bottom gap.
const TAB_ROW_HEIGHT = 52;
// The soft pill behind the active icon (and the icon's slot, the same size).
const PILL_WIDTH = 56;
const PILL_HEIGHT = 30;
const PILL_MS = 260;
const FADE_MS = 180;
const EASE = Easing.bezier(0.4, 0, 0.2, 1);

/** The inset is the bottom gap; a small one only where the phone has no nav bar. */
const bottomGapFor = (insetBottom: number) => Math.max(insetBottom, 8);

/** Full height of the tab bar on this phone (for laying things out above it). */
export const bottomNavigationHeight = (insetBottom: number) =>
  TAB_ROW_HEIGHT + bottomGapFor(insetBottom);

type IconName = keyof typeof MaterialIcons.glyphMap;

const TABS: { key: RootScreen; label: string; icon: IconName }[] = [
  { key: 'Home', label: 'Home', icon: 'home' },
  { key: 'Search', label: 'Search', icon: 'search' },
  { key: 'Voices', label: 'Voices', icon: 'mic' },
  { key: 'Create', label: 'Create', icon: 'auto-awesome' },
  { key: 'Profile', label: 'Profile', icon: 'person' },
];

interface BottomNavProps {
  activeScreen: RootScreen;
  onSelectTab: (screen: RootScreen) => void;
}

/**
 * The bottom tab bar. A tab answers the moment a finger touches it; a soft pill slides behind the
 * new tab's icon, the icon pops a little and its colour (and the label's) fades in. With "Reduce
 * motion" on, every change is instant.
 */
export const BottomNavigation: React.FC<BottomNavProps> = ({ activeScreen, onSelectTab }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const reduceMotion = useReducedMotion();
  // Edge-to-edge: the phone's nav bar (3-button, gesture line, iPhone home indicator) draws over
  // the app. The bar's background runs under it; the tabs sit just above it. 0 when there is none.
  const { bottom } = useSafeAreaInsets();
  const bottomGap = bottomGapFor(bottom);

  const activeIndex = TABS.findIndex((tab) => tab.key === activeScreen);
  // The bar's width (the tabs share it equally) and the icon slot's top, both measured.
  const [barWidth, setBarWidth] = useState(0);
  const [pillTop, setPillTop] = useState<number | null>(null);
  const pillX = useSharedValue(0);
  const pillOpacity = useSharedValue(0);
  // The first placement is not animated: the pill never flies in when the bar appears.
  const placedRef = useRef(false);

  useEffect(() => {
    if (barWidth === 0 || pillTop === null) return;
    if (activeIndex < 0) {
      pillOpacity.value = withTiming(0, { duration: reduceMotion ? 0 : FADE_MS });
      return;
    }
    const tabWidth = barWidth / TABS.length;
    const target = activeIndex * tabWidth + (tabWidth - PILL_WIDTH) / 2;
    if (!placedRef.current || reduceMotion) {
      placedRef.current = true;
      pillX.value = target;
      pillOpacity.value = 1;
      return;
    }
    pillX.value = withTiming(target, { duration: PILL_MS, easing: EASE });
    pillOpacity.value = withTiming(1, { duration: FADE_MS });
  }, [activeIndex, barWidth, pillTop, reduceMotion, pillX, pillOpacity]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: pillOpacity.value,
    transform: [{ translateX: pillX.value }],
  }));

  return (
    <View
      style={[styles.container, { height: bottomNavigationHeight(bottom), paddingBottom: bottomGap }]}
      onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
      accessibilityRole="tablist">
      {pillTop !== null ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.pill, { top: pillTop, backgroundColor: `${colors.primary}1F` }, pillStyle]}
        />
      ) : null}
      {TABS.map((tab, index) => (
        <TabItem
          key={tab.key}
          label={tab.label}
          icon={tab.icon}
          active={index === activeIndex}
          onPress={() => onSelectTab(tab.key)}
          onIconLayout={index === 0 ? setPillTop : undefined}
        />
      ))}
    </View>
  );
};

/** One tab: its icon cross-fades from grey to the accent colour (with a small pop) and its label
 * fades the same way. */
const TabItem: React.FC<{
  label: string;
  icon: IconName;
  active: boolean;
  onPress: () => void;
  /** Reports where the icon slot sits in the tab (for the pill). */
  onIconLayout?: (top: number) => void;
}> = ({ label, icon, active, onPress, onIconLayout }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(active ? 1 : 0);
  const scale = useSharedValue(active ? 1.08 : 1);
  const firstRef = useRef(true);

  useEffect(() => {
    // The first draw is as it is: no animation when the bar appears.
    if (firstRef.current) {
      firstRef.current = false;
      return;
    }
    if (reduceMotion) {
      progress.value = active ? 1 : 0;
      scale.value = active ? 1.08 : 1;
      return;
    }
    progress.value = withTiming(active ? 1 : 0, { duration: FADE_MS, easing: EASE });
    scale.value = active
      ? withSequence(
          withTiming(1.12, { duration: 140, easing: EASE }),
          withTiming(1.08, { duration: 140, easing: EASE }),
        )
      : withTiming(1, { duration: FADE_MS, easing: EASE });
  }, [active, reduceMotion, progress, scale]);

  const slotStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const activeIconStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const idleIconStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  const labelStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.value, [0, 1], [colors.textMuted, colors.primary]),
  }));

  return (
    <Pressable
      style={styles.tab}
      // On touch, not on release: the switch starts the moment the finger lands.
      onPressIn={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}>
      <Animated.View
        style={[styles.iconSlot, slotStyle]}
        onLayout={onIconLayout ? (event) => onIconLayout(event.nativeEvent.layout.y) : undefined}>
        <Animated.View style={[styles.iconLayer, idleIconStyle]}>
          <MaterialIcons name={icon} size={24} color={colors.textMuted} />
        </Animated.View>
        <Animated.View style={[styles.iconLayer, activeIconStyle]}>
          <MaterialIcons name={icon} size={24} color={colors.primary} />
        </Animated.View>
      </Animated.View>
      <Animated.Text style={[styles.label, active && styles.activeLabel, labelStyle]}>{label}</Animated.Text>
    </Pressable>
  );
};

const makeStyles = (colors: ThemeColors) => ({
  container: {
    backgroundColor: colors.navBg,
    flexDirection: 'row' as const,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  pill: {
    position: 'absolute' as const,
    left: 0,
    width: PILL_WIDTH,
    height: PILL_HEIGHT,
    borderRadius: PILL_HEIGHT / 2,
  },
  tab: {
    flex: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  iconSlot: {
    width: PILL_WIDTH,
    height: PILL_HEIGHT,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  iconLayer: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  label: {
    ...theme.typography.caption,
    color: colors.textMuted,
    marginTop: 2,
  },
  activeLabel: {
    ...theme.typography.badge,
    color: colors.primary,
    marginTop: 2,
  },
});
