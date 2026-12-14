import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from './AuthContext';
import { router, usePathname } from 'expo-router';
import { Category, Child, CreateStoryInput, RootScreen, Story, StoryLanguage, Voice } from '../Types';
import { storyLanguage } from '../Data/albums';
import { useStoryPlayer } from '../hooks/useStoryPlayer';
import { resetProgress, setStoryProgress, store } from '../store';
import { SleepModeSettings } from '../services/sleepMode';
import {
  createStoryOnServer,
  deleteVoiceOnServer,
  fetchStories,
  fetchVoices,
  setDefaultVoiceOnServer,
  uploadVoice,
} from '../services/sunoApi';
import { hasInternet, hasNetworkEvents, onNetworkChange } from '../services/network';
import {
  getDeletedStoryIds,
  getStoryChanges,
  markStoryDeleted,
  updateStory,
} from '../storage';
import { addRecentPlay } from '../storage/recentPlays';

type AppContextType = {
  currentScreen: RootScreen;
  setCurrentScreen: (screen: RootScreen) => void;
  child: Child;
  voices: Voice[];
  /** Voice list from the server: still loading, loaded, or the server couldn't be reached. */
  voicesStatus: VoicesStatus;
  /** Loads the voice list again. */
  refreshVoices: () => Promise<void>;
  /** Story list from the server: still loading, loaded, or the server couldn't be reached. */
  storiesStatus: VoicesStatus;
  /** Loads the server's stories again. */
  refreshStories: () => Promise<void>;
  stories: Story[];
  activeStory: Story | null;
  lastPlayedStoryId: string | null;
  isPlaying: boolean;
  isPreparingAudio: boolean;
  // currentTime / duration: the playback clock is in Redux (src/store), read with useAppSelector.
  playbackSpeed: number;
  setPlaybackSpeed: (speed: number) => void;
  sleepMode: SleepModeSettings;
  saveSleepMode: (settings: SleepModeSettings) => Promise<void>;
  isRepeat: boolean;
  toggleRepeat: () => void;
  /** Shuffle: Next / auto-next play the list in a random order, each story once per round. */
  isShuffle: boolean;
  toggleShuffle: () => void;
  /** The shuffled order (story ids) while Shuffle is on, else empty. */
  shuffleOrder: string[];
  /** Plays in the all-stories order: leaves the album, if one was playing. */
  playStory: (story: Story, autoPlay?: boolean) => void;
  /** Album being played: Next, Previous and auto-next stay in its language. null = all stories. */
  activeAlbum: StoryLanguage | null;
  playFromAlbum: (language: StoryLanguage, story: Story) => void;
  /** Story mood being played (Albums → Mood): only its stories play, in every language.
   * null = every mood. Cleared like the album when a story starts from All stories. */
  activeMood: Category | null;
  /** Plays a story from Albums → Mood: Next, Previous and auto-next stay in its mood
   * (null = All stories). Leaves the album, like an album leaves the mood. */
  playInMood: (mood: Category | null, story: Story) => void;
  /** The list being played (album and mood applied): what Next, auto-next and Up next follow. */
  playQueue: Story[];
  /** Plays a story of the list being played, keeping its album and mood (Up next). */
  playInQueue: (story: Story) => void;
  /** The home screen widget played this story with Suno closed: the app goes on with it here
   * (playing or paused, in its album), on the screen that is open. */
  continueFromWidget: (story: Story, album: StoryLanguage | null, playing: boolean) => void;
  togglePlayPause: () => void;
  /** Pauses the story from any state (also while a cloned voice prepares); Play resumes. */
  pausePlayback: () => void;
  /** Stops the story and closes the player and its lock-screen card (Log out). Continue
   * listening still shows the story. */
  closePlayer: () => void;
  seekTo: (time: number) => void;
  skipTime: (seconds: number) => void;
  /** `openPlayer` (default true): also opens Now Playing. */
  playNextStory: (openPlayer?: boolean) => void;
  playPreviousStory: (openPlayer?: boolean) => void;
  /** Global narrator for every story ('' = System Voice), persisted across restarts. */
  defaultNarratorId: string;
  defaultNarrator: Voice | undefined;
  /** The narrator actually heard; undefined = System Voice (also when the default fell back). */
  playingNarrator: Voice | undefined;
  setDefaultVoice: (voiceId: string) => void;
  addVoice: (name: string, languages: string[], audioUri?: string) => Promise<void>;
  deleteVoice: (voiceId: string) => Promise<void>;
  toggleFavorite: (storyId: string) => void;
  /** Removes the story for good (built-in ones too); stops it first if it is playing. */
  deleteStory: (storyId: string) => void;
  /** Now Playing picker: makes the voice the default and replays the current story in it. */
  selectNarrator: (voiceId: string) => void;
  narratorPickerStoryId: string | null;
  /** Why lists are offline: 'noNetwork' (no Wi-Fi / data) or 'serverDown' (the network works, the
   * server doesn't answer); 'online' otherwise. */
  connection: ConnectionState;
  openNarratorPicker: (storyId: string) => void;
  /** Where Sleep timer's back goes: Now Playing when opened from its â‹® menu, else Profile. */
  sleepTimerReturn: RootScreen;
  /** Where Login activity's back goes: Privacy when opened from there, else Security. */
  loginActivityReturn: RootScreen;
  /** Where these pages' back goes (← and Android Back): the page they were opened from. */
  backTargets: BackTargets;
  createNewStory: (input: CreateStoryInput) => Promise<void>;
};

