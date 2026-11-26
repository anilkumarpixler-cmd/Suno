import { configureStore } from '@reduxjs/toolkit';
import { rootReducer } from './rootReducer';

/** App-wide Redux store. Also used outside React (player hooks' native callbacks, widget). */
export const store = configureStore({
  reducer: rootReducer,
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
