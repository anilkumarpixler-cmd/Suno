import React, { useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useApp } from '../../Context/AppContext';
import { useAppSelector } from '../../store';
import { theme, ThemeColors } from '../../Theme/Index';
import { useAppTheme, useThemedStyles } from '../../Theme/ThemeProvider';
import { StoryArt } from './StoryArt';

const formatTime = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

// Card swipe: right = next story, left = previous. Far enough or a quick flick.
const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 0.5;
// Sideways movement before the card takes the touch (a tap or a vertical scroll never does).
const SWIPE_START = 12;
const SWIPE_OUT_MS = 150;
const SWIPE_IN_MS = 180;

export const MiniPlayerBar: React.FC = () => {
  const {
    activeStory,
    isPlaying,
    isPreparingAudio,
    seekTo,
    skipTime,
    playNextStory,
    playPreviousStory,
    togglePlayPause,
    setCurrentScreen,
    playingNarrator: narrator,
  } = useApp();
  // The playback clock (Redux): this bar redraws on its ticks, the screen behind it doesn't.
  const currentTime = useAppSelector((state) => state.playback.currentTime);
  const trackDuration = useAppSelector((state) => state.playback.duration);
  const { colors } = useAppTheme();
  const styles = useThemedStyles(makeStyles);
  const barRef = useRef<View>(null);
  const barWidthRef = useRef(1);
  const barPageXRef = useRef(0);
  const durationRef = useRef(1);
  const seekToRef = useRef(seekTo);
  seekToRef.current = seekTo;

  const duration = Math.max(1, trackDuration || activeStory?.duration || 1);
  durationRef.current = duration;

  // As on Now Playing: dragging only moves the line; the story seeks once, on release.
  const [dragTime, setDragTime] = useState<number | null>(null);
  const dragTimeRef = useRef<number | null>(null);

  const scrubberPan = useMemo(() => {
    const track = (pageX: number) => {
      const width = barWidthRef.current;
      if (width <= 0) return;
      const time =
        Math.max(0, Math.min(1, (pageX - barPageXRef.current) / width)) * durationRef.current;
      if (dragTimeRef.current === null || Math.floor(time) !== Math.floor(dragTimeRef.current)) {
        setDragTime(time);
      }
      dragTimeRef.current = time;
    };
    const release = () => {
      const time = dragTimeRef.current;
      dragTimeRef.current = null;
      setDragTime(null);
      if (time !== null) seekToRef.current(time);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      // pageX, not locationX: locationX is relative to whichever view reports the touch, so it
      // often read 0 and every tap seeked to the start.
      onPanResponderGrant: (event) => track(event.nativeEvent.pageX),
      onPanResponderMove: (event) => track(event.nativeEvent.pageX),
      onPanResponderRelease: release,
      onPanResponderTerminate: release,
    });
  }, []);

  // Only the title area (artwork, title, narrator) follows the finger, clipped to its own space.
  const translateX = useRef(new Animated.Value(0)).current;
  const swipeWidthRef = useRef(200);
  const storyIdRef = useRef(activeStory?.id);
  storyIdRef.current = activeStory?.id;
  const swipeActionsRef = useRef({ playNextStory, playPreviousStory });
  swipeActionsRef.current = { playNextStory, playPreviousStory };
  // A swipe still sliding out: no new swipe starts until it is back.
  const swipingRef = useRef(false);

  const titlePan = useMemo(() => {
    const settleBack = () =>
      Animated.spring(translateX, { toValue: 0, bounciness: 4, useNativeDriver: true }).start();
    return PanResponder.create({
      // Taps stay with the title (opens Now Playing).
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_event, gesture) =>
        !swipingRef.current &&
        Math.abs(gesture.dx) > SWIPE_START &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 2,
      onPanResponderMove: (_event, gesture) => translateX.setValue(gesture.dx),
      onPanResponderRelease: (_event, gesture) => {
        const next = gesture.dx > SWIPE_DISTANCE || (gesture.dx > 0 && gesture.vx > SWIPE_VELOCITY);
        const previous =
          gesture.dx < -SWIPE_DISTANCE || (gesture.dx < 0 && gesture.vx < -SWIPE_VELOCITY);
        const fromStoryId = storyIdRef.current;
        if ((!next && !previous) || !fromStoryId) {
          settleBack();
          return;
        }
        swipingRef.current = true;
        const out = (next ? 1 : -1) * swipeWidthRef.current;
        // Same as the ⏮ / ⏭ buttons: stays on this screen.
        if (next) swipeActionsRef.current.playNextStory(false);
        else swipeActionsRef.current.playPreviousStory(false);
        Animated.timing(translateX, {
          toValue: out,
          duration: SWIPE_OUT_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }).start(() => {
          // Another story now: it comes in from the other side. The same one (sleep mode blocked
          // it, or ⏮ restarted it after 3 s): it comes back from the side it left.
          if (storyIdRef.current !== fromStoryId) translateX.setValue(-out);
          Animated.timing(translateX, {
            toValue: 0,
            duration: SWIPE_IN_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }).start(() => {
            swipingRef.current = false;
          });
        });
      },
      onPanResponderTerminate: settleBack,
    });
  }, [translateX]);

  if (!activeStory) return null;

  const progressPct = Math.min(100, Math.max(0, ((dragTime ?? currentTime) / duration) * 100));

  const onSliderLayout = () => {
    barRef.current?.measure((_x, _y, width, _height, pageX) => {
      barWidthRef.current = width;
      barPageXRef.current = pageX;
    });
  };

  return (
    <View style={styles.bar}>
      <View style={styles.clip}>
        {/* A tap anywhere on the bar opens Now Playing; its buttons only control playback.
            Not one screen-reader element: that would hide the buttons inside it, so "Open" is
            announced on the title area and each control is reachable on its own.
            Swipe right / left on the title area: next / previous story. Only that area slides
            (inside its own space); the card, its buttons and the progress line stay in place. */}
        <Pressable
          style={styles.row}
          onPress={() => setCurrentScreen('NowPlaying')}
          accessible={false}>
          <View
            style={styles.infoClip}
            onLayout={(event) => {
              swipeWidthRef.current = Math.max(1, event.nativeEvent.layout.width);
            }}
            {...titlePan.panHandlers}>
            <Animated.View style={{ transform: [{ translateX }] }}>
              <Pressable
                style={styles.info}
                onPress={() => setCurrentScreen('NowPlaying')}
                accessibilityRole="button"
                accessibilityLabel={`Open ${activeStory.title}, ${narrator?.name || 'System Voice'}`}
                accessibilityHint="Opens Now Playing">
                <View style={styles.artBox}>
                  <StoryArt category={activeStory.category} emoji={activeStory.artwork} size={26} />
                </View>
                <View style={styles.textCol}>
                  <Text style={styles.title} numberOfLines={1}>
                    {activeStory.title}
                  </Text>
                  <Text style={styles.subtitle} numberOfLines={1}>
                    {narrator?.name || 'System Voice'}
                  </Text>
                </View>
              </Pressable>
            </Animated.View>
          </View>

          <View style={styles.controls}>
            <TouchableOpacity
              style={styles.ctrlBtn}
              onPress={() => playPreviousStory(false)}
              accessibilityRole="button"
              accessibilityLabel="Previous story">
              <MaterialIcons name="skip-previous" size={26} color={colors.textDark} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.ctrlBtn}
              onPress={() => skipTime(-10)}
              accessibilityRole="button"
              accessibilityLabel="Rewind 10 seconds">
              <MaterialIcons name="replay-10" size={24} color={colors.textDark} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.playBtn, isPreparingAudio && styles.playBtnDisabled]}
              onPress={togglePlayPause}
              disabled={isPreparingAudio}
              accessibilityRole="button"
              accessibilityLabel={isPreparingAudio ? 'Preparing voice' : isPlaying ? 'Pause' : 'Play'}
              accessibilityState={{ disabled: isPreparingAudio }}>
              {isPreparingAudio ? (
                <MaterialIcons name="more-horiz" size={24} color={colors.onPrimary} />
              ) : (
                <MaterialIcons
                  name={isPlaying ? 'pause' : 'play-arrow'}
                  size={30}
                  color={colors.onPrimary}
                />
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.ctrlBtn}
              onPress={() => skipTime(10)}
              accessibilityRole="button"
              accessibilityLabel="Forward 10 seconds">
              <MaterialIcons name="forward-10" size={24} color={colors.textDark} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.ctrlBtn}
              onPress={() => playNextStory(false)}
              accessibilityRole="button"
              accessibilityLabel="Next story">
              <MaterialIcons name="skip-next" size={26} color={colors.textDark} />
            </TouchableOpacity>
          </View>
        </Pressable>

        <View
          ref={barRef}
          style={styles.sliderHit}
          onLayout={onSliderLayout}
          {...scrubberPan.panHandlers}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Playback progress"
          // Screen readers can't drag: swipe up / down skips 10 s, and the position is read out.
          accessibilityValue={{
            min: 0,
            max: Math.round(duration),
            now: Math.round(Math.min(currentTime, duration)),
            text: `${formatTime(currentTime)} of ${formatTime(duration)}`,
          }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(event) =>
            skipTime(event.nativeEvent.actionName === 'increment' ? 10 : -10)
          }>
          <View style={styles.sliderBg} pointerEvents="none">
            <View style={[styles.sliderFill, { width: `${progressPct}%` }]} />
          </View>
        </View>
      </View>
    </View>
  );
};

