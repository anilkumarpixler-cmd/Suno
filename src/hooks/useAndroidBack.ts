import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';
import { showToast } from '../components/Common/Toast';
import { RootScreen } from '../Types';

/** A second Back on Home within this time closes the app. */
const EXIT_WINDOW_MS = 2000;

// Same screen as each page's own ← button. Every screen change is a router.replace, so without
// this the first hardware Back closed the app from any screen. Voices opened as the narrator
// picker goes back to Now Playing instead (see useAndroidBack).
const BACK_TARGET: Record<Exclude<RootScreen, 'Home' | 'Login'>, RootScreen> = {
  Signup: 'Login',
  VerifyOtp: 'Signup',
  // Signed in (opened from Change password): back there instead (see useAndroidBack).
  ForgotPassword: 'Login',
  VerifyResetCode: 'ForgotPassword',
  // Never back to Verify code once the code was verified: straight to Send code.
  ResetPassword: 'ForgotPassword',
  Account: 'Profile',
  AccountEdit: 'Account',
  Security: 'Profile',
  ChangePassword: 'Security',
  LoginActivity: 'Security',
  Notifications: 'Home',
  AccountManagement: 'Account',
  DeactivateAccount: 'AccountManagement',
  DeleteAccount: 'AccountManagement',
  Privacy: 'Profile',
  Search: 'Home',
  Voices: 'Home',
  Create: 'Home',
  GenerationLoader: 'Home',
  Profile: 'Home',
  NowPlaying: 'Home',
  AddVoice: 'Voices',
  Favorites: 'NowPlaying',
  Recent: 'NowPlaying',
  Albums: 'NowPlaying',
  SleepTimer: 'Profile',
  Appearance: 'Profile',
  About: 'Profile',
  Help: 'Profile',
};

/** Android hardware Back: other screens go to their parent; Home needs two presses to exit. */
export const useAndroidBack = (
  currentScreen: RootScreen,
  setCurrentScreen: (screen: RootScreen) => void,
  narratorPickerStoryId: string | null,
  /** Login opened from Profile to add another account: Back returns to Profile. */
  addingAccount = false,
  /** Sleep timer opened from Now Playing's ⋮ menu goes back there (else Profile). */
  sleepTimerReturn: RootScreen = 'Profile',
  /** Signed in: Forgot password was opened from Change password, so Back goes there. */
  signedIn = false,
  /** Login activity opened from Privacy goes back there (else Security). */
  loginActivityReturn: RootScreen = 'Security',
  /** Pages that go back where they were opened from (Privacy, Voices, Account management). */
  backTargets: Partial<Record<RootScreen, RootScreen>> = {},
) => {
  const backTargetsRef = useRef(backTargets);
  backTargetsRef.current = backTargets;
  const sleepReturnRef = useRef(sleepTimerReturn);
  sleepReturnRef.current = sleepTimerReturn;
  const loginActivityReturnRef = useRef(loginActivityReturn);
  loginActivityReturnRef.current = loginActivityReturn;
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;
  const lastPressRef = useRef(0);
  const addingAccountRef = useRef(addingAccount);
  addingAccountRef.current = addingAccount;
  // Refs: the context re-renders on every playback tick, the listener is added once.
  const screenRef = useRef(currentScreen);
  screenRef.current = currentScreen;
  const navigateRef = useRef(setCurrentScreen);
  navigateRef.current = setCurrentScreen;
  const pickerRef = useRef(Boolean(narratorPickerStoryId));
  pickerRef.current = Boolean(narratorPickerStoryId);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const screen = screenRef.current;
      // Adding an account: Login goes back to Profile (the current account stays logged in).
      if (screen === 'Login' && addingAccountRef.current) {
        navigateRef.current('Profile');
        return true;
      }
      // Login is the first screen when signed out: like Home, two presses close the app.
      if (screen !== 'Home' && screen !== 'Login') {
        const target =
          screen === 'Voices' && pickerRef.current
            ? 'NowPlaying'
            : screen === 'SleepTimer'
              ? sleepReturnRef.current
              : screen === 'LoginActivity'
                ? loginActivityReturnRef.current
                : screen === 'ForgotPassword' && signedInRef.current && !addingAccountRef.current
                ? 'ChangePassword'
                : (backTargetsRef.current[screen] ?? BACK_TARGET[screen]);
        navigateRef.current(target);
        return true;
      }
      const now = Date.now();
      // Second press in time: let Android close the app.
      if (now - lastPressRef.current < EXIT_WINDOW_MS) return false;
      lastPressRef.current = now;
      showToast('Press back again to exit', 'info', { durationMs: EXIT_WINDOW_MS });
      return true;
    });
    return () => subscription.remove();
  }, []);
};
