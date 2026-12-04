import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createAudioPlayer,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  type AudioPlayer,
  type AudioStatus,
} from 'expo-audio';
import type { EventSubscription } from 'expo-modules-core';
import { AppRegistry } from 'react-native';
import {
  addDeviceMediaSessionListener,
  keepJsAwake,
  setDeviceMediaSession,
  stopDeviceMediaSession,
  type DeviceMediaCommand,
} from '../../modules/suno-media-session';
import { renderSpeech } from '../../modules/suno-speech-render';
import { readActiveSession } from '../storage/authVault';
import { setSessions } from '../services/authSession';
import { STORY_ALBUMS, storyLanguage } from '../Data/albums';
import { STORY_AUDIO_MODE } from '../hooks/useStoryPlayer';
import { playerControls, registerPlayerControls, type PlayerControls } from '../player/playerControls';
import { claimMedia, releaseMedia } from '../services/activeMedia';
import { setVoiceOwner } from '../services/deviceId';
import { isSleepTime, loadSleepMode } from '../services/sleepMode';
import { estimateDuration, languageToLocale, speechParts } from '../services/storySpeech';
import {
  cancelStoryPlay,
  fetchStoriesPage,
  fetchVoices,
  pauseStoryStream,
  readStory,
  resumeStoryStream,
  waitStoryAudio,
} from '../services/sunoApi';
import { getDeletedStoryIds, getStoryChanges } from '../storage';
import { readSavedTheme } from '../Theme/ThemeProvider';
import type { Story, StoryLanguage, Voice } from '../Types';
import { loadAndroidWidget } from './androidWidget';
import { PLAYER_WIDGET_NAME, renderPlayerWidget } from './PlayerWidget';
import { readWidgetData, saveWidgetData, type PlayerWidgetData, type WidgetTheme } from './widgetData';

/**
 * The home screen widget's own player: plays the widget's story while no Suno screen is up
 * (Suno closed or never opened), so ▶ / ⏸ never open the app. It runs in the JS runtime the
 * widget's background task starts, without React, on the app's own helpers: the same server
 * reading, System Voice file and story card as the app's player (useStoryPlayer). Suno's screen
 * opening takes the story over (takeOverWidgetPlayer, in usePlayerWidget): one player at a time.
 */

/** Registered with AppRegistry (index.ts): JS timers keep running while the widget plays. */
const WIDGET_PLAYBACK_TASK = 'SunoWidgetPlayback';

// The app player's own keys (useStoryPlayer), read only.
const SPEED_STORAGE_KEY = '@suno_playback_speed';
const DEFAULT_NARRATOR_STORAGE_KEY = '@suno_default_narrator_id';
/** Paused this long, Play asks the server again (it cleans a story's files 15 min after its play). */
const LONG_PAUSE_MS = 10 * 60_000;
/** Statuses this soon after a play() / pause() may still show the old state. */
const NATIVE_SETTLE_MS = 1000;
const ALBUM_NAME = 'Suno Stories';

type Track = {
  url: string;
  isSystemVoice: boolean;
  /** The server's reading of a narrator story played from its live playlist ('' otherwise). */
  liveKey: string;
};

type Session = {
  stories: Story[];
  /** The narrator that plays (cloned and ready); undefined: System Voice. */
  narrator: Voice | undefined;
  speed: number;
  /** Album being played (next / previous stay in it); null: all stories. */
  album: StoryLanguage | null;
  player: AudioPlayer;
  subscriptions: EventSubscription[];
  story: Story | null;
  track: Track | null;
  /** Play intent (the buttons), not the native flag that drops on every buffer. */
  playing: boolean;
  /** The story's audio is being asked for (server reading, System Voice file). */
  preparing: boolean;
  /** Seek here, then play, once the new track reports loaded (null: none). */
  pendingStart: number | null;
  /** The track really played (a status with time): its finish is the story's end. */
  started: boolean;
  time: number;
  duration: number;
  playId: string;
  pausedAt: number;
  lastCommandAt: number;
  /** Bumped by every start / stop: an older start's result is dropped. */
  startId: number;
  /** The narrator failed for this story: the rest plays in System Voice. */
  narratorFailed: boolean;
  /** What the widget shows now, so it is redrawn only when that changes. */
  shownKey: string;
  /** The app's Appearance and theme color: the widget keeps looking like the app. */
  theme: WidgetTheme;
};

