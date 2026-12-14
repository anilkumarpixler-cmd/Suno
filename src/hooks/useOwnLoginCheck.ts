import { useEffect } from 'react';
import { AppState } from 'react-native';
import { checkOwnLogin } from '@/services/authSession';

// How often an open Suno asks whether this phone's login is still going.
const CHECK_EVERY_MS = 5_000;

/**
 * While signed in and Suno is in front, this phone checks its own login on the server every
 * 5 seconds and when it comes back to the front, so a logout from another phone (Login activity →
 * Log out, "Log out all other devices", "Not my device", a password change) shows the Login screen
 * within seconds, not when the access token runs out (up to 10 minutes). A login that just
 * happened is never taken as logged out (loginEnded). Nothing runs in the background.
 */
export const useOwnLoginCheck = (signedIn: boolean) => {
  useEffect(() => {
    if (!signedIn) return;
    // One check at a time: a slow answer never piles up requests.
    let running = false;
    const check = () => {
      if (running || AppState.currentState !== 'active') return;
      running = true;
      void checkOwnLogin().finally(() => {
        running = false;
      });
    };
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [signedIn]);
};
