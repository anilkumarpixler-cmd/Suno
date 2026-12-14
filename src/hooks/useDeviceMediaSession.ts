import { useEffect, useRef } from 'react';
import {
  addDeviceMediaSessionListener,
  DeviceMediaCommand,
  setDeviceMediaSession,
  stopDeviceMediaSession,
} from '../../modules/suno-media-session';
import { store } from '../store';
import { Story } from '../Types';

const ALBUM_TITLE = 'Suno Stories';
// Position drift (seconds) from the native extrapolation before the card is resynced.
const RESYNC_THRESHOLD = 1.5;
// A play / pause shown on the card at the tap (showPlaying) wins over the last render's state for
// at most this long: the render that follows normally confirms it well before.
const SHOWN_PLAYING_MS = 3000;

type UseDeviceMediaSessionArgs = {
  /** True while a story is playing, paused or preparing (Android card stays up across sources). */
  active: boolean;
  story: Story | null;
  narratorName?: string;
  isPlaying: boolean;
  /** No audio yet: the story starts, or waits for its next chunk (the widget's "Preparing …"). */
  preparing: boolean;
  /** The player's story right now (its ref): ahead of `story` while a new story starts. */
  currentStoryId: () => string | undefined;
  speed: number;
  /** True for System Voice; false while expo-audio plays the narrator track and owns focus. */
  manageAudioFocus: boolean;
  onCommand: (command: DeviceMediaCommand) => void;
};

type LastSync = { key: string; position: number; at: number; playing: boolean; speed: number };

/**
 * Native media card (notification + lock screen) for Android story playback: System Voice
 * and narrator (server) tracks.
 *
 * The native MediaSession only mirrors state and forwards button presses; audio stays in
 * expo-speech / expo-audio. iOS narrator playback uses `useLockScreenControls` instead.
 */
export const useDeviceMediaSession = ({
  active,
  story,
  narratorName,
  isPlaying,
  preparing,
  currentStoryId,
  speed,
  manageAudioFocus,
  onCommand,
}: UseDeviceMediaSessionArgs) => {
  const onCommandRef = useRef(onCommand);
  const lastSyncRef = useRef<LastSync | null>(null);
  // Play / pause pushed at a button press, before React redraws with the new state.
  const shownPlayingRef = useRef<{ playing: boolean; until: number } | null>(null);

  const title = story?.title;
  const voiceName = narratorName || 'System Voice';
  // Preparing: the same words as the widget, so the card doesn't read as playing over silence.
  const artist = preparing ? `Preparing ${voiceName}…` : voiceName;
  // Preparing: the bar stands still where the audio is (Android moves it by the speed), so it
  // doesn't run ahead and jump back when the chunk plays.
  const cardSpeed = preparing ? 0 : speed;

  useEffect(() => {
    onCommandRef.current = onCommand;
  });

  useEffect(() => {
    const subscription = addDeviceMediaSessionListener((command) => onCommandRef.current(command));
    return () => subscription?.remove();
  }, []);

  // Remove the card when playback goes idle, or on unmount.
  useEffect(() => {
    if (!active) return;
    return () => {
      lastSyncRef.current = null;
      stopDeviceMediaSession();
    };
  }, [active]);

  // Push on content / play-state changes, or when progress drifts from what the card shows.
  // Position and length come from the store (playback clock): checked on every clock update
  // without redrawing the player for it.
  const syncRef = useRef<(fromClock?: boolean) => void>(() => undefined);
  syncRef.current = (fromClock = false) => {
    if (!active || !title) return;
    // A clock update of a story this render doesn't show yet (it is starting): the redraw that
    // follows pushes it with its own title, so the card never mixes two stories.
    if (fromClock && currentStoryId() !== story?.id) return;
    const { currentTime, duration } = store.getState().playback;

    const now = Date.now();
    // A state shown at a button press holds until a render brings the same (or it times out), so
    // a clock update from the render before the press can't put the old button back.
    const shown = shownPlayingRef.current;
    if (shown && (shown.playing === isPlaying || now > shown.until)) shownPlayingRef.current = null;
    const playing = shownPlayingRef.current ? shownPlayingRef.current.playing : isPlaying;
    // Length in whole seconds: a live read's estimate moves a little on each status check, and
    // every push redraws the whole card.
    const key = `${title}|${artist}|${playing}|${Math.round(duration)}|${cardSpeed}|${manageAudioFocus}`;
    const last = lastSyncRef.current;
    if (last?.key === key) {
      const elapsed = last.playing ? ((now - last.at) / 1000) * last.speed : 0;
      if (Math.abs(currentTime - (last.position + elapsed)) < RESYNC_THRESHOLD) return;
    }

    setDeviceMediaSession({
      title,
      artist,
      album: ALBUM_TITLE,
      durationMs: Math.round(duration * 1000),
      positionMs: Math.round(Math.min(currentTime, duration) * 1000),
      speed: cardSpeed,
      playing,
      manageAudioFocus,
    });
    lastSyncRef.current = { key, position: currentTime, at: now, playing, speed: cardSpeed };
  };

  useEffect(() => {
    syncRef.current();
  }, [active, title, artist, isPlaying, cardSpeed, manageAudioFocus]);

  useEffect(() => {
    let last = store.getState().playback;
    return store.subscribe(() => {
      const next = store.getState().playback;
      if (next.currentTime === last.currentTime && next.duration === last.duration) return;
      last = next;
      syncRef.current(true);
    });
  }, []);

  /** A card / lock screen / headset button was handled: its play state goes to the card now, not
   * after React redraws. A second quick tap then sees the right button (and sends the right
   * command) instead of the old one. */
  const showPlaying = (playing: boolean) => {
    shownPlayingRef.current = { playing, until: Date.now() + SHOWN_PLAYING_MS };
    syncRef.current();
  };

  return { showPlaying };
};
