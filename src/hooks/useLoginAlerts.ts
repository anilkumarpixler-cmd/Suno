import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Common/Toast';
import { useAuth } from '@/Context/AuthContext';
import { AuthError, type ServerLogin } from '@/services/authApi';
import {
  answerServerLoginAlert,
  clearServerLoginAlerts,
  getActiveUserId,
  removeServerLoginAlerts,
  viewServerLoginAlerts,
} from '@/services/authSession';
import {
  dismissLoginAlertNotification,
  notifyLoginAlerts,
  onLoginAlertPush,
} from '@/services/loginAlertNotifier';
import {
  type AlertHistoryEntry,
  fetchLoginAlerts,
  removeOldLocalAlerts,
  toAlertLogin,
  toHistoryEntry,
} from '@/services/loginAlerts';

/**
 * Home → 🔔: logins of this account on OTHER phones not answered yet, newest first, kept on the
 * server (services/loginAlerts.ts), so every phone of the account shows the same. Checked when the
 * app opens, comes back to the front, when the screen shows, every minute and on a push. Offline the
 * last known alerts stay (this app run).
 * Also the history (Notifications): every answered / ended alert; it stays until the user removes it.
 */
const CHECK_WHILE_OPEN_MS = 60_000;

// The last known lists of each account, shared by every screen using this hook (Home, then
// Notifications): a screen opens with them at once instead of empty (it flickered: empty state,
// then rows, then cards).
type Cached = { alerts: ServerLogin[]; history: AlertHistoryEntry[]; viewed: number[] };
const cache = new Map<number, Cached>();

// The same list again (the minute's check found nothing new): kept as it is, so nothing redraws.
const same = <T,>(previous: T, next: T) => JSON.stringify(previous) === JSON.stringify(next);

const offlineText = (error: unknown) =>
  error instanceof AuthError && error.status === 0 ? 'No internet. Try again.' : 'Something went wrong. Please try again.';