export type VoicesStatus = 'loading' | 'ready' | 'offline';
export type ConnectionState = 'online' | 'noNetwork' | 'serverDown';

const AppContext = createContext<AppContextType | undefined>(undefined);

const VOICE_POLL_MS = 2000;
const RECONNECT_POLL_MS = 5000;
// While there's no network: how often it is asked whether it's back.
const NETWORK_CHECK_MS = 2000;
// After the network came back: a failed request in this time doesn't say "No network connection".
// Longer than one whole check (ask ≤5 s, wait 3 s, ask again ≤5 s) and the first 10 s background
// check: at 6 s it ran out before their answer, and a slow answer right after reconnecting
// flashed red again after "Back online".
const BACK_ONLINE_GRACE_MS = 20000;
// Without the network library: while online, how often the internet is checked in the background.
const NETWORK_WATCH_MS = 10000;
// A failed server request with no internet answer: asked once more after this; only a second
// failure means "No network connection" (one slow answer never shows red).
const NETWORK_RECHECK_MS = 3000;
// Already "Server not connected": the 5 s list retries ask the internet at most this often.
const SERVER_DOWN_CHECK_MS = 30000;
// Server back after being offline: the loader shows this long before the lists appear.
const RECONNECT_LOADING_MS = 2000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Each account's narrator on this phone ('' = System Voice), so switching accounts brings each
// user's own choice back. The server can't keep "System Voice", only a default voice.
const NARRATOR_BY_USER_KEY = '@suno_default_narrator_by_user';

