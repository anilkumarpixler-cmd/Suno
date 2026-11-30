import React, { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useApp } from '../../Context/AppContext';
import { theme, ThemeColors } from '../../Theme/Index';
import { useThemedStyles } from '../../Theme/ThemeProvider';

/** The bar's height: _layout.tsx lifts the toasts by this while it shows. */
export const NETWORK_BANNER_HEIGHT = 32;
// "No network connection" hides by itself after this; "Back online" after BACK_ONLINE_MS.
const OFFLINE_MS = 2000;
const BACK_ONLINE_MS = 1000;
const SHOW_MS = 220;
const HIDE_MS = 200;

type Mode = 'hidden' | 'offline' | 'backOnline';

type NetworkBannerProps = {
  /** Distance from the screen bottom: above the tab bar / mini player (as the toasts). */
  bottom: number;
  /** Tells _layout whether the bar is up, so toasts sit above it. */
  onShownChange: (shown: boolean) => void;
};

/**
 * A bar at the bottom of every page while the phone has no network: "No network connection"
 * (dark). When it's back: "Back online" (green) for 2 s, then it slides away. A server that doesn't
 * answer has its own "Server not connected" on the pages, not this bar. Takes no taps.
 */
export const NetworkBanner = ({ bottom, onShownChange }: NetworkBannerProps) => {
  const { connection } = useApp();
  const styles = useThemedStyles(makeStyles);
  const reduceMotion = useReducedMotion();
  const [mode, setMode] = useState<Mode>(connection === 'noNetwork' ? 'offline' : 'hidden');
  const progress = useSharedValue(connection === 'noNetwork' ? 1 : 0);
  // The network went away (the bar may have hidden itself since): its return shows "Back online".
  const wasOfflineRef = useRef(connection === 'noNetwork');

  // No network → the bar; network back after it → "Back online" for a moment.
  useEffect(() => {
    if (connection === 'noNetwork') {
      wasOfflineRef.current = true;
      setMode('offline');
      return;
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setMode('backOnline');
    }
  }, [connection]);

  // Both hide by themselves: "No network connection" after 4 s, "Back online" after 2 s.
  useEffect(() => {
    if (mode === 'hidden') return;
    const timer = setTimeout(() => setMode('hidden'), mode === 'offline' ? OFFLINE_MS : BACK_ONLINE_MS);
    return () => clearTimeout(timer);
  }, [mode]);

  // Slide / fade with the mode; _layout learns whether it is up.
  useEffect(() => {
    const shown = mode !== 'hidden';
    onShownChange(shown);
    progress.value = reduceMotion
      ? shown ? 1 : 0
      : withTiming(shown ? 1 : 0, {
          duration: shown ? SHOW_MS : HIDE_MS,
          easing: shown ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
        });
  }, [mode]);

  // Gone with the page (e.g. logged out): toasts back to their normal place.
  useEffect(() => () => onShownChange(false), []);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 16 }],
  }));

  // What the bar last showed: while it fades out ('hidden') it keeps that colour and text. Read
  // from `mode` alone, a hiding green "Back online" turned red "No network connection" for its
  // whole fade, which looked like the network was lost again.
  const lastShownRef = useRef<Exclude<Mode, 'hidden'>>('offline');
  if (mode !== 'hidden') lastShownRef.current = mode;
  const backOnline = lastShownRef.current === 'backOnline';
  const label = backOnline ? 'Back online' : 'No network connection';

  return (
    <Animated.View
      style={[styles.bar, backOnline ? styles.barOnline : styles.barOffline, { bottom }, animatedStyle]}
      pointerEvents="none"
      accessible={mode !== 'hidden'}
      accessibilityLabel={label}
      accessibilityLiveRegion="polite">
      <MaterialIcons name={backOnline ? 'check-circle' : 'wifi-off'} size={16} color="#FFFFFF" />
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </Animated.View>
  );
};

const makeStyles = (colors: ThemeColors) => ({
  bar: {
    position: 'absolute' as const,
    // Full width, square corners: a strip across the bottom.
    left: 0,
    right: 0,
    height: NETWORK_BANNER_HEIGHT,
    paddingHorizontal: 16,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    elevation: 6,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  // Red while there's no network, green when it's back; white text on both.
  barOffline: { backgroundColor: colors.danger },
  barOnline: { backgroundColor: colors.success },
  text: { ...theme.typography.section, fontSize: 13, color: '#FFFFFF', flex: 1 },
});
