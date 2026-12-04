import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEventListener } from 'expo';
import {
  setAudioModeAsync,
  setIsAudioActiveAsync,
  useAudioPlayer,
  type AudioMode,
  type AudioStatus,
} from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { RootScreen, Story, Voice } from '../Types';
import {
  cancelStoryPlay,
  getStoryStatus,
  isServerNotConnected,
  pauseStoryStream,
  prefetchStory,
  readStory,
  resumeStoryStream,
  saveStoryProgress,
  VOICE_NOT_RESPONDING,
  waitStoryAudio,
} from '../services/sunoApi';
import { showToast } from '../components/Common/Toast';
import {
  dropStoryAudio,
  getLocalStory,
  hasLocalStory,
  logStoryPlay,
  saveStoryAudio,
  setPlayingStoryAudio,
  storyAudioKey,
} from '../storage/storyAudio';
import { claimMedia, releaseMedia } from '../services/activeMedia';
import type { DeviceMediaCommand } from '../../modules/suno-media-session';
import {
  cancelSpeechRender,
  isSpeechRenderAvailable,
  prefetchSpeech,
  renderSpeech,
} from '../../modules/suno-speech-render';
import {
  resumePositionOf,
  setDuration,
  setStoryProgress,
  setTime as setClockTime,
  store,
  trackStory,
} from '../store';
import { useDeviceMediaSession } from './useDeviceMediaSession';
import { useLockScreenControls } from './useLockScreenControls';
import { useMediaKeys } from './useMediaKeys';
import { showSleepToast, useSleepMode } from './useSleepMode';
import {
  estimateDuration,
  languageToLocale,
  pauseSpeech,
  resumeSpeech,
  speakText,
  speechParts,
  stopSpeech,
  WORDS_PER_SECOND,
} from '../services/storySpeech';

export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

/** Silent mode + background playback. `doNotMix` is required for lock screen controls.
 * setAudioModeAsync replaces every field, so any other mode (recording) starts from this one. */
export const STORY_AUDIO_MODE: Partial<AudioMode> = {
  playsInSilentMode: true,
  shouldPlayInBackground: true,
  interruptionMode: 'doNotMix',
};

/** A copy in random order (Fisher–Yates: every order equally likely). */
const shuffled = <T,>(items: T[]): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const SPEED_STORAGE_KEY = '@suno_playback_speed';
// Global narrator for every story; '' / missing means System Voice (device TTS).
const DEFAULT_NARRATOR_STORAGE_KEY = '@suno_default_narrator_id';
// Statuses this soon after a JS play() / pause() may still show the old state.
const NATIVE_SETTLE_MS = 1000;

const parseSpeed = (value: unknown): PlaybackSpeed => {
  const next = Number(value);
  return PLAYBACK_SPEEDS.includes(next as PlaybackSpeed) ? (next as PlaybackSpeed) : 1;
};

// 'server': a story track in Suno's player (narrator, or System Voice written to a file on
// Android). 'device': System Voice spoken live by the TTS engine.
type PlaybackSource = 'idle' | 'preparing' | 'server' | 'device';

// Android writes System Voice to a file Suno plays, so headphone keys reach Suno (speech the
// TTS engine plays itself counts as the engine's audio and the keys went to other apps).
const RENDERS_SYSTEM_VOICE = Platform.OS === 'android' && isSpeechRenderAvailable;

type UseStoryPlayerArgs = {
  stories: Story[];
  voices: Voice[];
  currentScreen: RootScreen;
  setCurrentScreen: (screen: RootScreen) => void;
  onClonedAudio?: (
    storyId: string,
    audioUrl: string,
    duration: number,
    voiceId: string,
    language: string,
  ) => void;
  /** Real length of a story's System Voice file (Android), saved with the story. */
  onSystemVoiceDuration?: (storyId: string, duration: number) => void;
};

const canClone = (voice?: Voice) => Boolean(voice?.id && voice.audioUri);

/** Cloned once and loaded on the GPU: only then does a story play in this narrator's voice. */
const isVoiceReady = (voice?: Voice) => Boolean(voice && (!voice.state || voice.state === 'ready'));

const storyText = (story: Story) => story.script || story.title;

/** The same point in the story on another voice's timeline (each voice reads at its own pace). */
const rescaleTime = (time: number, fromDuration: number, toDuration: number) =>
  fromDuration > 1 ? Math.min(toDuration, (time / fromDuration) * toDuration) : time;

/** A finished story shows its full time (e.g. 0:13 / 0:13) this long before repeat / auto-next. */
const END_HOLD_MS = 800;

/** A narrator track whose real length the player has not reported yet (saved once it does). */
type PendingSave = {
  story: Story;
  audioUrl: string;
  voiceId: string;
  language: string;
};

/** How often a story being read asks the server how far it got. */
const LIVE_STATUS_POLL_MS = 3000;
/** The player waits at the end of what was read and no new part comes (GPU hung, or the server
 * can't be reached) for this long: the rest plays in System Voice instead of waiting for good. */
const LIVE_STALL_MS = 45_000;
/** A narrator track the player could not load ("Source error": the server or tunnel dropped for a
 * moment, or its files were cleaned up) is asked for again once, after this wait, before System
 * Voice takes over. A second failure of the same story within RETRY_WINDOW_MS is not retried. */
const NARRATOR_RETRY_DELAY_MS = 1500;
const NARRATOR_RETRY_WINDOW_MS = 60_000;
/** Paused longer than this, Play asks the server again from the same point instead of reloading the
 * old playlist / link: the server cleans up a story's stream files 15 min after its last play. */
const LONG_PAUSE_MS = 10 * 60_000;
/** How often the listening position is saved on the server while a read plays. */
const LIVE_PROGRESS_MS = 20_000;
/** Chunks made before a read starts playing (the server's START_CHUNKS), plus the chunks made
 * past them before the next story is prefetched, so this story keeps a buffer while the server
 * makes the next one's start. */
const PREFETCH_AFTER_CHUNKS = 2 + 2;

/** A narrator story played from the server's HLS playlist while the server reads it: one player
 * source that grows chunk by chunk (no swap, no gap), never a wait for the whole file. The
 * player's clock is the story's. */
type LiveRead = {
  key: string;
  playlistUrl: string;
  chunkWords: number[];
  /** Chunks read so far (from 0, no gap) and their length: the part that plays and seeks. */
  madeChunks: number;
  madeMs: number;
  /** What the player has of the playlist (its length while live): may be ahead of the poll. */
  windowMs: number;
  /** Read (or failed): the playlist is closed and `madeMs` is the story's exact length. */
  ended: boolean;
  /** Paused by the listener: the server was told, and is told again on Play. */
  paused: boolean;
  /** The server said `stopped` and was asked to read on; a second `stopped` is a failure. */
  resumeAsked: boolean;
  /** The chunk the read started at: the prefetch waits for PREFETCH_AFTER_CHUNKS made past it. */
  startChunk: number;
  /** The next story's prefetch was asked for (once per read). */
  prefetched: boolean;
  /** When the listening position was last saved on the server. */
  lastProgressAt: number;
  /** The whole file the story is saved with once it is read. */
  save: PendingSave;
  saved: boolean;
  /** Reading failed: the part already read plays first, then System Voice takes over. */
  error: string;
};

const sumWords = (words: number[]) => words.reduce((total, count) => total + count, 0);