const readNarratorChoices = async (): Promise<Record<string, string>> => {
  try {
    const value = await AsyncStorage.getItem(NARRATOR_BY_USER_KEY);
    const parsed: unknown = value ? JSON.parse(value) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
};

const rememberNarratorChoice = async (userId: number, voiceId: string) => {
  const choices = await readNarratorChoices();
  choices[String(userId)] = voiceId;
  await AsyncStorage.setItem(NARRATOR_BY_USER_KEY, JSON.stringify(choices)).catch(() => undefined);
};

/** Saved changes minus play / pause time: older builds stored it, and a restart starts from 0. */
const withoutProgress = (changes?: Partial<Story>): Partial<Story> => {
  if (!changes) return {};
  const { progress: _progress, progressDuration: _progressDuration, ...rest } = changes;
  return rest;
};

/** Pages opened from more than one place, and where their back goes. */
export type BackTargets = {
  /** Profile or About. */
  Privacy: RootScreen;
  /** Privacy (Manage recordings), else Home. The narrator picker goes to Now Playing instead. */
  Voices: RootScreen;
  /** Privacy (Delete my data), else My account. */
  AccountManagement: RootScreen;
};

const DEFAULT_BACK_TARGETS: BackTargets = { Privacy: 'Profile', Voices: 'Home', AccountManagement: 'Account' };

/** Where `screen`'s back should go when it is opened from `from`. Null: coming back to it from a
 * page under it (Add voice, Login activity, Deactivate / Delete…), so the earlier one stays. */
const backTargetFor = (screen: keyof BackTargets, from: RootScreen): RootScreen | null => {
  switch (screen) {
    case 'Privacy':
      return from === 'About' || from === 'Profile' ? from : null;
    case 'Voices':
      if (from === 'AddVoice') return null;
      return from === 'Privacy' ? 'Privacy' : 'Home';
    case 'AccountManagement':
      if (from === 'DeactivateAccount' || from === 'DeleteAccount') return null;
      return from === 'Privacy' ? 'Privacy' : 'Account';
  }
};

// The 5 tabs share '/' (a swipe slides between them, see TabPager): a tab change only changes
// currentScreen, no route change.
const screenRoutes: Record<RootScreen, string> = {
  Home: '/',
  Search: '/',
  Voices: '/',
  Create: '/',
  Profile: '/',
  NowPlaying: '/Screen/NowPlay',
  AddVoice: '/Screen/AddVoicePage',
  Favorites: '/Screen/FavoritesPage',
  Recent: '/Screen/RecentPage',
  Albums: '/Screen/AlbumsPage',
  SleepTimer: '/Screen/SleepTimerPage',
  Appearance: '/Screen/AppearancePage',
  GenerationLoader: '/',
  Login: '/Screen/LoginPage',
  Signup: '/Screen/SignupPage',
  VerifyOtp: '/Screen/VerifyOtpPage',
  ForgotPassword: '/Screen/ForgotPasswordPage',
  VerifyResetCode: '/Screen/VerifyResetCodePage',
  ResetPassword: '/Screen/ResetPasswordPage',
  Account: '/Screen/AccountPage',
  AccountEdit: '/Screen/AccountEditPage',
  Security: '/Screen/SecurityPage',
  ChangePassword: '/Screen/ChangePasswordPage',
  LoginActivity: '/Screen/LoginActivityPage',
  Notifications: '/Screen/NotificationsPage',
  AccountManagement: '/Screen/AccountManagementPage',
  DeactivateAccount: '/Screen/DeactivateAccountPage',
  DeleteAccount: '/Screen/DeleteAccountPage',
  Privacy: '/Screen/PrivacyPage',
  About: '/Screen/AboutPage',
  Help: '/Screen/HelpPage',
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentScreen, setCurrentScreenState] = useState<RootScreen>('Home');
  // Only the server's real voices: no demo voices, also not while loading or offline.
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voicesStatus, setVoicesStatus] = useState<VoicesStatus>('loading');
  // Voices belong to the logged-in account (X-Device-Id is `user-<id>`): another account's list
  // must never show, also not a reply that was on its way during the switch.
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  // Bumped on every account change; a voice list asked for under an older value is dropped.
  const voicesOwnerRef = useRef(0);
  // Set on an account change: once that account's list is in, its narrator is chosen.
  const adoptNarratorForRef = useRef<number | null>(null);
  // The owner value of the last voice list that arrived.
  const [loadedOwner, setLoadedOwner] = useState(0);
  // No demo stories and no stories saved on this device: the server's stories only.
  const [stories, setStories] = useState<Story[]>([]);
  // 'loading' until the first server reply, so Home doesn't say "No stories yet" while it waits.
  const [storiesStatus, setStoriesStatus] = useState<VoicesStatus>('loading');
  const [lastPlayedStoryId, setLastPlayedStoryId] = useState<string | null>(null);
  // The server has no child profile: the child of the newest created story (stories are newest first).
  const childStory = stories.find((story) => story.childName);
  const child: Child = {
    id: 'child',
    name: childStory?.childName ?? '',
    avatar: 'ðŸ§’',
    age: childStory?.age,
  };
  const [narratorPickerStoryId, setNarratorPickerStoryId] = useState<string | null>(null);
  // Story fields changed in memory, so the startup load doesn't overwrite them with older saved values.
  const touchedFieldsRef = useRef(new Map<string, Set<keyof Story>>());
  const markTouched = (storyId: string, fields: (keyof Story)[]) => {
    const touched = touchedFieldsRef.current.get(storyId) ?? new Set<keyof Story>();
    fields.forEach((field) => touched.add(field));
    touchedFieldsRef.current.set(storyId, touched);
  };
  /** Fields changed in memory since launch, taken from the in-memory copy of the story. */
  const localEdits = (live?: Story): Partial<Story> => {
    const fields = live && touchedFieldsRef.current.get(live.id);
    if (!live || !fields) return {};
    return Object.fromEntries([...fields].map((field) => [field, live[field]]));
  };

  const pathname = usePathname();
  const targetRouteRef = useRef(pathname);

  useEffect(() => {
    targetRouteRef.current = pathname;
  }, [pathname]);

  const [sleepTimerReturn, setSleepTimerReturn] = useState<RootScreen>('Profile');
  const [loginActivityReturn, setLoginActivityReturn] = useState<RootScreen>('Security');
  const [backTargets, setBackTargets] = useState<BackTargets>(DEFAULT_BACK_TARGETS);

  const navigateToScreen = (screen: RootScreen) => {
    if (screen !== 'Voices' && screen !== 'AddVoice') {
      setNarratorPickerStoryId(null);
    }
    // Sleep timer goes back where it was opened from: Now Playing's â‹® menu, or Profile.
    if (screen === 'SleepTimer' && currentScreen !== 'SleepTimer') {
      setSleepTimerReturn(currentScreen === 'NowPlaying' ? 'NowPlaying' : 'Profile');
    }
    // Login activity goes back where it was opened from: Privacy, or Security.
    if (screen === 'LoginActivity' && currentScreen !== 'LoginActivity') {
      setLoginActivityReturn(currentScreen === 'Privacy' ? 'Privacy' : 'Security');
    }
    // Privacy, Voices and Account management go back where they were opened from.
    if (screen in DEFAULT_BACK_TARGETS && screen !== currentScreen) {
      const page = screen as keyof BackTargets;
      const target = backTargetFor(page, currentScreen);
      if (target && backTargets[page] !== target) setBackTargets((targets) => ({ ...targets, [page]: target }));
    }
    setCurrentScreenState(screen);
    const route = screenRoutes[screen];
    // Ignore repeated presses for the route we're already on (or already navigating to).
    if (targetRouteRef.current === route) return;
    targetRouteRef.current = route;
    router.replace(route as never);
  };

  const openNarratorPicker = (storyId: string) => {
    setNarratorPickerStoryId(storyId);
    navigateToScreen('Voices');
  };

  const [activeAlbum, setActiveAlbum] = useState<StoryLanguage | null>(null);
  const [activeMood, setActiveMood] = useState<Category | null>(null);
  const albumStories = activeAlbum
    ? stories.filter((story) => storyLanguage(story) === activeAlbum)
    : stories;
  // The player's playlist: next / previous / auto-next and the next-story prefetch walk this list.
  const queue = activeMood
    ? albumStories.filter((story) => story.category === activeMood)
    : albumStories;

  useEffect(() => {
    // Its last story was deleted: back to all stories.
    if (activeAlbum && albumStories.length === 0) setActiveAlbum(null);
  }, [activeAlbum, albumStories.length]);

  useEffect(() => {
    // The mood's last story (in this album) was deleted: back to every mood.
    if (activeMood && queue.length === 0) setActiveMood(null);
  }, [activeMood, queue.length]);

  const {
    activeStory,
    setActiveStory,
    isPlaying,
    isPreparingAudio,
    playStory,
    togglePlayPause,
    pausePlayback,
    closeStory,
    seekTo,
    skipTime,
    playNextStory,
    playPreviousStory,
    defaultNarratorId,
    setDefaultNarrator,
    playingNarrator,
    playbackSpeed,
    setPlaybackSpeed,
    sleepMode,
    saveSleepMode,
    isRepeat,
    toggleRepeat,
    isShuffle,
    toggleShuffle,
    shuffleOrder,
  } = useStoryPlayer({
    stories: queue,
    voices,
    currentScreen,
    setCurrentScreen: navigateToScreen,
    onClonedAudio: (storyId, audioUrl, duration, voiceId, language) => {
      const saved = {
        audioUri: audioUrl,
        duration,
        clonedVoiceId: voiceId,
        clonedLanguage: language,
      };
      // Progress is in memory only: a restart starts every story from 0.
      const updates = { ...saved, progress: 0 };
      // Another story's new audio starts over: its live progress too (store). The player's own
      // story (playing or paused) keeps its real position.
      if (store.getState().playback.storyId !== storyId) {
        store.dispatch(setStoryProgress({ id: storyId, progress: 0, progressDuration: duration }));
      }
      markTouched(storyId, Object.keys(updates) as (keyof Story)[]);
      void updateStory(storyId, saved);
      setStories((currentStories) =>
        currentStories.map((story) => (story.id === storyId ? { ...story, ...updates } : story))
      );
      setActiveStory((currentStory) =>
        currentStory?.id === storyId ? { ...currentStory, ...updates } : currentStory
      );
    },
    onSystemVoiceDuration: (storyId, systemVoiceDuration) => {
      markTouched(storyId, ['systemVoiceDuration']);
      void updateStory(storyId, { systemVoiceDuration });
      setStories((currentStories) =>
        currentStories.map((story) => (story.id === storyId ? { ...story, systemVoiceDuration } : story))
      );
      setActiveStory((currentStory) =>
        currentStory?.id === storyId ? { ...currentStory, systemVoiceDuration } : currentStory
      );
    },
  });

  // The server's list is the truth, even when empty. Offline keeps what is shown (nothing on the
  // first load) and tries again on app foreground, on opening Voices, and every few seconds.
  const refreshingVoicesRef = useRef(false);
  // Refs: the mount effect, the poll and AppState call refreshes made on an earlier render.
  const voicesStatusRef = useRef(voicesStatus);
  voicesStatusRef.current = voicesStatus;
  const storiesStatusRef = useRef(storiesStatus);
  storiesStatusRef.current = storiesStatus;

  // Why the server can't be reached, for the offline messages: no network at all ("No network
  // connection") or the network works but the server doesn't answer ("Server not connected").
  const [connection, setConnection] = useState<ConnectionState>('online');
  const connectionRef = useRef(connection);
  connectionRef.current = connection;
  // When the network last came back: just after it, the first requests (and the quick check) often
  // still fail while the phone finishes connecting; that must not flash "No network connection".
  const backOnlineAtRef = useRef(0);
  /** The network is back: "Back online" now (from "No network connection" only). */
  const markBackOnline = () => {
    backOnlineAtRef.current = Date.now();
    // The internet just answered: a server request failing in the next 30 s (the PC server out of
    // reach on mobile data) is the server, with no new internet check that could fail slowly.
    internetOkAtRef.current = Date.now();
    setConnection((current) => (current === 'noNetwork' ? 'online' : current));
  };
  /** A server request worked: clears "Server not connected" only. "No network connection" →
   * "Back online" follows the phone's own internet (the check below), never the server. */
  const markReached = () => {
    setConnection((current) => (current === 'serverDown' ? 'online' : current));
  };
  // One internet check sequence at a time, and when the internet last answered.
  const checkingNetworkRef = useRef(false);
  const internetOkAtRef = useRef(0);
  /** Asks the phone's internet (without the network library: Google's empty `generate_204`).
   * Answers → `onOk`. No answer → asked once more after 3 s; still none → "No network connection"
   * (one slow answer never shows red). One sequence at a time. */
  const checkNetwork = (onOk?: () => void) => {
    if (checkingNetworkRef.current) return;
    checkingNetworkRef.current = true;
    const ok = () => {
      internetOkAtRef.current = Date.now();
      onOk?.();
    };
    void (async () => {
      try {
        if (await hasInternet()) return ok();
        await wait(NETWORK_RECHECK_MS);
        if (await hasInternet()) return ok();
        // Just after the network came back, a failure is "still connecting".
        if (Date.now() - backOnlineAtRef.current < BACK_ONLINE_GRACE_MS) return;
        setConnection('noNetwork');
      } finally {
        checkingNetworkRef.current = false;
      }
    })();
  };
  /** A server request failed: the server ("Server not connected") or the phone's internet
   * ("No network connection")? The internet answered in the last 30 s (the background check, or
   * an earlier failure): it's the server, no new request. Else checkNetwork decides. */
  const noteServerFailed = () => {
    const current = connectionRef.current;
    // Red already up: the 2 s check below decides when it's back.
    if (current === 'noNetwork') return;
    const serverDown = () =>
      setConnection((latest) => (latest === 'noNetwork' ? latest : 'serverDown'));
    if (Date.now() - internetOkAtRef.current < SERVER_DOWN_CHECK_MS) return serverDown();
    checkNetwork(serverDown);
  };

  const refreshVoices = async () => {
    // Signed out: no account, so no voices to show.
    if (refreshingVoicesRef.current || userIdRef.current === null) return;
    refreshingVoicesRef.current = true;
    const wasOffline = voicesStatusRef.current === 'offline';
    const owner = voicesOwnerRef.current;
    try {
      const serverVoices = await fetchVoices();
      if (owner !== voicesOwnerRef.current) return;
      // Reached: "Back online" at once, not after the reconnect loader below.
      markReached();
      if (wasOffline) {
        setVoicesStatus('loading');
        await wait(RECONNECT_LOADING_MS);
        if (owner !== voicesOwnerRef.current) return;
      }
      setVoices(serverVoices);
      setVoicesStatus('ready');
      setLoadedOwner(owner);
      markReached();
    } catch {
      if (owner === voicesOwnerRef.current) {
        setVoicesStatus('offline');
        noteServerFailed();
      }
    } finally {
      if (owner === voicesOwnerRef.current) refreshingVoicesRef.current = false;
    }
  };

  // Another account logged in (or logged out): its own voices, never the last account's. The
  // session restored at launch is not a change: the narrator saved on this phone is already its.
  const voicesUserRef = useRef(userId);
  useEffect(() => {
    if (voicesUserRef.current === userId) return;
    voicesUserRef.current = userId;
    // The last account's story stops and its player card goes (switch, added account, log out):
    // it never goes on playing in the next account.
    closeStory();
    voicesOwnerRef.current += 1;
    refreshingVoicesRef.current = false;
    setVoices([]);
    setVoicesStatus('loading');
    // Stories too: favorites, deleted ones and cloned audio are each account's own (storyStorage
    // keeps them per account). A list still loading for the last account is stale and fetched again,
    // and its in-memory edits are not carried over. The last account's request (it may hang: no
    // timeout) no longer holds the busy flag, so this account's list is asked for at once.
    storiesOwnerRef.current += 1;
    refreshingStoriesRef.current = false;
    storiesVersionRef.current += 1;
    touchedFieldsRef.current.clear();
    store.dispatch(resetProgress());
    setStories([]);
    setStoriesStatus('loading');
    setLastPlayedStoryId(null);
    adoptNarratorForRef.current = userId;
    if (userId !== null) {
      void refreshVoices();
      // Not loaded while signed out (refreshStories skips it): now that someone is logged in.
      void refreshStories();
    }
  }, [userId]);

  // Created stories live on the server; favorite, progress and delete stay on this device, by id.
  // Offline keeps what is shown and tries again on app foreground and every few seconds.
  const refreshingStoriesRef = useRef(false);
  // Bumped when the user deletes or creates a story; a refresh that started before then is stale.
  const storiesVersionRef = useRef(0);
  // Bumped only on an account change (like voicesOwnerRef): a refresh from before it no longer
  // owns refreshingStoriesRef, and does nothing when it ends.
  const storiesOwnerRef = useRef(0);
  const refreshStories = async () => {
    // Signed out: nothing is shown, so the list is not asked for (it loads right after login).
    if (refreshingStoriesRef.current || userIdRef.current === null) return;
    refreshingStoriesRef.current = true;
    const owner = storiesOwnerRef.current;
    const wasOffline = storiesStatusRef.current === 'offline';
    const startVersion = storiesVersionRef.current;
    let stale = false;
    try {
      const [serverStories, deletedIds, changes] = await Promise.all([
        fetchStories(),
        getDeletedStoryIds(),
        getStoryChanges(),
      ]);
      // Reached: "Back online" at once, not after the reconnect loader below.
      markReached();
      if (wasOffline) {
        setStoriesStatus('loading');
        await wait(RECONNECT_LOADING_MS);
      }
      // The list changed while this refresh waited: its data would undo that change, so fetch again.
      if (storiesVersionRef.current !== startVersion) {
        stale = true;
        return;
      }
      const deleted = new Set(deletedIds);
      // Only the server's list, in its order: stories saved on this device are not shown.
      setStories((currentStories) => {
        const liveStories = new Map(currentStories.map((story) => [story.id, story]));
        return serverStories
          .filter((story) => !deleted.has(story.id))
          .map((story) => ({
            ...story,
            ...withoutProgress(changes[story.id]),
            ...localEdits(liveStories.get(story.id)),
            id: story.id,
          }));
      });
      setStoriesStatus('ready');
      markReached();
    } catch {
      // Asked for the last account (or before a delete / create): its failure says nothing
      // about the list shown now, so that list is fetched instead.
      if (storiesVersionRef.current !== startVersion) stale = true;
      else {
        setStoriesStatus('offline');
        noteServerFailed();
      }
    } finally {
      // From before an account change: the new account's refresh owns the flag now, and already
      // asked for its list (no extra load, no clearing its flag).
      if (owner === storiesOwnerRef.current) {
        refreshingStoriesRef.current = false;
        // Stale after a delete / create: nobody else asked again, so this one does.
        if (stale) void refreshStories();
      }
    }
  };

  useEffect(() => {
    void refreshVoices();
    void refreshStories();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshVoices();
        void refreshStories();
      }
    });
    // The network library (after a rebuild): Wi-Fi / data off → "No network connection" at once;
    // back on → the lists load again straight away (no waiting for the 5 s retry).
    const offNetwork = onNetworkChange((online, reason) => {
      if (!online) {
        // Just after "Back online", "connected but no internet" is Android still checking the
        // network that came back (mobile data often takes 5–10 s): no red then. A network really
        // without internet is caught after the grace by the next failed request's check
        // (noteServerFailed). Wi-Fi / data switched off: red at once, always.
        const justBack = Date.now() - backOnlineAtRef.current < BACK_ONLINE_GRACE_MS;
        if (reason === 'noInternet' && justBack) return;
        setConnection('noNetwork');
        return;
      }
      // The network is back: "Back online" at the same moment; the lists reload behind it.
      markBackOnline();
      void refreshVoices();
      void refreshStories();
    });
    return () => {
      subscription.remove();
      offNetwork();
    };
  }, []);

  // No network: every 2 s ask whether it's back (the network library tells at once after a
  // rebuild; this covers a build without it). Back → "Back online" now, then the lists reload.
  useEffect(() => {
    if (connection !== 'noNetwork') return;
    const interval = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      void hasInternet().then((online) => {
        if (!online) return;
        markBackOnline();
        void refreshVoices();
        void refreshStories();
      });
    }, NETWORK_CHECK_MS);
    return () => clearInterval(interval);
  }, [connection]);

  // Without the network library (a build before `npx expo run:android`) nothing reports Wi-Fi /
  // data going off while everything is loaded. So, while online and on screen, one check every
  // 10 s (one `generate_204` row in DevTools each; was every 3 s): no answer twice, 3 s apart →
  // "No network connection"; the 2 s check above then notices the return ("Back online").
  // With the library this is off: Android tells the app itself (onNetworkChange), no requests.
  useEffect(() => {
    if (hasNetworkEvents || connection === 'noNetwork' || userId === null) return;
    const interval = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      checkNetwork();
    }, NETWORK_WATCH_MS);
    return () => clearInterval(interval);
  }, [connection, userId]);

  // Server unreachable: keep trying, so the lists come back on their own once it is up again.
  const isOffline = voicesStatus === 'offline' || storiesStatus === 'offline';
  useEffect(() => {
    if (!isOffline) return;
    const interval = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      if (voicesStatus === 'offline') void refreshVoices();
      if (storiesStatus === 'offline') void refreshStories();
    }, RECONNECT_POLL_MS);
    return () => clearInterval(interval);
  }, [isOffline, voicesStatus, storiesStatus]);

  useEffect(() => {
    if (currentScreen === 'Voices') void refreshVoices();
  }, [currentScreen]);

  // A narrator is being cloned on the server: refresh until it is ready (or failed).
  const voicesPreparing = voices.some(
    (voice) => voice.state !== undefined && voice.state !== 'ready' && voice.state !== 'error',
  );
  useEffect(() => {
    if (!voicesPreparing) return;
    const interval = setInterval(() => {
      const owner = voicesOwnerRef.current;
      fetchVoices()
        .then((remote) => {
          if (owner === voicesOwnerRef.current) setVoices(remote);
        })
        .catch(() => undefined);
    }, VOICE_POLL_MS);
    return () => clearInterval(interval);
  }, [voicesPreparing]);

  useEffect(() => {
    if (!activeStory) return;
    setLastPlayedStoryId(activeStory.id);
    // Every story that starts (Home, Search, Albums, Next / Previousâ€¦) goes to Recently played.
    void addRecentPlay(activeStory.id);
  }, [activeStory?.id]);

  // Progress stays in memory only (resume within this session); a refresh / restart starts at 0.
  // It is kept per story in the Redux playback clock (store/slices/playbackSlice), not in `stories`, so
  // the story lists don't rebuild on every tick.

  const defaultNarrator = voices.find((voice) => voice.id === defaultNarratorId);

  const syncDefaultVoice = (voiceId: string) => {
    if (voiceId) void setDefaultVoiceOnServer(voiceId).catch(() => undefined);
    if (userId !== null) void rememberNarratorChoice(userId, voiceId);
    setVoices((prev) =>
      prev.map((voice) => ({ ...voice, isDefault: voice.id === voiceId }))
    );
  };

  // After an account change, once its voices are in: that account's narrator. Its last choice on
  // this phone (System Voice included), else its default voice on the server, else System Voice.
  // A narrator that is not one of this account's voices (left over, or deleted) is never kept.
  useEffect(() => {
    if (voicesStatus !== 'ready' || loadedOwner !== voicesOwnerRef.current) return;
    const adoptFor = adoptNarratorForRef.current;
    if (adoptFor !== null && adoptFor === userId) {
      adoptNarratorForRef.current = null;
      const owner = loadedOwner;
      void readNarratorChoices().then((choices) => {
        if (owner !== voicesOwnerRef.current) return;
        const saved = choices[String(adoptFor)];
        const choice =
          saved !== undefined && (saved === '' || voices.some((voice) => voice.id === saved))
            ? saved
            : (voices.find((voice) => voice.isDefault)?.id ?? '');
        setDefaultNarrator(choice, 'none');
      });
      return;
    }
    if (defaultNarratorId && !voices.some((voice) => voice.id === defaultNarratorId)) {
      setDefaultNarrator(voices.find((voice) => voice.isDefault)?.id ?? '', 'none');
    }
  }, [voices, voicesStatus, loadedOwner, defaultNarratorId, userId]);

  const setDefaultVoice = (voiceId: string) => {
    setDefaultNarrator(voiceId);
    syncDefaultVoice(voiceId);
  };

  const selectNarrator = (voiceId: string) => {
    setDefaultNarrator(voiceId, 'restart');
    syncDefaultVoice(voiceId);
  };

  const addVoice = async (name: string, languages: string[], audioUri?: string) => {
    if (!audioUri) throw new Error('Unable to save recording');
    // The account that recorded it: the server saves the voice for it (the header is taken when
    // the upload starts). Switched to another account meanwhile: not added to that one's list.
    const owner = voicesOwnerRef.current;
    const created = await uploadVoice(name.trim(), languages, audioUri);
    if (owner !== voicesOwnerRef.current) return;
    setVoices((prev) => [...prev.filter((voice) => voice.id !== created.id), created]);
  };

  const deleteVoice = async (voiceId: string) => {
    await deleteVoiceOnServer(voiceId);
    setVoices((prev) => prev.filter((item) => item.id !== voiceId));
    if (voiceId === defaultNarratorId) {
      setDefaultNarrator('');
      if (userId !== null) void rememberNarratorChoice(userId, '');
    }
  };

  const toggleFavorite = (storyId: string) =>{
    const story = stories.find((item) => item.id === storyId);
    if (!story) return;
    const newFavoriteStatus = !story.isFavorite;
    markTouched(storyId, ['isFavorite']);
    void updateStory(storyId, { isFavorite: newFavoriteStatus });
    setStories((prev) =>
      prev.map((item) => (item.id === storyId ? { ...item, isFavorite: newFavoriteStatus } : item))
    );
    setActiveStory((currentStory) =>
      currentStory?.id === storyId
        ? { ...currentStory, isFavorite: newFavoriteStatus }
        : currentStory
    );
  }
  
  const deleteStory = (storyId: string) => {
    if (activeStory?.id === storyId) {
      pausePlayback();
      setActiveStory(null);
    }
    storiesVersionRef.current += 1;
    setStories((prev) => prev.filter((item) => item.id !== storyId));
    setLastPlayedStoryId((id) => (id === storyId ? null : id));
    void markStoryDeleted(storyId);
  };

  const createNewStory = async (input: CreateStoryInput) => {
    const title = input.title.trim();
    const script = input.script.trim();
    if (!title) throw new Error('Story title is required');
    if (!script) throw new Error('Story text is required');

    // Saved on the server only: offline, the error message reaches the form's toast.
    const newStory = await createStoryOnServer({
      ...input,
      title,
      script,
      childName: input.childName.trim(),
    });

    storiesVersionRef.current += 1;
    // A refresh may already have brought this story in from the server: keep one copy.
    setStories((currentStories) => [
      newStory,
      ...currentStories.filter((story) => story.id !== newStory.id),
    ]);
    // The narrator picked in the form is an explicit choice: it becomes the global default.
    // 'none': playStory below starts the new story, so the old one must not restart first.
    if (input.narratorId !== defaultNarratorId) {
      setDefaultNarrator(input.narratorId, 'none');
      syncDefaultVoice(input.narratorId);
    }
    setActiveAlbum(null);
    setActiveMood(null);
    playStory(newStory, true);
  };

  const playInAllStories = (story: Story, autoPlay?: boolean) => {
    setActiveAlbum(null);
    setActiveMood(null);
    playStory(story, autoPlay);
  };

  const playInQueue = (story: Story) => playStory(story, true);

  const playInMood = (mood: Category | null, story: Story) => {
    setActiveAlbum(null);
    setActiveMood(mood);
    playStory(story, true);
  };

  // A story of another mood, started from an album or the widget, leaves the mood: the list being
  // played always holds the story playing.
  const keepMoodFor = (story: Story) => {
    if (activeMood && story.category !== activeMood) setActiveMood(null);
  };

  const playFromAlbum = (language: StoryLanguage, story: Story) => {
    setActiveAlbum(language);
    keepMoodFor(story);
    playStory(story, true);
  };

  const continueFromWidget = (story: Story, album: StoryLanguage | null, playing: boolean) => {
    setActiveAlbum(album);
    keepMoodFor(story);
    // Not opening Now Playing: the user opened Suno themselves, on whatever screen.
    playStory(story, playing, false);
  };

  return (
    <AppContext.Provider
      value={{
        currentScreen,
        setCurrentScreen: navigateToScreen,
        child,
        voices,
        voicesStatus,
        refreshVoices,
        storiesStatus,
        refreshStories,
        stories,
        activeStory,
        lastPlayedStoryId,
        isPlaying,
        isPreparingAudio,
        playbackSpeed,
        setPlaybackSpeed,
        sleepMode,
        saveSleepMode,
        isRepeat,
        toggleRepeat,
        isShuffle,
        toggleShuffle,
        shuffleOrder,
        playStory: playInAllStories,
        activeAlbum,
        playFromAlbum,
        activeMood,
        playInMood,
        playQueue: queue,
        playInQueue,
        continueFromWidget,
        togglePlayPause,
        pausePlayback,
        closePlayer: closeStory,
        seekTo,
        skipTime,
        playNextStory,
        playPreviousStory,
        defaultNarratorId,
        defaultNarrator,
        playingNarrator,
        setDefaultVoice,
        addVoice,
        deleteVoice,
        toggleFavorite,
        deleteStory,
        selectNarrator,
        narratorPickerStoryId,
        connection,
        sleepTimerReturn,
        loginActivityReturn,
        backTargets,
        openNarratorPicker,
        createNewStory,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within AppProvider');
  return context;
};
