import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Provider as ReduxProvider } from 'react-redux';
import { store } from '@/store';
import { AppProvider, useApp } from '@/Context/AppContext';
import { AuthProvider, useAuth } from '@/Context/AuthContext';
import {
  listenLoginAlertTaps,
  registerLoginAlertsTask,
  registerPushToken,
} from '@/services/loginAlertNotifier';
import { askLocationAfterLogin } from '@/services/loginLocation';
import { requestAlertHighlight } from '@/services/alertHighlight';
import { WelcomeSplash } from '@/components/Auth/WelcomeSplash';
import { BottomNavigation, bottomNavigationHeight } from '@/components/Common/BottomNavigation';
import { MiniPlayerBar } from '@/components/Common/MiniPlayerBar';
import { NETWORK_BANNER_HEIGHT, NetworkBanner } from '@/components/Common/NetworkBanner';
import { setBottomToastOffset, Toast } from '@/components/Common/Toast';
import { ThemeProvider, useAppTheme } from '@/Theme/ThemeProvider';
import { useAndroidBack } from '@/hooks/useAndroidBack';
import { BOTTOM_GAP, ContentBottomSpaceContext } from '@/hooks/useContentBottomSpace';
import { usePlayerWidget } from '@/hooks/usePlayerWidget';
import { useNotificationPermission } from '@/hooks/useNotificationPermission';
import { useOwnLoginCheck } from '@/hooks/useOwnLoginCheck';
import { ConfirmModal } from '@/modal/confirmModal';
import { RootScreen } from '@/Types';

void SplashScreen.preventAutoHideAsync();

const tabRoutes: Record<string, RootScreen> = {
  '/': 'Home',
  '/Screen/SearchPage': 'Search',
  '/Screen/VoicePage': 'Voices',
  '/Screen/CreateStoryPage': 'Create',
  '/Screen/ProfilePage': 'Profile',
};

const tabScreens = new Set<RootScreen>(Object.values(tabRoutes));

const authRoutes = ['/Screen/LoginPage', '/Screen/SignupPage', '/Screen/VerifyOtpPage'];
// Forgot password: signed out from Login, or signed in from Change password (then not sent Home).
const passwordResetRoutes = [
  '/Screen/ForgotPasswordPage',
  '/Screen/VerifyResetCodePage',
  '/Screen/ResetPasswordPage',
];

