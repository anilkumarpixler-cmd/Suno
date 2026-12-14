import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { tabBarPosition } from './TabPager';
import { RootScreen } from '../../Types';
import { theme, ThemeColors } from '../../Theme/Index';
import { useAppTheme, useThemedStyles } from '../../Theme/ThemeProvider';

// Icon + label row, above the bottom gap.
const TAB_ROW_HEIGHT = 52;
// The soft pill behind the active icon (and the icon's slot, the same size).
const PILL_WIDTH = 56;
const PILL_HEIGHT = 30;
const FADE_MS = 180;
const LAST_TAB = 4;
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
 * The tab bar's position, kept inside the bar (a swipe past Home or Profile stretches it). Takes
 * the value, not the shared value: Reanimated only redraws for shared values read directly in an
 * animated style or reaction, never for ones read inside a helper.
 */
const clampTab = (position: number) => {
  'worklet';
  return Math.min(LAST_TAB, Math.max(0, position));
};

/**
 * The bottom tab bar. A tab answers the moment a finger touches it. A soft pill sits behind the
 * shown tab's icon and moves with the pages: with the finger during a swipe, with the slide on a
 * tap. Halfway to a tab its icon pops a little and its colour (and the label's) fades in. With
 * "Reduce motion" on, the colours change at once.
 */
export const BottomNavigation: React.FC<BottomNavProps> = ({ activeScreen, onSelectTab }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  // Edge-to-edge: the phone's nav bar (3-button, gesture line, iPhone home indicator) draws over
  // the app. The bar's background runs under it; the tabs sit just above it. 0 when there is none.
  const { bottom } = useSafeAreaInsets();
  const bottomGap = bottomGapFor(bottom);

  const activeIndex = TABS.findIndex((tab) => tab.key === activeScreen);
  // The bar's width (the tabs share it equally) and the icon slot's top, both measured.
  const [barWidth, setBarWidth] = useState(0);
  const [pillTop, setPillTop] = useState<number | null>(null);
  const barWidthSV = useSharedValue(0);
  useEffect(() => {
    barWidthSV.value = barWidth;
  }, [barWidth, barWidthSV]);

  const pillStyle = useAnimatedStyle(() => {
    const tabWidth = barWidthSV.value / TABS.length;
    return {
      // Hidden until the bar is measured: the pill never flies in when the bar appears.
      opacity: tabWidth > 0 ? 1 : 0,
      transform: [
        { translateX: clampTab(tabBarPosition.value) * tabWidth + (tabWidth - PILL_WIDTH) / 2 },
      ],
    };
  });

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
          index={index}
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

/** One tab: once the pill is more than halfway to it, its icon cross-fades from grey to the accent
 * colour (with a small pop) and its label fades the same way, to the bold accent label. */
const TabItem: React.FC<{
  index: number;
  label: string;
  icon: IconName;
  /** The tab shown (for screen readers; the look follows the pill). */
  active: boolean;
  onPress: () => void;
  /** Reports where the icon slot sits in the tab (for the pill). */
  onIconLayout?: (top: number) => void;
}> = ({ index, label, icon, active, onPress, onIconLayout }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(active ? 1 : 0);
  const scale = useSharedValue(active ? 1.08 : 1);

  // On the UI thread, every frame the pill moves: it switches when the pill passes halfway.
  useAnimatedReaction(
    () => Math.round(clampTab(tabBarPosition.value)) === index,
    (on, wasOn) => {
      if (on === wasOn) return;
      // The first draw is as it is (no animation when the bar appears), and with Reduce motion.
      if (wasOn === null || reduceMotion) {
        progress.value = on ? 1 : 0;
        scale.value = on ? 1.08 : 1;
        return;
      }
      progress.value = withTiming(on ? 1 : 0, { duration: FADE_MS, easing: EASE });
      scale.value = on
        ? withSequence(
            withTiming(1.12, { duration: 140, easing: EASE }),
            withTiming(1.08, { duration: 140, easing: EASE }),
          )
        : withTiming(1, { duration: FADE_MS, easing: EASE });
    },
    [index, reduceMotion],
  );

  const slotStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const activeIconStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const idleIconStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  const activeLabelStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const idleLabelStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));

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
      {/* Grey label and bold accent label on top of each other, cross-faded with the icon. */}
      <View style={styles.labelSlot}>
        <Animated.Text style={[styles.label, idleLabelStyle]}>{label}</Animated.Text>
        <Animated.Text style={[styles.label, styles.activeLabel, styles.labelLayer, activeLabelStyle]}>
          {label}
        </Animated.Text>
      </View>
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
  // The bold label's height for every tab, so nothing shifts when a tab lights up.
  labelSlot: {
    marginTop: 2,
    height: theme.typography.badge.lineHeight,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  labelLayer: {
    position: 'absolute' as const,
  },
  label: {
    ...theme.typography.caption,
    color: colors.textMuted,
  },
  activeLabel: {
    ...theme.typography.badge,
    color: colors.primary,
  },
});