let session: Session | null = null;
let opening: Promise<Session | null> | null = null;
let releaseAwake: (() => void) | null = null;

const canClone = (voice?: Voice) => Boolean(voice?.id && voice.audioUri);
const isVoiceReady = (voice?: Voice) => Boolean(voice && (!voice.state || voice.state === 'ready'));
const storyText = (story: Story) => story.script || story.title;
const resolveLanguage = (story: Story) => story.language || 'English';

/** The narrator the app would use at launch: the saved one ('' = System Voice); one that is not
 * this account's falls back to its default voice (AppContext). Only a ready clone plays. */
const pickNarrator = (voices: Voice[], savedId: string | null) => {
  if (!savedId) return undefined;
  const narrator = voices.find((voice) => voice.id === savedId) ?? voices.find((voice) => voice.isDefault);
  return canClone(narrator) && isVoiceReady(narrator) ? narrator : undefined;
};

const sleepTimeNow = async () => {
  try {
    return isSleepTime(await loadSleepMode());
  } catch {
    return false;
  }
};

const queueOf = (s: Session) =>
  s.album ? s.stories.filter((story) => storyLanguage(story) === s.album) : s.stories;

const narratorName = (s: Session) => {
  const narrated = s.track ? !s.track.isSystemVoice : s.narrator && !s.narratorFailed;
  return narrated && s.narrator ? s.narrator.name : 'System Voice';
};

// ---------------------------------------------------------------------------------------------
// Story card and widget

const pushCard = (s: Session) => {
  // Only once a story was started (the session opens with the widget's story, not playing).
  if (!s.story || s.startId === 0) return;
  setDeviceMediaSession({
    title: s.story.title,
    artist: narratorName(s),
    album: ALBUM_NAME,
    durationMs: Math.max(1, s.duration) * 1000,
    positionMs: s.time * 1000,
    speed: s.speed,
    playing: s.playing,
    // Other apps pause from the tap on (as in the app); expo-audio holds the audio once it plays.
    manageAudioFocus: s.preparing,
  });
};

const drawWidget = (data: PlayerWidgetData) => {
  const widgets = loadAndroidWidget();
  if (!widgets) return;
  void saveWidgetData(data);
  void widgets
    .requestWidgetUpdate({
      widgetName: PLAYER_WIDGET_NAME,
      renderWidget: (info) => renderPlayerWidget(widgets, data, info.height, info.width),
    })
    .catch(() => undefined);
};

const widgetDataOf = (s: Session, live: boolean): PlayerWidgetData => ({
  story: s.story
    ? { id: s.story.id, title: s.story.title, narrator: narratorName(s), emoji: s.story.artwork || '📖' }
    : null,
  isPlaying: live && s.playing,
  isPreparing: live && s.preparing,
  activeAlbum: s.album,
  albums: STORY_ALBUMS.map((album) => ({
    language: album.language,
    label: album.label,
    count: s.stories.filter((story) => storyLanguage(story) === album.language).length,
  })),
  live,
  theme: s.theme,
});

const update = (s: Session) => {
  if (session !== s) return;
  pushCard(s);
  const data = widgetDataOf(s, true);
  const key = JSON.stringify([data.story, data.isPlaying, data.isPreparing, data.activeAlbum]);
  if (key === s.shownKey) return;
  s.shownKey = key;
  drawWidget(data);
};

// ---------------------------------------------------------------------------------------------
// Player

const applyRate = (s: Session) => {
  try {
    s.player.setPlaybackRate(s.speed);
  } catch {
    // Native player may not be ready yet.
  }
};

/** Android: drops expo-audio's "has focus" flag first so play() asks again and other apps pause. */
const playWithFreshFocus = async (s: Session) => {
  s.lastCommandAt = Date.now();
  try {
    await setIsAudioActiveAsync(false);
    await setIsAudioActiveAsync(true);
  } catch {
    // Keep playing even if the native call fails.
  }
  if (session !== s || !s.playing) return;
  try {
    s.player.play();
  } catch {
    // Native player can already be released.
  }
};