function AppNavigator() {
  const pathname = usePathname();
  const {
    currentScreen,
    setCurrentScreen,
    narratorPickerStoryId,
    sleepTimerReturn,
    loginActivityReturn,
    backTargets,
  } = useApp();
  const { status, user, welcomeName, clearWelcome, addingAccount, cancelAddAccount } = useAuth();
  const onAuthPage = authRoutes.includes(pathname) || passwordResetRoutes.includes(pathname);
  // Signed in on Login / Signup: only while another account is being added from Profile.
  const signedInOnAuthPage =
    status === 'signedIn' && authRoutes.includes(pathname) && !addingAccount;
  // On the wrong side of sign-in for a moment: the app starts on Home, and the move to Login (or to
  // Home after logging in) happens after the first frame.
  const redirecting = (status === 'signedOut' && !onAuthPage) || signedInOnAuthPage;

  // Signed out: only Login / Signup. Signed in: never left on them (unless adding an account).
  useEffect(() => {
    if (status === 'signedOut' && !onAuthPage) setCurrentScreen('Login');
    if (signedInOnAuthPage) setCurrentScreen('Home');
  }, [status, onAuthPage, signedInOnAuthPage]);

  // Leaving Login / Signup without logging in (Back to profile, hardware Back) ends adding an
  // account; the current one stays as it was.
  const wasOnAuthPageRef = useRef(onAuthPage);
  useEffect(() => {
    if (addingAccount && wasOnAuthPageRef.current && !onAuthPage) cancelAddAccount();
    wasOnAuthPageRef.current = onAuthPage;
  }, [onAuthPage, addingAccount]);
  const { scheme, colors } = useAppTheme();
  // Asked after login (on Home), never over the Login / Signup pages or the welcome splash.
  const signedInView = status === 'signedIn' && !redirecting && !welcomeName && !onAuthPage;
  const notification = useNotificationPermission(signedInView);
  // Right after a login: Android's location question (Allow / Deny) for Login activity's city,
  // once the notification question is over (never two dialogs at once) and its Settings pop-up
  // isn't up.
  useEffect(() => {
    if (signedInView && notification.settled && !notification.prompt) void askLocationAfterLogin();
  }, [signedInView, notification.settled, notification.prompt]);
  // Login alerts as Android notifications: Android checks about every 15 minutes, also with Suno
  // closed; a tap on one opens Notifications.
  const signedIn = status === 'signedIn';
  // Logged out from another phone (Login activity → Log out, "Log out all other devices", "Not my
  // device", a password change): the Login screen shows within about 5 seconds while Suno is
  // open, or as soon as it opens.
  useOwnLoginCheck(signedIn);
  useEffect(() => {
    if (!signedIn) return;
    void registerLoginAlertsTask();
    // The tapped login is highlighted on Notifications (phone name, time and city).
    return listenLoginAlertTaps((loginId) => {
      if (loginId !== null) requestAlertHighlight(loginId);
      setCurrentScreen('Notifications');
    });
  }, [signedIn]);
  // Instant login alerts (server push): this phone's push token for the account in use, once the
  // notification question is over; again for another account after a switch, and when Suno comes
  // back to the front (notifications may have been turned on in Settings).
  const userId = user?.id;
  useEffect(() => {
    if (!signedInView || !notification.settled || userId === undefined) return;
    void registerPushToken(userId);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void registerPushToken(userId);
    });
    return () => subscription.remove();
  }, [signedInView, notification.settled, userId]);
  useAndroidBack(
    currentScreen,
    setCurrentScreen,
    narratorPickerStoryId,
    addingAccount,
    sleepTimerReturn,
    status === 'signedIn',
    loginActivityReturn,
    backTargets,
  );
  // Android home screen Player widget (see src/widget).
  usePlayerWidget();
  // The tab lights up on the tap itself (currentScreen changes at once), not after the new page is
  // built (pathname changes then), so a press never looks ignored.
  const activeScreen = tabScreens.has(currentScreen)
    ? currentScreen
    : tabRoutes[pathname] ?? currentScreen;
  // A press on the tab bar: the new tab swaps in at once (a fade only started once the page was
  // built, so it felt stuck). Set in the same update as the screen change, cleared once it's on.
  // Other ways onto a tab (Back from a settings page, Now Playing) keep their fade.
  const [tabSwitch, setTabSwitch] = useState(false);
  useEffect(() => {
    setTabSwitch(false);
  }, [pathname]);
  const selectTab = (screen: RootScreen) => {
    // The tab already shown: nothing changes (and the flag would never be cleared).
    if (tabRoutes[pathname] === screen) return;
    setTabSwitch(true);
    setCurrentScreen(screen);
  };
  const tabOptions = { animation: tabSwitch ? ('none' as const) : ('fade' as const) };
  // My account ↔ Edit profile: both have the same purple top, and a fade washed it pale (the page
  // background showed through both halfway). True only during that change: currentScreen changes
  // on the tap, the pathname once the new page shows. Every other way in keeps its fade.
  const accountSwap =
    (currentScreen === 'AccountEdit' && pathname === '/Screen/AccountPage') ||
    (currentScreen === 'Account' && pathname === '/Screen/AccountEditPage');
  const accountOptions = { animation: accountSwap ? ('none' as const) : ('fade' as const) };
  const showBottomNavigation =
    status === 'signedIn' && !redirecting && pathname in tabRoutes && pathname !== '/create';
  const insets = useSafeAreaInsets();
  // Only on the tab screens and the recording page (Add Voice); not on Now Playing or the
  // settings sub-screens (Favorites, Sleep timer, Appearance).
  const showMiniPlayer =
    showBottomNavigation || (status === 'signedIn' && pathname === '/Screen/AddVoicePage');
  // Measured: 0 while no story is active (the bar renders nothing).
  const [miniPlayerHeight, setMiniPlayerHeight] = useState(0);

  // Bottom toasts sit just above the mini player, else above the tab bar / the phone's nav bar.
  const bottomBase = showBottomNavigation ? bottomNavigationHeight(insets.bottom) : insets.bottom;
  const toastOffset = bottomBase + (showMiniPlayer ? miniPlayerHeight : 0) + 8;
  // Pages end their content this far up, so the floating mini player never covers the last item.
  const contentBottomSpace =
    showMiniPlayer && miniPlayerHeight > 0 ? miniPlayerHeight + BOTTOM_GAP : BOTTOM_GAP;
  // The "No network connection" bar sits where toasts go; while it's up, toasts go just above it.
  const [networkBarShown, setNetworkBarShown] = useState(false);
  useEffect(() => {
    setBottomToastOffset(toastOffset + (networkBarShown ? NETWORK_BANNER_HEIGHT : 0));
  }, [toastOffset, networkBarShown]);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.background);
  }, [colors.background]);

  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <View style={styles.screenArea}>
        <ContentBottomSpaceContext.Provider value={contentBottomSpace}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            animation: 'fade',
            animationDuration: 200,
          }}>
          {/* The 5 tab pages: no fade when picked on the tab bar (see tabSwitch). */}
          <Stack.Screen name="index" options={tabOptions} />
          <Stack.Screen name="Screen/SearchPage" options={tabOptions} />
          <Stack.Screen name="Screen/VoicePage" options={tabOptions} />
          <Stack.Screen name="Screen/CreateStoryPage" options={tabOptions} />
          {/* Back from Add account (Login): an instant swap like the way in, not a fade over the
              Login gradient while the tab bar pops in. Still set on the way back; cleared on Profile. */}
          <Stack.Screen
            name="Screen/ProfilePage"
            options={{ animation: addingAccount || tabSwitch ? 'none' : 'fade' }}
          />
          <Stack.Screen name="Screen/NowPlay" />
          <Stack.Screen name="Screen/AddVoicePage" />
          <Stack.Screen name="Screen/FavoritesPage" />
          <Stack.Screen name="Screen/RecentPage" />
          <Stack.Screen name="Screen/AlbumsPage" />
          <Stack.Screen name="Screen/SleepTimerPage" />
          <Stack.Screen name="Screen/AppearancePage" />
          <Stack.Screen name="Screen/AccountPage" options={accountOptions} />
          <Stack.Screen name="Screen/AccountEditPage" options={accountOptions} />
          <Stack.Screen name="Screen/SecurityPage" />
          <Stack.Screen name="Screen/ChangePasswordPage" />
          <Stack.Screen name="Screen/LoginActivityPage" />
          <Stack.Screen name="Screen/NotificationsPage" />
          <Stack.Screen name="Screen/AccountManagementPage" />
          <Stack.Screen name="Screen/DeactivateAccountPage" />
          <Stack.Screen name="Screen/DeleteAccountPage" />
          <Stack.Screen name="Screen/PrivacyPage" />
          <Stack.Screen name="Screen/AboutPage" />
          <Stack.Screen name="Screen/HelpPage" />
          {/* Widget link with Suno closed: plays the story or album, then Now Playing at once. */}
          <Stack.Screen name="play" options={{ animation: 'none' }} />
          {/* No screen transition: the page being left would show through it. The pages animate
              in by themselves. */}
          <Stack.Screen name="Screen/LoginPage" options={{ animation: 'none' }} />
          <Stack.Screen name="Screen/SignupPage" options={{ animation: 'none' }} />
          <Stack.Screen name="Screen/VerifyOtpPage" options={{ animation: 'none' }} />
          <Stack.Screen name="Screen/ForgotPasswordPage" options={{ animation: 'none' }} />
          <Stack.Screen name="Screen/VerifyResetCodePage" options={{ animation: 'none' }} />
          <Stack.Screen name="Screen/ResetPasswordPage" options={{ animation: 'none' }} />
        </Stack>
        </ContentBottomSpaceContext.Provider>
        {/* Hides the page being left (Home and its stories while signed out) until the new one is on. */}
        {redirecting && (
          // Also takes the taps, so nothing on the hidden page can be pressed.
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} />
        )}
        {/* Floats over the screen: the content shows around the rounded card. Above the tab bar
            on tab screens; elsewhere above the phone's nav bar. */}
        {showMiniPlayer && (
          <View
            style={[styles.miniPlayer, !showBottomNavigation && { bottom: insets.bottom }]}
            onLayout={(event) => setMiniPlayerHeight(Math.round(event.nativeEvent.layout.height))}>
            <MiniPlayerBar />
          </View>
        )}
      </View>
      {showBottomNavigation && (
        <BottomNavigation activeScreen={activeScreen} onSelectTab={selectTab} />
      )}
      {/* Right after a login / signup: app icon + "Welcome, <name>", then it fades into Home.
          Covers Home, the tab bar and the mini player. Not shown for a saved login. */}
      {status === 'signedIn' && welcomeName ? (
        <WelcomeSplash name={welcomeName} onDone={clearWelcome} />
      ) : null}
      {/* At the bottom of every page while there's no network (not on Login / the splash). */}
      {/* Flush on the tab bar / mini player (toastOffset has an 8 px gap for floating toasts). */}
      {signedInView ? <NetworkBanner bottom={toastOffset - 8} onShownChange={setNetworkBarShown} /> : null}
      <Toast />
      {/* After a permanent deny only; themed (light / dark). The permission dialog itself is Android's. */}
      <ConfirmModal
        visible={signedInView && notification.prompt === 'settings'}
        title="Notifications are off"
        message="To see story controls on the lock screen and notification panel, turn on notifications in Settings."
        cancelLabel="Not now"
        confirmLabel="Open Settings"
        confirmVariant="primary"
        onCancel={notification.dismiss}
        onConfirm={notification.openSettings}
      />
    </>
  );
}

const styles = StyleSheet.create({
  screenArea: { flex: 1 },
  miniPlayer: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});

/** Until the saved login is read, only the background shows (no flash of Home or Login). */
function SessionGate({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { colors } = useAppTheme();
  if (status === 'loading') return <View style={[styles.screenArea, { backgroundColor: colors.background }]} />;
  return <>{children}</>;
}

export default function AppLayout() {
  return (
    // Gesture Handler's root: swipe gestures on pages (Recently played's swipe to remove).
    <GestureHandlerRootView style={styles.screenArea}>
    {/* Redux (src/store): the playback clock, read only where it is shown. */}
    <ReduxProvider store={store}>
      <ThemeProvider>
        <AuthProvider>
          <SessionGate>
            <AppProvider>
              <AppNavigator />
            </AppProvider>
          </SessionGate>
        </AuthProvider>
      </ThemeProvider>
    </ReduxProvider>
    </GestureHandlerRootView>
  );
}
