export type Category =
  | 'All'
  | 'Bedtime'
  | 'Funny'
  | 'Magical'
  | 'Learning'
  | 'Animals'
  | 'Adventure';

export type StoryLanguage = 'Hindi' | 'English' | 'Hinglish';

export type CreateStoryInput = {
  title: string;
  script: string;
  language: StoryLanguage;
  category: Category;
  /** Story type label from the form, saved on the server as `story_type`. */
  storyType: string;
  age?: number;
  narratorId: string;
  childName: string;
};

export interface Child {
  id: string;
  name: string;
  avatar: string;
  age?: number;
}

/** Server-side narrator lifecycle; only `ready` narrators read stories in their own voice. */
export type VoiceState = 'cloning' | 'saving_profile' | 'loading_gpu' | 'ready' | 'error';

export interface Voice {
  id: string;
  name: string;
  languages: string[];
  status: 'Ready' | 'Processing' | 'Incomplete';
  /** Missing on local/mock voices: treated as ready. */
  state?: VoiceState;
  stateError?: string;
  isDefault: boolean;
  avatar: string;
  audioUri?: string;
}

export interface Story {
  id: string;
  title: string;
  description: string;
  category: Category;
  duration: number; // in seconds
  narratorId: string;
  artwork: string; // emoji shown in the app UI
  artworkUrl?: string; // image URL for the lock screen / notification card (app icon if absent)
  audioUri?: string;
  clonedVoiceId?: string;
  clonedLanguage?: string;
  /** Android: length of the System Voice file, the timeline its progress is saved on. */
  systemVoiceDuration?: number;
  progress: number; // in seconds
  /** Length of the voice that was playing when `progress` was saved (its timeline). */
  progressDuration?: number;
  isFavorite?: boolean;
  script: string;
  language?: StoryLanguage;
  /** From Create Story; missing on built-in and older stories (Search falls back to the title). */
  childName?: string;
  /** Child's age from Create Story (server stories only). */
  age?: number;
}

export interface PlayerState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  currentStory: Story | null;
}

export type RootScreen =
  | 'Home'
  | 'Search'
  | 'Voices'
  | 'Create'
  | 'Profile'
  | 'NowPlaying'
  | 'AddVoice'
  | 'Favorites'
  | 'Recent'
  | 'Albums'
  | 'SleepTimer'
  | 'Appearance'
  | 'GenerationLoader'
  | 'Login'
  | 'Signup'
  | 'VerifyOtp'
  | 'ForgotPassword'
  | 'VerifyResetCode'
  | 'ResetPassword'
  | 'Account'
  | 'AccountEdit'
  | 'Security'
  | 'ChangePassword'
  | 'LoginActivity'
  | 'Notifications'
  | 'AccountManagement'
  | 'DeactivateAccount'
  | 'DeleteAccount'
  | 'Privacy'
  | 'About'
  | 'Help';