const safePause = (s: Session) => {
  s.lastCommandAt = Date.now();
  try {
    s.player.pause();
  } catch {
    // Native player can already be released.
  }
};

const cancelRead = (s: Session) => {
  if (!s.playId) return;
  cancelStoryPlay(s.playId);
  s.playId = '';
};

const loadTrack = (s: Session, track: Track, startAt: number, duration: number) => {
  s.track = track;
  s.preparing = false;
  s.started = false;
  s.pausedAt = 0;
  s.duration = Math.max(1, duration);
  s.time = startAt > 0.4 ? startAt : 0;
  s.lastCommandAt = Date.now();
  s.player.replace(track.url);
  applyRate(s);
  if (startAt > 0.4) {
    // Seeks and plays once the track reports loaded (onStatus).
    s.pendingStart = startAt;
  } else {
    s.pendingStart = null;
    void playWithFreshFocus(s);
  }
  update(s);
};

/** The narrator's reading of the story: the saved file, or its live playlist as it is read. */
const startNarrator = async (s: Session, story: Story, voice: Voice, from: number, isCurrent: () => boolean) => {
  const playId = `${Date.now()}-widget-${s.startId}`;
  s.playId = playId;
  const started = await readStory(storyText(story), resolveLanguage(story), voice.id, playId, from * 1000);
  if (!isCurrent() || started.kind === 'cancelled') return;
  const estimate = story.clonedVoiceId === voice.id && story.duration ? story.duration : estimateDuration(storyText(story));
  if (started.kind === 'streaming') {
    const startAt = started.resumeReset ? started.startMs / 1000 : from;
    loadTrack(s, { url: started.playlistUrl, isSystemVoice: false, liveKey: started.key }, startAt, estimate);
    return;
  }
  if (started.kind === 'pending') {
    for (;;) {
      const result = await waitStoryAudio(started.key);
      if (!isCurrent()) return;
      if (result.status === 'ready') break;
      if (result.status === 'failed') throw new Error(result.detail);
    }
  }
  if (s.playId === playId) s.playId = '';
  loadTrack(s, { url: started.audioUrl, isSystemVoice: false, liveKey: '' }, from, estimate);
};

/** System Voice: Android writes the story to one file (cached), played by the same player. */
const startSystemVoice = async (s: Session, story: Story, ratio: number, isCurrent: () => boolean) => {
  const speech = await renderSpeech(speechParts(storyText(story)), languageToLocale(resolveLanguage(story)));
  if (!isCurrent()) return;
  if (!speech) throw new Error('No System Voice file');
  loadTrack(s, { url: speech.uri, isSystemVoice: true, liveKey: '' }, ratio * speech.duration, speech.duration);
};

/** Plays `story` from `from` seconds (on its current timeline). */
const startStory = async (s: Session, story: Story, from: number) => {
  if (session !== s) return;
  const startId = ++s.startId;
  cancelRead(s);
  safePause(s);
  if (s.story?.id !== story.id) s.narratorFailed = false;
  const ratio = s.duration > 1 ? Math.min(1, from / s.duration) : 0;
  s.story = story;
  s.track = null;
  s.pendingStart = null;
  s.playing = true;
  s.preparing = true;
  s.time = from;
  if (from === 0) s.duration = estimateDuration(storyText(story));

  const isCurrent = () => session === s && s.startId === startId && s.playing;
  // Checked before the card shows the story playing, so sleep time never flashes a playing card.
  if (await sleepTimeNow()) {
    // Sleep mode: no story starts (as in the app).
    if (isCurrent()) stopWidgetPlayer();
    return;
  }
  // A pause or another start meanwhile already redrew the card and the widget.
  if (!isCurrent()) return;
  update(s);
  const narrator = s.narrator;
  if (narrator && !s.narratorFailed) {
    try {
      await startNarrator(s, story, narrator, from, isCurrent);
      return;
    } catch (error) {
      if (!isCurrent()) return;
      if (__DEV__) console.warn('Widget: narrator failed, System Voice plays:', error);
      cancelRead(s);
      s.narratorFailed = true;
    }
  }
  try {
    await startSystemVoice(s, story, ratio, isCurrent);
  } catch (error) {
    if (!isCurrent()) return;
    if (__DEV__) console.warn('Widget: story could not play:', error);
    stopWidgetPlayer();
  }
};

