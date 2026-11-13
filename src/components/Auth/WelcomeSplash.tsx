import React, { useEffect, useRef } from 'react';
import { BackHandler, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import Animated, { Easing, FadeIn, Keyframe } from 'react-native-reanimated';
import { theme } from '../../Theme/Index';

/** Same colour as the app's launch splash (app.json → expo-splash-screen). */
const SPLASH_BACKGROUND = '#1b083d';
const APP_ICON = require('../../../assets/images/new icon.png');

const smoothEase = Easing.bezierFn(0.25, 0.1, 0.25, 1);

const FADE_IN_MS = 250;
const ICON_MS = 600;
const TEXT_DELAY_MS = 300;
const TEXT_MS = 500;
/** Time from the start until the splash begins to fade into the next page. */
const SHOW_MS = 1800;
const FADE_OUT_MS = 500;

/** The app icon grows gently into place while it fades in. No bounce. */
const iconEnter = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.8 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: smoothEase },
}).duration(ICON_MS);

/** "Welcome, <name>" rises a little while it fades in, just after the icon. */
const textEnter = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 12 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: smoothEase },
})
  .delay(TEXT_DELAY_MS)
  .duration(TEXT_MS);

/** Leaving: the splash fades out while opening up slightly, so the next page shows through. */
const splashExit = new Keyframe({
  0: { opacity: 1, transform: [{ scale: 1 }] },
  100: { opacity: 0, transform: [{ scale: 1.06 }], easing: smoothEase },
}).duration(FADE_OUT_MS);

/**
 * Shown right after a login / signup: the app icon and "Welcome, <name>" on the launch splash's
 * colour, then it fades smoothly into Home.
 */
export const WelcomeSplash: React.FC<{ name: string; onDone: () => void }> = ({ name, onDone }) => {
  // Latest callback, so a re-render (new function) never restarts the timer.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const timer = setTimeout(() => onDoneRef.current(), SHOW_MS);
    // Back does nothing while it shows (Home would otherwise close the app behind it).
    const back = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => {
      clearTimeout(timer);
      back.remove();
    };
  }, []);

  return (
    <Animated.View
      entering={FadeIn.duration(FADE_IN_MS)}
      exiting={splashExit}
      // Takes every tap, so nothing on Home can be pressed until it is gone.
      onStartShouldSetResponder={() => true}
      style={styles.fill}
      accessibilityLiveRegion="polite"
      accessibilityLabel={`Welcome, ${name}`}>
      {/* Light status bar icons on the dark splash. */}
      <StatusBar style="light" />
      <Animated.View entering={iconEnter} style={styles.iconWrap}>
        <Image source={APP_ICON} style={styles.icon} contentFit="contain" />
      </Animated.View>
      <Animated.Text entering={textEnter} style={styles.welcome} numberOfLines={2}>
        {`Welcome, ${name}`}
      </Animated.Text>
    </Animated.View>
  );
};

const ICON_SIZE = 132;

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: SPLASH_BACKGROUND,
  },
  iconWrap: {
    width: ICON_SIZE,
    height: ICON_SIZE,
    borderRadius: 32,
    overflow: 'hidden',
    marginBottom: 28,
  },
  icon: { width: ICON_SIZE, height: ICON_SIZE },
  welcome: { ...theme.typography.hero, color: '#FFFFFF', textAlign: 'center' },
});
