/**
 * Redux: import everything from here ('@/store').
 * - store.ts: the store (configureStore) and its types
 * - rootReducer.ts: every slice's reducer under its key
 * - slices/: state + reducers (createSlice)
 * - actions/: the slices' actions, sent with store.dispatch
 * - selectors/: reads of the state
 * - hooks.ts: typed useAppSelector / useAppDispatch
 */
export { store, type AppDispatch, type RootState } from './store';
export { useAppDispatch, useAppSelector } from './hooks';
export {
  resetProgress,
  setDuration,
  setStoryProgress,
  setTime,
  trackStory,
} from './actions/playbackActions';
export {
  resumePositionOf,
  selectCurrentTime,
  selectDuration,
  selectStoryProgress,
} from './selectors/playbackSelectors';
export type { PlaybackState, StoryProgress } from './slices/playbackSlice';
