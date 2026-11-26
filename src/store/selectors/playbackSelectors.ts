import { store, type RootState } from '../store';

export const selectCurrentTime = (state: RootState) => state.playback.currentTime;
export const selectDuration = (state: RootState) => state.playback.duration;

/** This session's live progress of a story; undefined: not played since launch. */
export const selectStoryProgress = (id: string) => (state: RootState) =>
  state.playback.progressByStory[id];

/** Where a story resumes: its live progress this session, else what the story carries. */
export const resumePositionOf = (story: { id: string; progress?: number }) =>
  store.getState().playback.progressByStory[story.id]?.progress ?? story.progress ?? 0;
