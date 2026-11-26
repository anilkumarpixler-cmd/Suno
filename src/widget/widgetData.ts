import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ThemeAccent } from '../Theme/Index';
import type { AppearanceMode } from '../Theme/ThemeProvider';
import type { StoryLanguage } from '../Types';

export type WidgetAlbum = { language: StoryLanguage; label: string; count: number };

/** The app's Appearance and theme color, so the widget looks like the app. */
export type WidgetTheme = { appearance: AppearanceMode; accent: ThemeAccent };

/** What the Player widget shows: a snapshot of the app's player, saved for its background task. */
export type PlayerWidgetData = {
  /** The story loaded in the player; null: none (nothing played yet, or another account). */
  story: { id: string; title: string; narrator: string; emoji: string } | null;
  isPlaying: boolean;
  isPreparing: boolean;
  /** Album being played (Next / Previous stay in it); null: all stories. */
  activeAlbum: StoryLanguage | null;
  albums: WidgetAlbum[];
  /** A player is on (the app's, or the widget's own). False: the widget shows the story paused;
   * a tap starts the widget's player (it never opens Suno). */
  live: boolean;
  /** Missing in data saved by older builds: purple, following the phone's light / dark mode. */
  theme?: WidgetTheme;
};

export const EMPTY_WIDGET_DATA: PlayerWidgetData = {
  story: null,
  isPlaying: false,
  isPreparing: false,
  activeAlbum: null,
  albums: [],
  live: false,
};

// The widget's background task has no access to the app's state: it reads this.
const WIDGET_STORAGE_KEY = '@suno_widget_player';

export const readWidgetData = async (): Promise<PlayerWidgetData> => {
  try {
    const value = await AsyncStorage.getItem(WIDGET_STORAGE_KEY);
    return value ? { ...EMPTY_WIDGET_DATA, ...(JSON.parse(value) as PlayerWidgetData) } : EMPTY_WIDGET_DATA;
  } catch {
    return EMPTY_WIDGET_DATA;
  }
};

export const saveWidgetData = async (data: PlayerWidgetData) => {
  try {
    await AsyncStorage.setItem(WIDGET_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // The widget keeps what it showed; the app works the same.
  }
};