export const useStoryPlayer = ({
  stories,
  voices,
  setCurrentScreen,
  onClonedAudio,
  onSystemVoiceDuration,
}: UseStoryPlayerArgs) => {
  const [activeStory, setActiveStory] = useState<Story | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  // currentTime / duration: in Redux (store/slices/playbackSlice), mirrored in currentTimeRef /
  // durationRef. Only what shows the clock reads it, so a tick doesn't redraw the whole app.
  const [playbackSource, setPlaybackSource] = useState<PlaybackSource>('idle');
  const [playbackSpeed, setPlaybackSpeedState] = useState<PlaybackSpeed>(1);
  const [isRepeat, setIsRepeat] = useState(false);
  // Shuffle: the list plays in a random order, every story once before any comes again.
  const [isShuffle, setIsShuffle] = useState(false);
  // That order (story ids); shown as Up next in Now Playing's ⋮ menu.
  const [shuffleOrder, setShuffleOrderState] = useState<string[]>([]);
  const [defaultNarratorId, setDefaultNarratorIdState] = useState('');
  // True from the first server track until playback goes idle / falls back to device speech.
  const [hasServerSession, setHasServerSession] = useState(false);
  // The narrator heard in the current story ('' = System Voice: the default wasn't ready, or it
  // fell back). Saved at play time, so a clone finishing mid-story doesn't change the card.
  const [playingVoiceId, setPlayingVoiceId] = useState('');

  const player = useAudioPlayer(null, { updateInterval: 250 });

  const storyRef = useRef<Story | null>(null);
  const currentTimeRef = useRef(0);
  const shouldPlayRef = useRef(false);
  const speakIdRef = useRef(0);
  const durationRef = useRef(1);
  const playbackSourceRef = useRef<PlaybackSource>('idle');
  const pendingStartRef = useRef(0);
  // The track length pendingStartRef was measured on; rescaled once the real length loads.
  const pendingStartScaleRef = useRef(1);
  const awaitingPlayRef = useRef(false);
  const playbackSpeedRef = useRef<PlaybackSpeed>(1);
  // Ref, not state: a narrator change restarts speech in the same tick, before a re-render.
  const defaultNarratorIdRef = useRef('');
  const isRepeatRef = useRef(false);
  const isShuffleRef = useRef(false);
  const shuffleOrderRef = useRef<string[]>([]);
  const storiesRef = useRef(stories);
  const endingRef = useRef(false);
  // Pending repeat / auto-next while the finished story's end time is on screen.
  const endHoldRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasStartedRef = useRef(false);
  const onStoryEndedRef = useRef<() => void>(() => undefined);
  // True once the TTS engine reports word boundaries for the current utterance.
  const boundarySeenRef = useRef(false);
  // The narrator story the server is reading right now (cancelled when no longer wanted).
  const playIdRef = useRef('');
  const pendingSaveRef = useRef<PendingSave | null>(null);
  // The narrator story playing from its HLS playlist while the server reads it (null otherwise).
  const liveRef = useRef<LiveRead | null>(null);
  // The live story caught up with the reading: the player waits for the next part.
  const [liveWaiting, setLiveWaitingState] = useState(false);
  const liveWaitingRef = useRef(false);
  // Last play() / pause() from JS: statuses right after it may still show the old state.
  const lastJsCommandAtRef = useRef(0);
  // Re-reads the native player once that window ends: expo-audio sends one status for a native
  // pause (another app took focus) and none after, so a skipped one would leave JS "playing".
  const nativeResyncRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Where a narrator story resumes while its voice prepares (the clock stays there meanwhile).
  const preparingFromRef = useRef(0);
  // The loaded track is a System Voice file (its failure falls back to live speech, not to it).
  const trackIsSystemVoiceRef = useRef(false);
  // The loaded track is a story saved on the phone (its cache key): a failure streams it instead.
  const localTrackKeyRef = useRef('');
  const pausePlaybackRef = useRef<() => void>(() => undefined);
  // The URL of the server track loaded last (for the dev log of a track that fails).
  const trackUrlRef = useRef('');
  // The story whose narrator track was asked for again after a load failure, and when.
  const narratorRetryRef = useRef({ storyId: '', at: 0 });
  // When a server track was paused (0: not paused), so a long pause gets fresh URLs on Play.
  const pausedAtRef = useRef(0);
  // The latest speakRemaining, for the delayed retry (a render's own copy may be stale by then).
  const speakRemainingRef = useRef<(story: Story, time: number) => void>(() => undefined);
  // Stable: another sound in Suno (voice preview, recording) starting pauses the story.
  const stopStoryForOtherMedia = useRef(() => pausePlaybackRef.current()).current;

  useEffect(() => {
    void setAudioModeAsync(STORY_AUDIO_MODE).catch(() => undefined);
  }, []);

  const applyPlayerRate = (speed: PlaybackSpeed) => {
    try {
      player.setPlaybackRate(speed);
    } catch {
      try {
        player.playbackRate = speed;
      } catch {
        // Native player may not be ready yet.
      }
    }
  };

  const setLiveWaiting = (waiting: boolean) => {
    if (liveWaitingRef.current === waiting) return;
    liveWaitingRef.current = waiting;
    setLiveWaitingState(waiting);
  };

  /** Ends the live play (its status polling stops with it). */
  const dropLiveRead = () => {
    liveRef.current = null;
    setLiveWaiting(false);
  };

  const setSource = (source: PlaybackSource) => {
    playbackSourceRef.current = source;
    setPlaybackSource(source);
    if (source === 'idle' || source === 'device') dropLiveRead();
    if (source === 'server') setHasServerSession(true);
    else if (source !== 'preparing') setHasServerSession(false);
  };

  const setTime = (time: number) => {
    currentTimeRef.current = time;
    store.dispatch(setClockTime({ time, storyId: storyRef.current?.id ?? null }));
  };

  const setAudioDuration = (value: number) => {
    const next = Math.max(1, value);
    durationRef.current = next;
    store.dispatch(setDuration(next));
  };

  const storyDuration = (story: Story) =>
    durationRef.current > 1 ? durationRef.current : estimateDuration(story.script || story.title);

  /** The global default narrator plays every story; the story's own `narratorId` is ignored. */
  const resolveNarrator = () =>
    voices.find((voice) => voice.id === defaultNarratorIdRef.current);

  const resolveLanguage = (story: Story) => story.language || 'English';

  /** After a narrator change: the story starts over from the beginning in the new voice. The
   * duration is the new voice's saved length when this story was read in it before, else the estimate. */
  const positionInNewVoice = (story: Story) => {
    const narrator = resolveNarrator();
    const known = narrator
      ? isVoiceReady(narrator) && story.clonedVoiceId === narrator.id && story.duration
        ? story.duration
        : 0
      : (RENDERS_SYSTEM_VOICE && story.systemVoiceDuration) || 0;
    const duration = known || estimateDuration(storyText(story));
    return { time: 0, duration };
  };

  const clearNativeResync = () => {
    if (!nativeResyncRef.current) return;
    clearTimeout(nativeResyncRef.current);
    nativeResyncRef.current = null;
  };

  const safePause = () => {
    clearNativeResync();
    lastJsCommandAtRef.current = Date.now();
    try {
      player.pause();
    } catch {
      // Native player can already be released on unmount / screen change.
    }
  };

  const safePlay = () => {
    clearNativeResync();
    lastJsCommandAtRef.current = Date.now();
    try {
      player.play();
    } catch {
      // Native player can already be released.
    }
  };

  /** Android: expo-audio only asks for audio focus when its flag says it has none, and that flag
   * can be left set after another app took the audio. Dropping it first makes play() ask again,
   * so Suno holds the audio and the next app that plays pauses it. Only for a paused or new
   * track: it pauses every playing player. */
  const playWithFreshFocus = async () => {
    // The play starts here, not after the focus calls below: a paused status in between (a new
    // track loads paused) must not read as another app pausing the story.
    clearNativeResync();
    lastJsCommandAtRef.current = Date.now();
    if (Platform.OS === 'android') {
      try {
        await setIsAudioActiveAsync(false);
        await setIsAudioActiveAsync(true);
      } catch {
        // Keep playing even if the native call fails.
      }
      // The user may have paused while this ran.
      if (!shouldPlayRef.current) return;
    }
    safePlay();
  };

  /** Stops the server reading a narrator story this app no longer waits for. */
  const cancelServerRead = () => {
    if (!playIdRef.current) return;
    cancelStoryPlay(playIdRef.current);
    playIdRef.current = '';
  };

  /** Any user action during the end hold replaces the pending repeat / auto-next. */
  const cancelEndHold = () => {
    if (!endHoldRef.current) return;
    clearTimeout(endHoldRef.current);
    endHoldRef.current = null;
    endingRef.current = false;
  };

  const haltSpeech = () => {
    cancelEndHold();
    shouldPlayRef.current = false;
    if (playbackSourceRef.current === 'preparing') {
      cancelServerRead();
      cancelSpeechRender();
    }
    setSource('idle');
    safePause();
    stopSpeech();
  };

  /** A story's System Voice file request: the engine's input-size slices and its locale. */
  const systemVoiceRequest = (story: Story) =>
    [speechParts(storyText(story)), languageToLocale(resolveLanguage(story))] as const;

  /**
   * Background start of the next playlist story in the current narrator, so it is ready sooner.
   * The server only reads the first part ahead, and drops it when another story starts.
   * System Voice (also while a narrator is not ready yet): Android writes the next file ahead.
   */
  const prepareAhead = (story: Story) => {
    const narrator = voices.find((voice) => voice.id === defaultNarratorIdRef.current);
    const narratorId = narrator && canClone(narrator) && isVoiceReady(narrator) ? narrator.id : '';
    const usesSystemVoice =
      RENDERS_SYSTEM_VOICE && (!narrator || (canClone(narrator) && !isVoiceReady(narrator)));
    if (!narratorId && !usesSystemVoice) return;

    const list = storiesRef.current;
    const index = list.findIndex((item) => item.id === story.id);
    if (index < 0 || list.length < 2) return;
    // Shuffle: the next one in the random order (none at its end: the next round isn't drawn yet).
    const next = isShuffleRef.current ? shuffledNext(story.id) : list[(index + 1) % list.length];
    if (!next) return;
    if (narratorId) {
      const language = resolveLanguage(next);
      // Already saved on the phone: it plays from there, so the server must not make it again.
      void hasLocalStory(storyAudioKey(next.id, narratorId, language, storyText(next))).then((saved) => {
        if (!saved) prefetchStory({ text: storyText(next), language, voiceId: narratorId });
      });
    } else {
      prefetchSpeech(...systemVoiceRequest(next));
    }
  };

  const speakWithDevice = (story: Story, time: number, speakId: number) => {
    setSource('device');
    const words = (story.script || story.title).trim().split(/\s+/).filter(Boolean);
    const wordIndex = Math.max(0, Math.min(Math.floor(time * WORDS_PER_SECOND), words.length));
    const remaining = words.slice(wordIndex).join(' ');
    if (!remaining) {
      onStoryEndedRef.current();
      return;
    }

    boundarySeenRef.current = false;
    // iOS: only player.play() activates the doNotMix session; without it other apps keep playing.
    if (Platform.OS === 'ios') void setIsAudioActiveAsync(true).catch(() => undefined);
    speakText(remaining, {
      locale: languageToLocale(resolveLanguage(story)),
      pitch: 1,
      rate: playbackSpeedRef.current,
      // Progress from the word actually spoken. Unlike the estimate interval (JS timers freeze in
      // the background), these events keep coming with the screen locked, so sleep mode and
      // the resume position stay correct.
      onBoundary: ({ charIndex }) => {
        if (speakId !== speakIdRef.current) return;
        boundarySeenRef.current = true;
        const spoken = remaining.slice(0, charIndex).split(/\s+/).filter(Boolean).length;
        // Inverse of the word index above: floor(time * WORDS_PER_SECOND) === spoken word.
        const time = (wordIndex + spoken + 0.5) / WORDS_PER_SECOND;
        if (Math.floor(time) === Math.floor(currentTimeRef.current)) currentTimeRef.current = time;
        else setTime(time);
      },
      onDone: () => {
        if (speakId !== speakIdRef.current) return;
        if (storyRef.current?.id !== story.id) return;
        if (!shouldPlayRef.current) {
          setIsPlaying(false);
          setTime(storyDuration(story));
          return;
        }
        onStoryEndedRef.current();
      },
    });
  };

  const startClonedPlayback = (
    audioUrl: string,
    trackDuration: number,
    resumeAt: number,
    durationKnown: boolean,
    askFocus = true,
  ) => {
    setSource('server');
    trackUrlRef.current = audioUrl;
    pausedAtRef.current = 0;
    setAudioDuration(trackDuration);
    // An estimated length (word count) is shorter than a slow cloned voice: a resume point past
    // it is checked against the real length once the track loads (status listener), not dropped.
    const start =
      resumeAt > 0.4 && (!durationKnown || resumeAt < trackDuration - 0.5) ? resumeAt : 0;
    hasStartedRef.current = false;
    setTime(start);
    // The new track's first statuses come from JS's own load, not from a native pause.
    clearNativeResync();
    lastJsCommandAtRef.current = Date.now();
    if (start === 0) {
      // Play at once: ExoPlayer starts the moment enough audio is buffered, instead of after
      // the next "loaded" status event (up to one update interval later).
      pendingStartRef.current = 0;
      awaitingPlayRef.current = false;
      player.replace(audioUrl);
      applyPlayerRate(playbackSpeedRef.current);
      // Paused (a seek to another chunk): the next Play starts it.
      if (!shouldPlayRef.current) return;
      // Chunk to chunk the story already holds the audio: no focus round trip (a gap).
      if (askFocus) void playWithFreshFocus();
      else safePlay();
      return;
    }
    pendingStartRef.current = start;
    pendingStartScaleRef.current = trackDuration;
    awaitingPlayRef.current = true;
    // replace() loads synchronously; the status listener below seeks and plays once loaded.
    player.replace(audioUrl);
  };

  /** The story's length while it is read: the part read so far, plus the rest estimated from its
   * words at the pace measured on that part. Exact once the story is read. */
  const liveLength = (live: LiveRead) => {
    const made = live.madeMs / 1000;
    if (live.ended) return Math.max(1, made);
    const madeWords = sumWords(live.chunkWords.slice(0, live.madeChunks));
    const secondsPerWord = madeWords > 0 && made > 0 ? made / madeWords : 1 / WORDS_PER_SECOND;
    return Math.max(made, sumWords(live.chunkWords) * secondsPerWord);
  };

  /** The end of what can be played now (seconds): a seek never goes past it. */
  const liveReadEnd = (live: LiveRead) =>
    live.ended ? durationRef.current : Math.max(live.madeMs, live.windowMs) / 1000;

  /** A seek in a live read stays in the part the server has read (past it: just before its end). */
  const seekLive = (live: LiveRead, time: number) => {
    const target = Math.max(0, Math.min(time, liveReadEnd(live) - 0.5));
    setTime(target);
    void player.seekTo(target);
    if (shouldPlayRef.current) {
      resumeLiveRead();
      safePlay();
    }
  };

  /** Paused: the server reads only a few chunks past this point. */
  const pauseLiveRead = () => {
    const live = liveRef.current;
    if (!live || live.paused) return;
    const positionMs = currentTimeRef.current * 1000;
    // A later play of this story continues from here.
    saveStoryProgress(live.key, positionMs);
    if (live.ended) return;
    live.paused = true;
    pauseStoryStream(live.key, positionMs);
  };

  /** Playing again: the server reads on. */
  const resumeLiveRead = () => {
    const live = liveRef.current;
    if (!live || live.ended || !live.paused) return;
    live.paused = false;
    resumeStoryStream(live.key);
  };

  /** The story is stuck at the end of what was read and the reading failed: System Voice takes
   * over from here. */
  const failLiveIfStalled = (live: LiveRead) => {
    if (!live.error || !liveWaitingRef.current) return;
    if (currentTimeRef.current < liveReadEnd(live) - 1.5) return;
    handleTrackError(live.error);
  };

  /** Follows the server while the story is read: the length grows with each chunk, and once the
   * story is read it is saved with its whole file (a replay plays that at once). The player
   * follows the playlist by itself; the whole file is never waited for. */
  const followLiveRead = async (live: LiveRead, story: Story, playId: string) => {
    const isCurrent = () => liveRef.current === live;
    // When the player started waiting for a part that hasn't come (0: not waiting).
    let stalledSince = 0;
    while (isCurrent() && !live.ended) {
      try {
        const result = await getStoryStatus(live.key);
        if (!isCurrent()) return;
        // A new part is read: whatever the player waited on is on its way.
        if (result.madeChunks > live.madeChunks) stalledSince = 0;
        live.madeChunks = Math.max(live.madeChunks, result.madeChunks);
        live.madeMs = Math.max(live.madeMs, result.madeMs);
        if (result.status === 'ready' || result.status === 'failed') live.ended = true;
        if (result.status === 'generating') live.resumeAsked = false;
        if (result.status === 'failed') live.error = result.detail;
        // Paused: the server stops reading on purpose, and Play asks it to read on.
        if (result.status === 'stopped' && !live.paused) {
          // Nothing reads it (the server restarted, or it idled): ask once to read on.
          if (live.resumeAsked) {
            live.ended = true;
            live.error = 'This story stopped. Play it again to continue.';
          } else {
            live.resumeAsked = true;
            resumeStoryStream(live.key);
          }
        }
        setAudioDuration(liveLength(live));
        // The server makes the next story's prefetch before this story's own parts, so only once
        // this story has its first parts plus 2 more made (or is read, for a short story).
        const prefetchNow =
          result.status === 'ready' || result.madeChunks >= live.startChunk + PREFETCH_AFTER_CHUNKS;
        if (prefetchNow && !live.prefetched && !live.error) {
          live.prefetched = true;
          prepareAhead(story);
        }
        if (live.error) {
          failLiveIfStalled(live);
          if (!isCurrent()) return;
        }
      } catch {
        // Server not reachable for a moment: the player shows it if it can't go on.
        if (!isCurrent()) return;
      }
      if (live.ended) break;
      // Waiting while playing (a pause stops the reading on purpose, and is not waiting).
      if (liveWaitingRef.current && !live.paused) {
        if (!stalledSince) stalledSince = Date.now();
        else if (Date.now() - stalledSince > LIVE_STALL_MS) {
          // No new part for too long: the server stops this reading, and the rest plays in
          // System Voice from here (failLiveIfStalled; or once the part already read has played).
          live.ended = true;
          live.error = VOICE_NOT_RESPONDING;
          cancelServerRead();
          failLiveIfStalled(live);
          return;
        }
      } else {
        stalledSince = 0;
      }
      // The listening position, so a later play of this story continues there.
      if (shouldPlayRef.current && Date.now() - live.lastProgressAt >= LIVE_PROGRESS_MS) {
        live.lastProgressAt = Date.now();
        saveStoryProgress(live.key, currentTimeRef.current * 1000);
      }
      await new Promise((resolve) => setTimeout(resolve, LIVE_STATUS_POLL_MS));
    }
    if (!isCurrent() || live.error) return;
    if (!live.saved) {
      live.saved = true;
      saveClonedAudio(live.save, liveLength(live));
    }
    if (playIdRef.current === playId) playIdRef.current = '';
    if (!live.prefetched) {
      live.prefetched = true;
      prepareAhead(story);
    }
  };

  /** A story track did not load or play (narrator file: 404, network; or a System Voice file):
   * continue in System Voice. `retryNarrator` (the player's own load error): a narrator track is
   * first asked for again once from the same point. */
  const handleTrackError = (message: string, retryNarrator = false) => {
    const live = liveRef.current;
    // A live read's clock is already the story's position.
    const resumeAt =
      awaitingPlayRef.current && !live ? pendingStartRef.current : currentTimeRef.current;
    // A file saved on the phone that does not play: removed, and the story streams from the
    // server instead.
    const localKey = localTrackKeyRef.current;
    localTrackKeyRef.current = '';
    const localStory = storyRef.current;
    const localNarrator = resolveNarrator();
    if (localKey && localStory && localNarrator && shouldPlayRef.current) {
      logStoryPlay(`"${localStory.title}" phone file failed (${message}), streaming from server`);
      void dropStoryAudio(localKey);
      awaitingPlayRef.current = false;
      pendingStartRef.current = 0;
      safePause();
      setSource('preparing');
      preparingFromRef.current = resumeAt;
      void playClonedAudio(localStory, localNarrator, resumeAt, speakIdRef.current);
      return;
    }
    dropLiveRead();
    // Read in full but its playlist is gone (the server moved the story to storage): the whole
    // file plays on from the same point.
    if (live?.ended && !live.error && storyRef.current && shouldPlayRef.current) {
      awaitingPlayRef.current = false;
      pendingSaveRef.current = null;
      startClonedPlayback(live.save.audioUrl, durationRef.current, resumeAt, true);
      return;
    }
    awaitingPlayRef.current = false;
    pendingStartRef.current = 0;
    // A broken URL is never saved as the story's cloned audio.
    pendingSaveRef.current = null;
    hasStartedRef.current = false;
    safePause();
    const story = storyRef.current;
    // Paused already: the next Play tries the narrator again.
    if (!story || !shouldPlayRef.current) {
      setSource('idle');
      return;
    }
    const systemVoiceFile = trackIsSystemVoiceRef.current;
    trackIsSystemVoiceRef.current = false;
    if (__DEV__) {
      console.warn(
        systemVoiceFile ? 'System Voice file failed:' : 'Narrator track failed:',
        message,
        live ? `(story ${live.key})` : '',
        trackUrlRef.current,
      );
    }
    // The player could not load the narrator track: asked for again once from the same point.
    // The server continues the story there with fresh URLs (its files restored from the bucket,
    // or its saved file). Server down: that request fails into System Voice (playClonedAudio).
    const retry = narratorRetryRef.current;
    const retriedLately = retry.storyId === story.id && Date.now() - retry.at < NARRATOR_RETRY_WINDOW_MS;
    if (retryNarrator && !systemVoiceFile && !retriedLately) {
      narratorRetryRef.current = { storyId: story.id, at: Date.now() };
      // "Preparing" meanwhile: a pause cancels the retry (pausePlayback) and keeps this point.
      setSource('preparing');
      preparingFromRef.current = resumeAt;
      setTime(resumeAt);
      showToast('Narrator connection lost. Reconnecting…', 'info');
      const speakId = speakIdRef.current;
      setTimeout(() => {
        if (speakId !== speakIdRef.current || !shouldPlayRef.current) return;
        if (storyRef.current?.id !== story.id) return;
        speakRemainingRef.current(story, resumeAt);
      }, NARRATOR_RETRY_DELAY_MS);
      return;
    }
    // Only a lost PC server is named; any other cause (GPU included) keeps the general message.
    showToast(
      isServerNotConnected(message)
        ? 'Server not connected. Playing the rest in System Voice.'
        : `${systemVoiceFile ? 'Story' : 'Narrator'} audio could not play. Playing in System Voice.`,
      'error',
    );
    // Continues from the same words: the track's time on the System Voice timeline.
    const estimate = estimateDuration(storyText(story));
    const fallbackAt = rescaleTime(resumeAt, durationRef.current, estimate);
    setAudioDuration(estimate);
    setTime(fallbackAt);
    // A broken System Voice file goes on in live speech, so it can't fail into itself again.
    if (systemVoiceFile) speakWithDevice(story, fallbackAt, speakIdRef.current);
    else playSystemVoice(story, fallbackAt, speakIdRef.current);
  };

  /** Called with the player's real length of a narrator track (the server reports none). */
  const saveClonedAudio = (save: PendingSave, duration: number) => {
    const { story, audioUrl, voiceId, language } = save;
    // Background download of the whole file: the next play of this story is from the phone.
    void saveStoryAudio(
      storyAudioKey(story.id, voiceId, language, storyText(story)),
      { storyId: story.id, voiceId, language, title: story.title },
      audioUrl,
      duration,
    );
    if (
      story.audioUri === audioUrl &&
      story.clonedVoiceId === voiceId &&
      story.duration === duration
    ) {
      return;
    }
    onClonedAudio?.(story.id, audioUrl, duration, voiceId, language);
    if (storyRef.current?.id !== story.id) return;
    storyRef.current = {
      ...storyRef.current,
      audioUri: audioUrl,
      clonedVoiceId: voiceId,
      clonedLanguage: language,
      duration,
    };
  };

  const playClonedAudio = async (story: Story, voice: Voice, resumeAt: number, speakId: number) => {
    const isCurrent = () => speakId === speakIdRef.current && shouldPlayRef.current;
    try {
      const language = resolveLanguage(story);
      const known = story.clonedVoiceId === voice.id && story.duration ? story.duration : 0;
      // Saved on the phone: plays at once, no server call and no download.
      const cacheKey = storyAudioKey(story.id, voice.id, language, storyText(story));
      setPlayingStoryAudio(cacheKey);
      const local = await getLocalStory(cacheKey);
      if (!isCurrent()) return;
      if (local) {
        logStoryPlay(`"${story.title}" from PHONE CACHE ${local.uri.split('/').pop()}`);
        pendingSaveRef.current = null;
        prepareAhead(story);
        const length = local.duration || known || estimateDuration(storyText(story));
        startClonedPlayback(local.uri, length, resumeAt, local.duration > 0);
        localTrackKeyRef.current = cacheKey;
        return;
      }

      const playId = `${Date.now()}-${speakId}`;
      playIdRef.current = playId;
      // The resume point on this narrator's timeline: its saved length when this story was read
      // in it before, else the estimate. The server reads on from the chunk that holds it.
      const resumeSeconds =
        resumeAt > 0.4
          ? rescaleTime(resumeAt, durationRef.current, known || estimateDuration(storyText(story)))
          : 0;
      // The saved file at once, or the server starts reading the story in the narrator's voice.
      const started = await readStory(
        storyText(story),
        language,
        voice.id,
        playId,
        resumeSeconds * 1000,
      );
      if (!isCurrent() || started.kind === 'cancelled') return;
      logStoryPlay(
        started.kind === 'streaming'
          ? `"${story.title}" from SERVER (HLS stream, being generated, ${voice.name})`
          : started.kind === 'pending'
            ? `"${story.title}" from SERVER (waiting for the whole file, ${voice.name})`
            : `"${story.title}" from SERVER (whole file; not in phone cache yet)`,
      );

      // Being read: its HLS playlist plays at once and grows as the server reads on; the player
      // follows it by itself, without waiting for the whole file.
      if (started.kind === 'streaming') {
        const live: LiveRead = {
          key: started.key,
          playlistUrl: started.playlistUrl,
          chunkWords: started.chunkWords,
          madeChunks: 0,
          madeMs: 0,
          windowMs: 0,
          ended: false,
          paused: false,
          resumeAsked: false,
          startChunk: started.startChunk,
          prefetched: false,
          lastProgressAt: Date.now(),
          save: { story, audioUrl: started.audioUrl, voiceId: voice.id, language },
          saved: false,
          error: '',
        };
        liveRef.current = live;
        // Past the part read so far, the server moved the resume point to where it reads on.
        const startAt = started.resumeReset ? started.startMs / 1000 : resumeSeconds;
        startClonedPlayback(live.playlistUrl, liveLength(live), startAt, false);
        void followLiveRead(live, story, playId);
        return;
      }

      // No chunk info from the server: wait until the whole story is read, then play it.
      if (started.kind === 'pending') {
        for (;;) {
          const result = await waitStoryAudio(started.key);
          if (!isCurrent()) return;
          if (result.status === 'ready') break;
          if (result.status === 'failed') throw new Error(result.detail);
        }
      }
      if (playIdRef.current === playId) playIdRef.current = '';

      // Only now: the server makes the next story's prefetch before this story's own chunks.
      prepareAhead(story);
      // The length is known once the player loads the file; until then the saved or estimated one.
      pendingSaveRef.current = { story, audioUrl: started.audioUrl, voiceId: voice.id, language };
      startClonedPlayback(
        started.audioUrl,
        known || estimateDuration(storyText(story)),
        resumeAt,
        known > 0,
      );
    } catch (error) {
      if (speakId !== speakIdRef.current) return;
      const message = error instanceof Error ? error.message : 'Voice clone failed';
      const fallback = shouldPlayRef.current && storyRef.current?.id === story.id;
      // Timed out (GPU hung): the server stops this reading too. Nothing to stop otherwise.
      cancelServerRead();
      // GPU off / server down: System Voice continues from where the story was, not from 0.
      // The server's own message may already end in "Playing in System Voice.": said once.
      const reason = message.replace(/\s*Playing in System Voice\.?\s*$/i, '').replace(/\.$/, '');
      showToast(fallback ? `${reason}. Playing in System Voice.` : message, 'error');
      if (!fallback) return;
      const estimate = estimateDuration(storyText(story));
      const fallbackAt = rescaleTime(resumeAt, durationRef.current, estimate);
      setAudioDuration(estimate);
      setTime(fallbackAt);
      playSystemVoice(story, fallbackAt, speakId);
    }
  };

  /** System Voice. Android writes the story to one file that Suno's player plays, so headphone
   * keys reach Suno; live speech where that isn't possible (iOS, an old build, no voice data). */
  const playSystemVoice = (story: Story, time: number, speakId: number) => {
    setPlayingVoiceId('');
    const estimate = estimateDuration(storyText(story));
    if (!RENDERS_SYSTEM_VOICE) {
      setAudioDuration(estimate);
      speakWithDevice(story, time, speakId);
      return;
    }

    // `time` is on the current timeline (the saved file length, or the estimate).
    const from = durationRef.current;
    const isCurrent = () => speakId === speakIdRef.current && shouldPlayRef.current;
    setSource('preparing');
    // The clock stays at the resume point while the file is written; a pause goes back to here.
    preparingFromRef.current = time;
    setTime(time);
    renderSpeech(...systemVoiceRequest(story))
      .then((speech) => {
        if (!isCurrent()) return;
        if (!speech) throw new Error('No System Voice file');
        if (story.systemVoiceDuration !== speech.duration) {
          onSystemVoiceDuration?.(story.id, speech.duration);
          if (storyRef.current?.id === story.id) {
            storyRef.current = { ...storyRef.current, systemVoiceDuration: speech.duration };
          }
        }
        trackIsSystemVoiceRef.current = true;
        startClonedPlayback(
          speech.uri,
          speech.duration,
          rescaleTime(time, from, speech.duration),
          true,
        );
        prepareAhead(story);
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return;
        if (__DEV__) console.warn('System Voice file failed:', error);
        // No file (voice data missing, engine error): the engine speaks the story live instead.
        const at = rescaleTime(time, from, estimate);
        setAudioDuration(estimate);
        setTime(at);
        speakWithDevice(story, at, speakId);
      });
  };

  const speakRemaining = (story: Story, time: number) => {
    const speakId = ++speakIdRef.current;
    storyRef.current = story;
    stopSpeech();
    safePause();
    cancelServerRead();
    dropLiveRead();
    if (playbackSourceRef.current === 'preparing') cancelSpeechRender();
    pendingSaveRef.current = null;
    trackIsSystemVoiceRef.current = false;
    localTrackKeyRef.current = '';

    const narrator = resolveNarrator();
    // Cloned and ready: the narrator plays; otherwise System Voice, and the card says so.
    setPlayingVoiceId(narrator && canClone(narrator) && isVoiceReady(narrator) ? narrator.id : '');
    if (!narrator) {
      playSystemVoice(story, time, speakId);
      return;
    }

    if (!canClone(narrator)) {
      showToast('This narrator has no recording. Record a voice, or choose System Voice.', 'error');
      setSource('idle');
      setIsPlaying(false);
      shouldPlayRef.current = false;
      return;
    }

    // Not cloned (or not loaded on the GPU) yet: the story never waits for cloning.
    if (!isVoiceReady(narrator)) {
      showToast(
        narrator.state === 'error'
          ? `${narrator.name}'s voice could not be prepared. Playing in System Voice.`
          : `${narrator.name}'s voice is still being prepared. Playing in System Voice.`,
        narrator.state === 'error' ? 'error' : 'info',
      );
      playSystemVoice(story, time, speakId);
      return;
    }

    setSource('preparing');
    // The clock stays at the resume point while preparing (no jump to 0); a pause in that time
    // goes back to here (pausePlayback).
    preparingFromRef.current = time;
    setTime(time);
    void playClonedAudio(story, narrator, time, speakId);
  };

  speakRemainingRef.current = speakRemaining;

  const playStory = (
    story: Story,
    autoPlay = true,
    openPlayer = true,
    forceStartFromBeginning = false,
  ) => {
    const isSame = storyRef.current?.id === story.id;
    if (isSame && openPlayer && playbackSourceRef.current !== 'idle') {
      setCurrentScreen('NowPlaying');
      // Paused: a story card plays it again from where it is (same as ▶ on Now Playing).
      if (autoPlay && !shouldPlayRef.current) void togglePlayPause();
      return;
    }
    if (autoPlay && blockedBySleepMode()) return;

    cancelEndHold();
    endingRef.current = false;
    const estimated = estimateDuration(story.script || story.title);
    // System Voice file (Android): its saved length is the timeline the progress was saved on.
    const systemLength =
      RENDERS_SYSTEM_VOICE && !resolveNarrator() ? story.systemVoiceDuration : undefined;
    // Before the clock changes: the story card hook skips clock updates of a story the screen
    // doesn't show yet (useDeviceMediaSession, currentStoryId).
    storyRef.current = story;
    setAudioDuration(systemLength || story.duration || estimated);
    // This session's live position (store), else what the story carries (widget handover).
    const saved = Math.min(resumePositionOf(story), systemLength || estimated);
    // A finished story (progress at its end) replays from the start instead of speaking its last words.
    const finished = saved >= (systemLength || story.duration || estimated) - 1;
    const startTime = forceStartFromBeginning || finished ? 0 : saved;
    if (__DEV__) {
      console.log('[PLAYLIST] forceStartFromBeginning:', forceStartFromBeginning);
      console.log('[PLAYLIST] startTime:', startTime);
    }
    setActiveStory(story);
    setTime(startTime);
    if (openPlayer) setCurrentScreen('NowPlaying');

    if (!autoPlay) {
      haltSpeech();
      setIsPlaying(false);
      prepareAhead(story);
      return;
    }

    shouldPlayRef.current = true;
    setIsPlaying(true);
    speakRemaining(story, startTime);
  };

  /** Ref, not state: lock-screen / notification commands can arrive before a re-render. A
   * narrator track asks the native player once settled: another app may have paused it. */
  const isStoryPlaying = () => {
    if (!shouldPlayRef.current) return false;
    if (playbackSourceRef.current !== 'server' || awaitingPlayRef.current) return true;
    if (Date.now() - lastJsCommandAtRef.current <= NATIVE_SETTLE_MS) return true;
    try {
      return player.playing || player.isBuffering;
    } catch {
      return true;
    }
  };

  const togglePlayPause = async () => {
    if (!activeStory || playbackSourceRef.current === 'preparing') return;
    cancelEndHold();

    if (isStoryPlaying()) {
      shouldPlayRef.current = false;
      setIsPlaying(false);
      if (playbackSourceRef.current === 'server') {
        safePause();
        pauseLiveRead();
        pausedAtRef.current = Date.now();
        return;
      }
      // Android stops speech (it can't pause): drop this utterance first, or an engine that reports
      // the stop as "done" moves the clock to the end and the next Play restarts the story.
      if (Platform.OS === 'android') speakIdRef.current += 1;
      const result = await pauseSpeech();
      if (result === 'stopped' && Platform.OS !== 'android') speakIdRef.current += 1;
      return;
    }

    if (blockedBySleepMode()) return;
    shouldPlayRef.current = true;
    setIsPlaying(true);

    if (playbackSourceRef.current === 'server') {
      const ended = currentTimeRef.current >= durationRef.current - 0.25;
      const pausedFor = pausedAtRef.current ? Date.now() - pausedAtRef.current : 0;
      pausedAtRef.current = 0;
      // A narrator track paused for long: its stream files (or bucket link) may be gone, so the
      // server is asked again from this point (fresh URLs) instead of reloading the old ones.
      if (pausedFor > LONG_PAUSE_MS && !trackIsSystemVoiceRef.current) {
        speakRemaining(activeStory, ended ? 0 : currentTimeRef.current);
        return;
      }
      if (ended) {
        setTime(0);
        try {
          await player.seekTo(0);
        } catch {
          // ignore
        }
      }
      resumeLiveRead();
      void playWithFreshFocus();
      return;
    }

    if (playbackSourceRef.current === 'idle' && canClone(resolveNarrator())) {
      speakRemaining(activeStory, currentTimeRef.current);
      return;
    }

    const result = await resumeSpeech();
    if (result === 'resumed') return;

    const estimated = storyDuration(activeStory);
    const ended = currentTimeRef.current >= estimated;
    const resumeAt = ended ? 0 : currentTimeRef.current;
    if (ended) setTime(0);
    speakRemaining(activeStory, resumeAt);
  };

  const seekTo = (time: number) => {
    if (!activeStory || playbackSourceRef.current === 'preparing') return;
    cancelEndHold();

    const nextTime = Math.max(0, Math.min(time, storyDuration(activeStory)));
    setTime(nextTime);

    if (playbackSourceRef.current === 'server') {
      const live = liveRef.current;
      if (live) {
        if (shouldPlayRef.current || isPlaying) {
          shouldPlayRef.current = true;
          setIsPlaying(true);
        }
        seekLive(live, nextTime);
        return;
      }
      void player.seekTo(nextTime);
      if (shouldPlayRef.current || isPlaying) {
        shouldPlayRef.current = true;
        setIsPlaying(true);
        safePlay();
      }
      return;
    }

    if (shouldPlayRef.current || isPlaying) {
      shouldPlayRef.current = true;
      setIsPlaying(true);
      speakRemaining(activeStory, nextTime);
    }
  };

  const skipTime = (seconds: number) => {
    if (!activeStory) return;
    seekTo(currentTimeRef.current + seconds);
  };

  const setShuffleOrder = (order: string[]) => {
    shuffleOrderRef.current = order;
    setShuffleOrderState(order);
  };

  /** The shuffled order for the list being played, with `currentId` in it. A new / deleted story
   * (or another album) keeps the order of the stories still there; new ones go in at random
   * places after the current one. */
  const syncShuffleOrder = (currentId: string) => {
    const ids = storiesRef.current.map((story) => story.id);
    const present = new Set(ids);
    let order = shuffleOrderRef.current.filter((id) => present.has(id));
    if (!order.includes(currentId)) order = [currentId, ...shuffled(ids.filter((id) => id !== currentId))];
    const known = new Set(order);
    const added = ids.filter((id) => !known.has(id));
    if (added.length > 0) {
      const at = order.indexOf(currentId) + 1;
      const rest = shuffled([...order.slice(at), ...added]);
      order = [...order.slice(0, at), ...rest];
    }
    if (order.join() !== shuffleOrderRef.current.join()) setShuffleOrder(order);
    return order;
  };

  /** The story after `currentId` in the shuffled order; none once the round is over. */
  const shuffledNext = (currentId: string): Story | undefined => {
    const order = syncShuffleOrder(currentId);
    const nextId = order[order.indexOf(currentId) + 1];
    return nextId ? storiesRef.current.find((story) => story.id === nextId) : undefined;
  };

  const playNextStory = (openPlayer = true) => {
    const list = storiesRef.current;
    const current = storyRef.current;
    if (!current || list.length === 0) return false;
    if (__DEV__) console.log('[PLAYLIST] Story finished:', current.title);
    if (isShuffleRef.current) {
      const next = shuffledNext(current.id);
      if (next) {
        playStory(next, true, openPlayer, true);
        return true;
      }
      // Every story played once: a new random round (not starting with the one just heard).
      if (blockedBySleepMode()) return false;
      const others = shuffled(list.map((story) => story.id).filter((id) => id !== current.id));
      const order = list.length > 1 ? [...others, current.id] : [current.id];
      setShuffleOrder(order);
      const first = list.find((story) => story.id === order[0]);
      if (!first) return false;
      resetPlaylistState();
      playStory(first, true, openPlayer, true);
      return true;
    }
    const index = list.findIndex((story) => story.id === current.id);
    const nextIndex = index + 1;

    if (nextIndex >= list.length) {
      // Don't stop the current story if Story 1 can't start.
      if (blockedBySleepMode()) return false;
      if (__DEV__) {
        console.log('[PLAYLIST] Playlist END');
        console.log('[PLAYLIST] Stopping old playback');
        console.log('[PLAYLIST] Resetting playback state');
      }
      resetPlaylistState();
      if (__DEV__) console.log('[PLAYLIST] Starting Story 1 from 0');
      playStory(list[0], true, openPlayer, true);
      return true;
    }

    // The next story plays in full, not from the progress saved in the last cycle.
    playStory(list[nextIndex], true, openPlayer, true);
    return true;
  };

  const playPreviousStory = (openPlayer = true) => {
    if (!activeStory || stories.length === 0 || blockedBySleepMode()) return;
    cancelEndHold();

    if (currentTimeRef.current > 3 && playbackSourceRef.current !== 'preparing') {
      shouldPlayRef.current = true;
      setIsPlaying(true);
      setTime(0);
      if (playbackSourceRef.current === 'server') {
        void player.seekTo(0);
        resumeLiveRead();
        safePlay();
        return;
      }
      speakRemaining(activeStory, 0);
      return;
    }

    // Shuffle: back to the story played before it in the random order.
    if (isShuffleRef.current) {
      const order = syncShuffleOrder(activeStory.id);
      const index = order.indexOf(activeStory.id);
      const previousId = order[(index - 1 + order.length) % order.length];
      const previous = stories.find((story) => story.id === previousId);
      if (previous) playStory(previous, true, openPlayer);
      return;
    }

    const index = stories.findIndex((story) => story.id === activeStory.id);
    playStory(stories[(index - 1 + stories.length) % stories.length], true, openPlayer);
  };

  const restartSpeech = (story: Story) => {
    if (blockedBySleepMode()) return;
    cancelEndHold();
    endingRef.current = false;
    hasStartedRef.current = false;
    setActiveStory(story);
    storyRef.current = story;
    shouldPlayRef.current = true;
    setIsPlaying(true);
    setTime(0);
    speakRemaining(story, 0);
  };

  /** Narrator changed mid-story: the new voice (or System Voice, if the GPU is off) restarts the
   * story from the beginning. */
  const switchVoiceAt = (story: Story) => {
    // Before cancelEndHold: a story in its end hold counts as finished.
    const { time, duration } = positionInNewVoice(story);
    if (blockedBySleepMode()) {
      // No start in the sleep window, but the old voice's track is dropped, so the next Play
      // starts from the beginning in the new voice.
      if (playbackSourceRef.current !== 'idle') {
        speakIdRef.current += 1;
        haltSpeech();
      }
      setIsPlaying(false);
      setAudioDuration(duration);
      setTime(time);
      return;
    }
    cancelEndHold();
    endingRef.current = false;
    hasStartedRef.current = false;
    shouldPlayRef.current = true;
    setIsPlaying(true);
    setAudioDuration(duration);
    setTime(time);
    speakRemaining(story, time);
  };

  /** Playlist wrap: kill the last story's TTS / audio and lifecycle guards before Story 1 starts. */
  const resetPlaylistState = () => {
    speakIdRef.current += 1; // stale onDone / onBoundary / clone callbacks become no-ops
    stopSpeech();
    safePause();
    pendingStartRef.current = 0;
    awaitingPlayRef.current = false;
    hasStartedRef.current = false;
    endingRef.current = false;
    boundarySeenRef.current = false;
    // Source stays as is: speakRemaining sets the new one in the same tick, and going idle here
    // would drop the narrator lock screen card while Story 1 prepares.
    // Clock only: not saved as the last story's progress (Story 1 starts from 0 by itself).
    currentTimeRef.current = 0;
    store.dispatch(setClockTime({ time: 0, storyId: null }));
  };

  /** Pause from any state (also while a cloned voice is preparing); Play resumes as usual. */
  const pausePlayback = () => {
    cancelEndHold();
    speakIdRef.current += 1; // cancels pending TTS / clone callbacks
    shouldPlayRef.current = false;
    setIsPlaying(false);
    if (playbackSourceRef.current === 'server') {
      safePause();
      pauseLiveRead();
      pausedAtRef.current = Date.now();
      return;
    }
    stopSpeech();
    if (playbackSourceRef.current === 'preparing') {
      cancelServerRead();
      cancelSpeechRender();
      // Saved progress and the next Play continue from where the story was, not from 0.
      setTime(preparingFromRef.current);
      // Saved explicitly: the clock doesn't follow a preparing story's progress.
      const story = storyRef.current;
      if (story) {
        store.dispatch(
          setStoryProgress({
            id: story.id,
            progress: preparingFromRef.current,
            progressDuration: durationRef.current,
          }),
        );
      }
      setSource('idle');
    }
  };

  pausePlaybackRef.current = pausePlayback;

  /** Stops the story and closes the player (Log out): idle (no lock-screen card), nothing loaded,
   * so the next tap on any story starts it fresh. */
  const closeStory = () => {
    pausePlayback();
    haltSpeech();
    storyRef.current = null;
    setActiveStory(null);
  };

  // One place for every way a story starts (Play, auto-next, repeat, card, headset).
  useEffect(() => {
    if (isPlaying) claimMedia(stopStoryForOtherMedia);
    else releaseMedia(stopStoryForOtherMedia);
  }, [isPlaying]);

  const sleep = useSleepMode({ isPlaying, onSleep: pausePlayback });

  // The active story's progress follows the clock (store), except while its audio is prepared.
  const isPreparingNow = playbackSource === 'preparing' || (playbackSource === 'server' && liveWaiting);
  useEffect(() => {
    const storyId = activeStory?.id ?? null;
    store.dispatch(trackStory({ storyId, tracking: Boolean(storyId) && !isPreparingNow }));
  }, [activeStory?.id, isPreparingNow]);

  /** Inside the sleep window stories don't start; tells the user why. */
  const blockedBySleepMode = () => {
    if (!sleep.isSleepTimeNow()) return false;
    showSleepToast(`Sleep mode is on until ${sleep.sleepUntilLabel()}`);
    return true;
  };

  useEffect(() => {
    storiesRef.current = stories;
  }, [stories]);

  useEffect(() => {
    onStoryEndedRef.current = () => {
      if (endingRef.current) return;
      if (playbackSourceRef.current === 'preparing') return;
      endingRef.current = true;
      setTime(durationRef.current);

      const finish = () => {
        endHoldRef.current = null;
        // Sleep mode: no repeat / auto-next inside the sleep window (checked when the hold ends,
        // it may have started during it), fall through to the stop below.
        const sleepNow = sleep.isSleepTimeNow();

        if (!sleepNow && shouldPlayRef.current && isRepeatRef.current && storyRef.current) {
          const story = storyRef.current;
          setTime(0);
          endingRef.current = false;
          restartSpeech(story);
          return;
        }

        if (!sleepNow && shouldPlayRef.current && playNextStory(false)) return;
        shouldPlayRef.current = false;
        setIsPlaying(false);
        safePause();
        stopSpeech();
        setSource('idle');
        endingRef.current = false;
      };

      // The end time above is drawn before repeat / auto-next resets it to 0 (in the same tick it
      // never showed: the clock stopped one second short). In the background nobody sees the
      // clock and JS timers can freeze, so the next story starts at once.
      if (shouldPlayRef.current && AppState.currentState === 'active') {
        endHoldRef.current = setTimeout(finish, END_HOLD_MS);
        return;
      }
      finish();
    };
  });

  const toggleRepeat = () => {
    setIsRepeat((prev) => {
      const next = !prev;
      isRepeatRef.current = next;
      return next;
    });
  };

  /** On: a new random order of the list, starting with the story playing now. Off: the list order
   * again (Next goes on after the current story's place in it). */
  const toggleShuffle = () => {
    const next = !isShuffleRef.current;
    isShuffleRef.current = next;
    setIsShuffle(next);
    const current = storyRef.current;
    if (next && current) {
      setShuffleOrder([current.id, ...shuffled(storiesRef.current.map((story) => story.id).filter((id) => id !== current.id))]);
    } else {
      setShuffleOrder([]);
    }
  };

  const syncWithNativePlayer = (nativePlaying: boolean) => {
    if (!nativePlaying && shouldPlayRef.current && hasStartedRef.current) {
      shouldPlayRef.current = false;
      setIsPlaying(false);
      // Another app, a call or the lock screen paused it: the server pauses too.
      pauseLiveRead();
    } else if (nativePlaying && !shouldPlayRef.current) {
      shouldPlayRef.current = true;
      setIsPlaying(true);
      resumeLiveRead();
    }
  };

  // Player status is handled in the native event, not mirrored through effects: copying it into
  // state from effects on every 250 ms tick tripped React's nested-update limit at story end.
  useEventListener(player, 'playbackStatusUpdate', (status: AudioStatus) => {
    // Android's error status carries only `error` (no playing / time / duration fields).
    if (status.error) {
      if (playbackSourceRef.current === 'server') handleTrackError(status.error, true);
      return;
    }
    if (playbackSourceRef.current !== 'server') return;

    // Native pause / resume JS didn't ask for: another app took audio focus (or gave it back),
    // or the iOS lock screen / a call. The buttons follow, and Play takes the focus back.
    if (
      status.isLoaded &&
      !status.isBuffering &&
      !status.didJustFinish &&
      !awaitingPlayRef.current
    ) {
      const sinceCommand = Date.now() - lastJsCommandAtRef.current;
      if (sinceCommand > NATIVE_SETTLE_MS) {
        syncWithNativePlayer(status.playing);
      } else {
        // Too close to our own play / pause to trust: check the player once it has settled.
        clearNativeResync();
        nativeResyncRef.current = setTimeout(() => {
          nativeResyncRef.current = null;
          if (playbackSourceRef.current !== 'server' || awaitingPlayRef.current) return;
          try {
            if (player.isLoaded && !player.isBuffering) syncWithNativePlayer(player.playing);
          } catch {
            // Native player can already be released.
          }
        }, NATIVE_SETTLE_MS - sinceCommand + 50);
      }
    }

    // A new track starts (and seeks to its resume point) once it reports loaded.
    if (awaitingPlayRef.current) {
      const loaded =
        status.isLoaded || (typeof status.duration === 'number' && status.duration > 0);
      if (!shouldPlayRef.current || !loaded) return;
      awaitingPlayRef.current = false;
      let start = pendingStartRef.current;
      pendingStartRef.current = 0;
      applyPlayerRate(playbackSpeedRef.current);
      if (typeof status.duration === 'number' && status.duration > 0) {
        const live = liveRef.current;
        if (live) {
          // Already on the story's own clock. The player's length is only the part read so far:
          // the start stays inside it.
          live.windowMs = Math.max(live.windowMs, status.duration * 1000);
          start = Math.max(0, Math.min(start, liveReadEnd(live) - 0.5));
          setTime(start);
        } else {
          // The resume point was on the estimated / saved length: same point on the real track.
          start = rescaleTime(start, pendingStartScaleRef.current, status.duration);
          // Paused at the very end of the real track: the story had finished, so it starts over.
          if (start >= status.duration - 0.5) start = 0;
          setAudioDuration(status.duration);
          setTime(start);
        }
      }
      if (start > 0.4) {
        void player
          .seekTo(start)
          .catch(() => undefined)
          .then(() => playWithFreshFocus());
        return;
      }
      void playWithFreshFocus();
      return;
    }

    // Ignore the previous track's finished status until the new one has started
    // (its end time and didJustFinish would otherwise end the new track at once).
    if (status.didJustFinish && !hasStartedRef.current) return;
    const live = liveRef.current;
    if (typeof status.currentTime === 'number') {
      setTime(status.currentTime);
      // Only real playback: the seek to a resume point before play() is not a start, else the
      // still-paused new track reads as a native pause and the play is dropped.
      if (status.playing && status.currentTime > 0.15) hasStartedRef.current = true;
    }
    // The server reports no length: the player's is the real one, saved with the story once.
    if (typeof status.duration === 'number' && status.duration > 0) {
      if (live) {
        // While read, the player's length is the part read so far (the story's is estimated by
        // followLiveRead); once the closed playlist is loaded it is the story's exact length.
        live.windowMs = Math.max(live.windowMs, status.duration * 1000);
        if (!status.isLive) setAudioDuration(status.duration);
      } else {
        setAudioDuration(status.duration);
        const save = pendingSaveRef.current;
        if (save) {
          pendingSaveRef.current = null;
          saveClonedAudio(save, status.duration);
        }
      }
    }

    if (live) {
      // Caught up with the reading: the player waits for the next part ("Preparing story…").
      setLiveWaiting(
        Boolean(status.isBuffering) && shouldPlayRef.current && (!live.ended || Boolean(live.error)),
      );
      if (live.error) {
        failLiveIfStalled(live);
        if (liveRef.current !== live) return;
      }
    }

    if (status.didJustFinish) {
      hasStartedRef.current = false;
      if (live) {
        // The reading failed: the part read so far has played, System Voice reads the rest.
        if (live.error) {
          handleTrackError(live.error);
          return;
        }
        // Played to the end before the status poll saw it read: saved here (the next story
        // starts now and ends the poll).
        if (!live.saved) {
          live.saved = true;
          live.ended = true;
          saveClonedAudio(live.save, durationRef.current);
        }
      }
      onStoryEndedRef.current();
    }
  });


  /** The voice heard (undefined = System Voice); nothing loaded: the default, which Play uses. */
  const playingNarrator =
    playbackSource === 'idle'
      ? resolveNarrator()
      : voices.find((voice) => voice.id === playingVoiceId);

  // iOS native media card: stays up while the next story is prepared after a server track,
  // so auto-next / previous update it in place instead of dropping it. Android: see below.
  useLockScreenControls(player, {
    active:
      Boolean(activeStory) &&
      (playbackSource === 'server' || (playbackSource === 'preparing' && hasServerSession)),
    story: activeStory,
    narratorName: activeStory ? playingNarrator?.name : undefined,
  });

  /** Buttons on the Android card, headset keys, audio focus and headphone unplug. */
  const handleDeviceMediaCommand = (command: DeviceMediaCommand) => {
    const source = playbackSourceRef.current;
    if (source === 'idle') return;
    // The card holds focus for System Voice and while a narrator story prepares; expo-audio
    // handles it once the narrator track plays. Another app taking focus while the story
    // prepares pauses it, so Suno doesn't interrupt that app when its first chunk is ready.
    const isFocusCommand =
      'reason' in command &&
      (command.reason === 'focusLoss' || command.reason === 'transient' || command.reason === 'focusGain');
    if (isFocusCommand && source !== 'device' && source !== 'preparing') return;

    switch (command.action) {
      case 'play':
        if (!isStoryPlaying()) void togglePlayPause();
        return;
      case 'pause':
        if (source === 'preparing') pausePlayback();
        else if (isStoryPlaying()) void togglePlayPause();
        return;
      case 'seekTo':
        seekTo(command.positionMs / 1000);
        return;
      case 'skip':
        skipTime(command.offsetSec);
        return;
      // From the card / headset: switch story without navigating the app.
      case 'next':
        playNextStory(false);
        return;
      case 'previous':
        playPreviousStory(false);
        return;
      case 'stop':
        pausePlayback();
        haltSpeech();
        return;
    }
  };

  // Android card for every source: a native MediaSession that only mirrors state. It starts on
  // Play (app in foreground) and stays up while a cloned voice prepares, so it never has to
  // start a foreground service from the background (Android 12+ rejects that).
  useDeviceMediaSession({
    active: Boolean(activeStory) && playbackSource !== 'idle',
    story: activeStory,
    narratorName: activeStory ? playingNarrator?.name : undefined,
    // The play intent, as on the in-app buttons: not the native player's flag, which drops on
    // every buffer and between stories (the card flickered). Native pauses (another app took
    // the audio) still reach it through the status sync below.
    isPlaying: playbackSource !== 'idle' && isPlaying,
    // Position and length: read from the store by the hook itself (no redraw per tick here).
    currentStoryId: () => storyRef.current?.id,
    speed: playbackSpeed,
    // Other apps pause from the tap on, not only once the first chunk is ready.
    manageAudioFocus: playbackSource === 'device' || playbackSource === 'preparing',
    onCommand: handleDeviceMediaCommand,
  });

  // Wired headphone keys while Suno is on screen; same actions as the media card buttons.
  useMediaKeys({
    enabled: Boolean(activeStory) && playbackSource !== 'idle',
    onKey: (key) =>
      handleDeviceMediaCommand(
        key === 'playPause' ? { action: isStoryPlaying() ? 'pause' : 'play' } : { action: key },
      ),
  });

  useEffect(() => {
    if (playbackSource !== 'device' || !isPlaying || !activeStory) return;

    const total = storyDuration(activeStory);
    const interval = setInterval(() => {
      // Real word boundaries drive progress when the engine sends them; onDone ends the story.
      if (endingRef.current || boundarySeenRef.current) return;
      const nextTime = currentTimeRef.current + playbackSpeedRef.current;
      if (nextTime >= total) {
        onStoryEndedRef.current();
        return;
      }
      setTime(nextTime);
    }, 1000);

    return () => clearInterval(interval);
  }, [playbackSource, isPlaying, activeStory]);

  useEffect(
    () => () => {
      clearNativeResync();
      haltSpeech();
    },
    [],
  );

  useEffect(() => {
    let isMounted = true;
    AsyncStorage.getItem(SPEED_STORAGE_KEY)
      .then((value) => {
        if (!isMounted) return;
        const speed = parseSpeed(value);
        playbackSpeedRef.current = speed;
        setPlaybackSpeedState(speed);
      })
      .catch(() => undefined);
    AsyncStorage.getItem(DEFAULT_NARRATOR_STORAGE_KEY)
      .then((value) => {
        if (!isMounted || !value) return;
        defaultNarratorIdRef.current = value;
        setDefaultNarratorIdState(value);
      })
      .catch(() => undefined);
    return () => {
      isMounted = false;
    };
  }, []);

  /**
   * Sets the global narrator ('' = System Voice) used by every story, and persists it.
   * - `restart` (Now Playing picker): replays the current story in the new voice right away.
   * - `switch`: a playing story switches voice; a paused one uses it on the next Play.
   * - `none`: only stores it (the caller starts a story itself).
   */
  const setDefaultNarrator = (
    voiceId: string,
    mode: 'restart' | 'switch' | 'none' = 'switch',
  ) => {
    const changed = voiceId !== defaultNarratorIdRef.current;
    defaultNarratorIdRef.current = voiceId;
    setDefaultNarratorIdState(voiceId);
    void AsyncStorage.setItem(DEFAULT_NARRATOR_STORAGE_KEY, voiceId).catch(() => undefined);

    const story = storyRef.current;
    if (!story || mode === 'none') return;
    if (mode === 'restart') {
      // Same narrator picked again while it already plays / starts: keep going.
      if (!changed && playbackSourceRef.current !== 'idle' && shouldPlayRef.current) return;
      switchVoiceAt(story);
      return;
    }
    if (!changed) return;
    if (playbackSourceRef.current !== 'idle' && shouldPlayRef.current) {
      switchVoiceAt(story);
      return;
    }
    // Paused / stopped: the next Play starts from the beginning in the new voice.
    const { time, duration } = positionInNewVoice(story);
    if (playbackSourceRef.current !== 'idle') {
      // Drop the old voice's track / utterance so Play starts in the new voice.
      speakIdRef.current += 1;
      haltSpeech();
    }
    setAudioDuration(duration);
    setTime(time);
  };

  const setPlaybackSpeed = (value: number) => {
    const speed = parseSpeed(value);
    playbackSpeedRef.current = speed;
    setPlaybackSpeedState(speed);
    void AsyncStorage.setItem(SPEED_STORAGE_KEY, String(speed));

    if (playbackSourceRef.current === 'server') {
      applyPlayerRate(speed);
      return;
    }

    if (playbackSourceRef.current === 'device' && shouldPlayRef.current && storyRef.current) {
      speakRemaining(storyRef.current, currentTimeRef.current);
    }
  };

  return {
    activeStory,
    setActiveStory,
    isPlaying,
    // Also while a live story waits for the server to read its next part.
    isPreparingAudio: playbackSource === 'preparing' || (playbackSource === 'server' && liveWaiting),
    playbackSpeed,
    setPlaybackSpeed,
    isRepeat,
    toggleRepeat,
    isShuffle,
    toggleShuffle,
    shuffleOrder,
    playStory,
    togglePlayPause,
    pausePlayback,
    closeStory,
    seekTo,
    skipTime,
    playNextStory,
    playPreviousStory,
    restartSpeech,
    defaultNarratorId,
    setDefaultNarrator,
    playingNarrator,
    sleepMode: sleep.sleepMode,
    saveSleepMode: sleep.saveSleepMode,
  };
};