/** A tap that had nothing to start (the widget's story is gone): this player and its card go. */
const stopIfIdle = (s: Session) => {
  if (session === s && s.startId === 0) stopWidgetPlayer();
};

const play = (s: Session) => {
  if (!s.story) {
    // No story yet (nothing played since the widget was added): the first one plays, of the
    // album, else of all stories, as the app lists them. An account with no stories: nothing.
    const first = queueOf(s)[0];
    if (first) void startStory(s, first, 0);
    else stopIfIdle(s);
    return;
  }
  if (s.preparing) return;
  const track = s.track;
  // Nothing loaded (first tap, after a pause while preparing, or a finished story), or a narrator
  // story paused for long: asked for again from the same point.
  if (!track || (!track.isSystemVoice && s.pausedAt && Date.now() - s.pausedAt > LONG_PAUSE_MS)) {
    void startStory(s, s.story, track ? s.time : s.time >= s.duration - 1 ? 0 : s.time);
    return;
  }
  s.playing = true;
  s.pausedAt = 0;
  if (track.liveKey) resumeStoryStream(track.liveKey);
  const start = s.pendingStart;
  let loaded = false;
  try {
    loaded = s.player.isLoaded;
  } catch {
    // Native player can already be released.
  }
  if (start === null) {
    void playWithFreshFocus(s);
  } else if (loaded) {
    // Paused before the resume point was reached: seek there first, never play from 0.
    s.pendingStart = null;
    s.lastCommandAt = Date.now();
    applyRate(s);
    void s.player
      .seekTo(start)
      .catch(() => undefined)
      .then(() => playWithFreshFocus(s));
  }
  // Not loaded yet: onStatus seeks and plays once it is (s.playing is set).
  update(s);
};

const pause = (s: Session) => {
  s.playing = false;
  if (s.preparing) {
    // Stops the request; the next Play starts from the same point.
    s.startId += 1;
    cancelRead(s);
    s.preparing = false;
    s.track = null;
    update(s);
    return;
  }
  safePause(s);
  if (s.track?.liveKey) pauseStoryStream(s.track.liveKey, s.time * 1000);
  s.pausedAt = Date.now();
  update(s);
};

const seek = (s: Session, time: number) => {
  if (!s.track || s.pendingStart !== null) return;
  const target = Math.max(0, Math.min(time, s.duration - 0.5));
  s.time = target;
  void s.player.seekTo(target).catch(() => undefined);
  pushCard(s);
};

const playNeighbour = (s: Session, step: 1 | -1) => {
  const queue = queueOf(s);
  if (queue.length === 0) {
    stopIfIdle(s);
    return;
  }
  const index = s.story ? queue.findIndex((story) => story.id === s.story?.id) : -1;
  const next = index < 0 ? queue[0] : queue[(index + step + queue.length) % queue.length];
  s.duration = 1;
  void startStory(s, next, 0);
};

const playPrevious = (s: Session) => {
  // Into the story: back to its start (as in the app).
  if (s.track && s.time > 3) {
    seek(s, 0);
    if (!s.playing) play(s);
    return;
  }
  playNeighbour(s, -1);
};

const playAlbum = (s: Session, language: StoryLanguage) => {
  const first = s.stories.find((story) => storyLanguage(story) === language);
  if (!first) {
    stopIfIdle(s);
    return;
  }
  s.album = language;
  s.duration = 1;
  void startStory(s, first, 0);
};

/** The story ended: the next one plays (the list wraps, as in the app), unless it's sleep time. */
const onEnded = async (s: Session) => {
  s.track = null;
  s.time = 0;
  if (s.playing && !(await sleepTimeNow())) {
    playNeighbour(s, 1);
    return;
  }
  stopWidgetPlayer();
};

