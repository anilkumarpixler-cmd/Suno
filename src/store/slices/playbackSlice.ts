import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type StoryProgress = { progress: number; progressDuration: number };

/**
 * The playback clock: changes ~4×/s (narrator track) or on every word (System Voice). Kept out of
 * AppContext so only what shows it (Now Playing, the mini player, the Continue card) redraws on a
 * tick, never the story lists.
 */
export type PlaybackState = {
  currentTime: number;
  duration: number;
  /** The active story, while its progress is followed (a story is up and not preparing). */
  storyId: string | null;
  tracking: boolean;
  /** Live progress per story, this session only (a restart starts every story from 0). */
  progressByStory: Record<string, StoryProgress>;
};

const initialState: PlaybackState = {
  currentTime: 0,
  duration: 1,
  storyId: null,
  tracking: false,
  progressByStory: {},
};

/** State + reducers. Its actions: actions/playbackActions.ts; in the store: rootReducer.ts. */
export const playbackSlice = createSlice({
  name: 'playback',
  initialState,
  reducers: {
    /** `storyId`: the story this time belongs to (the player's storyRef). Progress is saved only
     * for the followed story, so a switch's first time never lands on the story before it. */
    setTime(state, action: PayloadAction<{ time: number; storyId: string | null }>) {
      const { time, storyId } = action.payload;
      state.currentTime = time;
      if (state.tracking && storyId && storyId === state.storyId) {
        state.progressByStory[storyId] = { progress: time, progressDuration: state.duration };
      }
    },
    setDuration(state, action: PayloadAction<number>) {
      state.duration = action.payload;
    },
    trackStory(state, action: PayloadAction<{ storyId: string | null; tracking: boolean }>) {
      state.storyId = action.payload.storyId;
      state.tracking = action.payload.tracking;
    },
    setStoryProgress(
      state,
      action: PayloadAction<{ id: string; progress: number; progressDuration?: number }>,
    ) {
      const { id, progress, progressDuration } = action.payload;
      state.progressByStory[id] = {
        progress,
        progressDuration: progressDuration ?? state.progressByStory[id]?.progressDuration ?? 0,
      };
    },
    resetProgress(state) {
      state.progressByStory = {};
    },
  },
});

export const playbackReducer = playbackSlice.reducer;