const makeStyles = (colors: ThemeColors) => ({
  bar: {
    marginHorizontal: 10,
    marginBottom: 8,
    // Pill: fully rounded left and right ends (half the card's ~58 height).
    borderRadius: 30,
    backgroundColor: colors.navBg,
    borderWidth: 1,
    borderColor: colors.borderLight,
    // Lifts the card off the screen. On the outer view: iOS clips a shadow under overflow hidden.
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  clip: {
    // Clips the progress line at the bottom to the rounded corners.
    borderRadius: 29,
    overflow: 'hidden' as const,
  },
  sliderHit: {
    width: '100%' as const,
    height: 10,
    justifyContent: 'flex-end' as const,
  },
  sliderBg: {
    alignSelf: 'stretch' as const,
    width: '100%' as const,
    height: 3,
    backgroundColor: colors.pillBg,
  },
  sliderFill: {
    height: '100%' as const,
    backgroundColor: colors.primary,
  },
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    // Wider than the corners' curve, so the artwork and the last button stay clear of it.
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 2,
  },
  // The title area's space: the title slides inside it and never over the buttons.
  infoClip: {
    flex: 1,
    marginRight: 8,
    minWidth: 0,
    overflow: 'hidden' as const,
  },
  info: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  artBox: {
    width: 38,
    height: 38,
    // Round, to match the pill.
    borderRadius: 19,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginRight: 10,
  },
  textCol: { flex: 1, minWidth: 0 },
  title: { ...theme.typography.cardTitle, fontSize: 15, lineHeight: 20, color: colors.textDark },
  subtitle: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
  controls: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 2,
  },
  ctrlBtn: {
    width: 34,
    height: 38,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  playBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginHorizontal: 2,
    // Raised play button, in the card's 3D style.
    shadowColor: colors.primary,
    shadowOpacity: 0.35,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  playBtnDisabled: { opacity: 0.6 },
});