const onStatus = (status: AudioStatus) => {
  const s = session;
  if (!s || !s.track) return;
  if (status.error) {
    // The narrator track can't load or play: System Voice goes on from here.
    if (!s.track.isSystemVoice && s.story && s.playing) {
      s.narratorFailed = true;
      void startStory(s, s.story, s.time);
    } else {
      stopWidgetPlayer();
    }
    return;
  }

  if (s.pendingStart !== null) {
    const loaded = status.isLoaded || (typeof status.duration === 'number' && status.duration > 0);
    if (!s.playing || !loaded) return;
    const start = s.pendingStart;
    s.pendingStart = null;
    applyRate(s);
    void s.player
      .seekTo(start)
      .catch(() => undefined)
      .then(() => playWithFreshFocus(s));
    return;
  }

  // The previous track's finished status before the new one has played.
  if (status.didJustFinish && !s.started) return;
  if (typeof status.currentTime === 'number') {
    s.time = status.currentTime;
    if (status.playing && status.currentTime > 0.15) s.started = true;
  }
  if (typeof status.duration === 'number' && status.duration > 0 && !status.isLive) {
    const changed = Math.abs(status.duration - s.duration) > 1;
    s.duration = status.duration;
    if (changed) pushCard(s);
  }
  // A pause or resume the buttons didn't ask for (another app took the audio, a call): follow it.
  if (
    status.isLoaded &&
    !status.isBuffering &&
    !status.didJustFinish &&
    s.started &&
    Date.now() - s.lastCommandAt > NATIVE_SETTLE_MS &&
    status.playing !== s.playing
  ) {
    s.playing = status.playing;
    if (!status.playing) s.pausedAt = Date.now();
    update(s);
  }
  if (status.didJustFinish) {
    s.started = false;
    void onEnded(s);
  }
};

/** The story card's buttons, headset keys and headphone unplug. */
const onCommand = (command: DeviceMediaCommand) => {
  const s = session;
  if (!s) return;
  const reason = 'reason' in command ? command.reason : undefined;
  // The card holds the audio only while the story is prepared; expo-audio does once it plays.
  if ((reason === 'focusLoss' || reason === 'transient' || reason === 'focusGain') && !s.preparing) return;
  switch (command.action) {
    case 'play':
      if (!s.playing) play(s);
      return;
    case 'pause':
      if (s.playing || s.preparing) pause(s);
      return;
    case 'seekTo':
      seek(s, command.positionMs / 1000);
      return;
    case 'skip':
      seek(s, s.time + command.offsetSec);
      return;
    case 'next':
      playNeighbour(s, 1);
      return;
    case 'previous':
      playPrevious(s);
      return;
    case 'stop':
      stopWidgetPlayer();
      return;
  }
};

const withSession = (action: (s: Session) => void) => () => {
  if (session) action(session);
};

/** What the widget's buttons do while this player is on (playerControls). */
const controls: PlayerControls = {
  togglePlayPause: withSession((s) => (s.playing || s.preparing ? pause(s) : play(s))),
  next: withSession((s) => playNeighbour(s, 1)),
  previous: withSession(playPrevious),
  skip: (seconds) => {
    if (session) seek(session, session.time + seconds);
  },
  playAlbum: (language) => {
    if (session) playAlbum(session, language);
  },
};

// Stable: another sound in Suno starting stops the widget's story.
const stopForOtherMedia = () => stopWidgetPlayer();

// ---------------------------------------------------------------------------------------------
// Session

