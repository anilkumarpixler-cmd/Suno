import type { StoryLanguage } from '../Types';

/** What the home screen widget's buttons do (the app's own player actions). */
export type PlayerControls = {
  togglePlayPause: () => void;
  next: () => void;
  previous: () => void;
  skip: (seconds: number) => void;
  playAlbum: (language: StoryLanguage) => void;
};

// Set by the running app (usePlayerWidget). The widget's background task runs in the same JS
// runtime while Suno's process is alive, so it reaches the live player here; after Android
// stopped the process, a new runtime starts without the app and this stays null.
let controls: PlayerControls | null = null;

export const registerPlayerControls = (next: PlayerControls | null) => {
  controls = next;
};

export const playerControls = () => controls;
