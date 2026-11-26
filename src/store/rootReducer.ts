import { combineReducers } from '@reduxjs/toolkit';
import { playbackReducer } from './slices/playbackSlice';

/** Every slice's reducer, under its key in the state (`state.playback`). */
export const rootReducer = combineReducers({
  playback: playbackReducer,
});