const openSession = async (): Promise<Session | null> => {
  try {
    const saved = await readActiveSession();
    // Signed out: no account, so no stories to play.
    if (saved === null) return null;
    const userId = saved.active.user.id;
    // Before any request: the stories and voices are this account's (its login token).
    setSessions(saved.vault.sessions, userId);
    setVoiceOwner(userId);
    const [widget, serverStories, deletedIds, changes, voices, narratorId, speedValue, theme] = await Promise.all([
      readWidgetData(),
      // The first page only (like Home before scrolling): no request for every page.
      fetchStoriesPage(0).then((page) => page.stories),
      getDeletedStoryIds().catch((): string[] => []),
      getStoryChanges().catch(() => ({}) as Awaited<ReturnType<typeof getStoryChanges>>),
      fetchVoices().catch((): Voice[] => []),
      AsyncStorage.getItem(DEFAULT_NARRATOR_STORAGE_KEY).catch(() => null),
      AsyncStorage.getItem(SPEED_STORAGE_KEY).catch(() => null),
      readSavedTheme(),
    ]);
    // Suno's screen came up meanwhile: its own player plays.
    if (playerControls()) return null;

    const deleted = new Set(deletedIds);
    // As the app shows them (AppContext): the server's list, its saved changes without play time.
    const stories = serverStories
      .filter((story) => !deleted.has(story.id))
      .map((story) => {
        const { progress: _progress, progressDuration: _length, ...saved } = changes[story.id] ?? {};
        return { ...story, ...saved, id: story.id };
      });
    const speed = Number(speedValue);

    await setAudioModeAsync(STORY_AUDIO_MODE).catch(() => undefined);
    // Checked again after the last wait: Suno's screen may have come up during it.
    if (playerControls()) return null;
    const player = createAudioPlayer(null, { updateInterval: 250 });
    const next: Session = {
      stories,
      narrator: pickNarrator(voices, narratorId),
      speed: Number.isFinite(speed) && speed > 0 ? speed : 1,
      album: widget.activeAlbum,
      player,
      subscriptions: [player.addListener('playbackStatusUpdate', onStatus)],
      story: stories.find((story) => story.id === widget.story?.id) ?? null,
      track: null,
      playing: false,
      preparing: false,
      pendingStart: null,
      started: false,
      time: 0,
      duration: 1,
      playId: '',
      pausedAt: 0,
      lastCommandAt: 0,
      startId: 0,
      narratorFailed: false,
      shownKey: '',
      theme,
    };
    const commands = addDeviceMediaSessionListener(onCommand);
    if (commands) next.subscriptions.push(commands);
    session = next;
    claimMedia(stopForOtherMedia);
    registerPlayerControls(controls);
    keepJsAwake(WIDGET_PLAYBACK_TASK);
    return next;
  } catch (error) {
    // Server not reachable, or no login saved: nothing to play.
    if (__DEV__) console.warn('Widget player could not start:', error);
    return null;
  }
};

/** The widget's player is on (a story loaded from the widget, Suno's screen not up). */
export const isWidgetPlayerActive = () => session !== null;

/** A tap is opening the widget's player right now (account, stories, narrator being read). */
export const isWidgetPlayerOpening = () => opening !== null;

/**
 * The widget's buttons with no Suno screen: this player, opened if needed (the account, its
 * stories and narrator), or null when nothing can play (signed out, server not reachable).
 */
export const openWidgetPlayer = async (): Promise<PlayerControls | null> => {
  if (session) return controls;
  opening ??= openSession().finally(() => {
    opening = null;
  });
  return (await opening) ? controls : null;
};

/** Stops the story, its card and this player. `redraw`: the widget then shows it paused. */
export const stopWidgetPlayer = (redraw = true) => {
  const s = session;
  if (!s) return;
  session = null;
  s.startId += 1;
  cancelRead(s);
  for (const subscription of s.subscriptions) subscription.remove();
  try {
    s.player.remove();
  } catch {
    // Already released.
  }
  releaseMedia(stopForOtherMedia);
  if (playerControls() === controls) registerPlayerControls(null);
  stopDeviceMediaSession();
  if (redraw) drawWidget(widgetDataOf(s, false));
  releaseAwake?.();
  releaseAwake = null;
};

export type WidgetHandover = {
  story: Story;
  positionSec: number;
  playing: boolean;
  album: StoryLanguage | null;
};

/** Suno's screen came up: this player stops, and the app goes on with its story from here. */
export const takeOverWidgetPlayer = (): WidgetHandover | null => {
  const s = session;
  if (!s) return null;
  const handover = s.story
    ? { story: s.story, positionSec: s.time, playing: s.playing || s.preparing, album: s.album }
    : null;
  stopWidgetPlayer(false);
  return handover;
};

/** index.ts: the task that keeps JS awake while this player is on (keepJsAwake). */
export const registerWidgetPlaybackTask = () => {
  AppRegistry.registerHeadlessTask(WIDGET_PLAYBACK_TASK, () => () =>
    new Promise<void>((resolve) => {
      if (!session) {
        resolve();
        return;
      }
      releaseAwake?.();
      releaseAwake = resolve;
    }),
  );
};