export const useLoginAlerts = () => {
  const { user } = useAuth();
  const userId = user?.id;
  const cached = userId !== undefined ? cache.get(userId) : undefined;
  const [alerts, setAlerts] = useState<ServerLogin[]>(cached?.alerts ?? []);
  // Answered / ended alerts (the "new" ones show as `alerts`).
  const [history, setHistory] = useState<AlertHistoryEntry[]>(cached?.history ?? []);
  // Alerts already seen on Notifications: the 🔔 badge counts only the others.
  const [viewed, setViewed] = useState<number[]>(cached?.viewed ?? []);
  // The server answered at least once (this run): an empty list is real.
  const [loaded, setLoaded] = useState(Boolean(cached));
  // Which account the lists above belong to (they are swapped when the account changes).
  const ownerRef = useRef(userId);

  const refresh = useCallback(async () => {
    if (userId === undefined) {
      setAlerts([]);
      setHistory([]);
      setViewed([]);
      return;
    }
    try {
      const list = await fetchLoginAlerts();
      // Another account in use by now: this answer belongs to the old one.
      if (ownerRef.current !== userId || getActiveUserId() !== userId) return;
      const fresh = list.filter((alert) => alert.status === 'new');
      const nextAlerts = fresh.map(toAlertLogin);
      const nextHistory = list.filter((alert) => alert.status !== 'new').map(toHistoryEntry);
      const nextViewed = list.filter((alert) => alert.viewed).map((alert) => alert.loginId);
      // Seen list first, in the same update: the badge never flashes alerts already seen.
      setViewed((current) => (same(current, nextViewed) ? current : nextViewed));
      setAlerts((current) => (same(current, nextAlerts) ? current : nextAlerts));
      setHistory((current) => (same(current, nextHistory) ? current : nextHistory));
      setLoaded(true);
      // The same alerts as Android notifications (each once per phone, the server knows which).
      void notifyLoginAlerts(userId, fresh);
      void removeOldLocalAlerts();
    } catch {
      // Offline / server down: keep what was shown.
    }
  }, [userId]);

  // Kept for the next screen. Before the account effect below: right after a switch the lists
  // still belong to the old account and must not be saved under the new one.
  useEffect(() => {
    if (userId === undefined || ownerRef.current !== userId || !loaded) return;
    cache.set(userId, { alerts, history, viewed });
  }, [userId, alerts, history, viewed, loaded]);

  // Another account in use: its own last known lists at once; the server check runs from
  // useFocusEffect below.
  useEffect(() => {
    if (ownerRef.current === userId) return;
    ownerRef.current = userId;
    const next = userId !== undefined ? cache.get(userId) : undefined;
    setAlerts(next?.alerts ?? []);
    setHistory(next?.history ?? []);
    setViewed(next?.viewed ?? []);
    setLoaded(Boolean(next));
  }, [userId]);

  // Back to the front: check again; and every minute while Suno is in front, so a new login
  // shows (and notifies) soon, not only at the 15-minute background check.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, CHECK_WHILE_OPEN_MS);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [refresh]);

  // The server's new-login push came while Suno is open: the 🔔 shows it now, not at the next check.
  useEffect(
    () =>
      onLoginAlertPush((pushedUserId) => {
        if (pushedUserId === userId) void refresh();
      }),
    [userId, refresh],
  );

  // Each time the screen using it shows (Home, Notifications).
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  /** Answered here: off the bell and its notification off the bar, into the history at once. */
  const answered = (id: number, status: 'confirmed' | 'denied') => {
    const alert = alerts.find((item) => item.id === id);
    setAlerts((current) => current.filter((item) => item.id !== id));
    if (alert) {
      setHistory((current) =>
        [
          {
            loginId: alert.id,
            deviceName: alert.deviceName,
            location: alert.location,
            loggedInAt: alert.loggedInAt,
            status,
            answeredAt: Date.now(),
          },
          ...current.filter((entry) => entry.loginId !== id),
        ].sort((a, b) => b.loggedInAt - a.loggedInAt),
      );
    }
    if (userId !== undefined) dismissLoginAlertNotification(userId, id);
  };

  /** "Yes, it's me": shown at once; the server keeps it for every phone of the account. */
  const confirmMine = async (id: number) => {
    if (userId === undefined) return;
    answered(id, 'confirmed');
    try {
      await answerServerLoginAlert(id, 'confirmed');
    } catch (error) {
      // Not saved: the alert comes back from the server's list.
      showToast(offlineText(error), 'error');
      void refresh();
    }
  };

  /** "Not my device": that login is logged out on its phone. Throws (AuthError) when the server
   * can't be reached; the alert then stays. */
  const notMine = async (id: number) => {
    if (userId === undefined) return;
    await answerServerLoginAlert(id, 'denied');
    answered(id, 'denied');
  };

  /** Notifications: swipe a row away (on every phone of the account). */
  const removeHistory = async (ids: number[]) => {
    if (userId === undefined) return;
    setHistory((current) => current.filter((entry) => !ids.includes(entry.loginId)));
    try {
      await removeServerLoginAlerts(ids);
    } catch (error) {
      showToast(offlineText(error), 'error');
      void refresh();
    }
  };

  /** Notifications → Clear all (alerts still waiting for an answer stay). */
  const clearHistory = async () => {
    if (userId === undefined) return;
    setHistory([]);
    try {
      await clearServerLoginAlerts();
    } catch (error) {
      showToast(offlineText(error), 'error');
      void refresh();
    }
  };

  /** Notifications is open: every alert shown now counts as seen (the 🔔 badge clears). */
  const markViewed = useCallback(() => {
    if (userId === undefined) return;
    const ids = alerts.map((alert) => alert.id).filter((id) => !viewed.includes(id));
    if (ids.length === 0) return;
    setViewed((current) => [...ids.filter((id) => !current.includes(id)), ...current]);
    // Offline: seen here now; the next check after it's back brings the server's state.
    void viewServerLoginAlerts(ids).catch(() => undefined);
  }, [userId, alerts, viewed]);

  // The 🔔 badge: only alerts not seen yet (seen ones still wait for an answer).
  const count = alerts.filter((alert) => !viewed.includes(alert.id)).length;

  return {
    alerts,
    count,
    history,
    loaded,
    refresh,
    confirmMine,
    notMine,
    removeHistory,
    clearHistory,
    markViewed,
  };
};
