import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/Context/AuthContext';
import type { ServerLogin } from '@/services/authApi';
import { getServerLoginHistory, logoutServerLogins } from '@/services/authSession';
import { dismissLoginAlertNotification, notifyLoginAlerts } from '@/services/loginAlertNotifier';
import {
  type AlertHistoryEntry,
  clearAlertHistory,
  endMissingAlerts,
  getAlertHistory,
  getAlertState,
  getViewedAlerts,
  isNewLoginAlert,
  markAlertsSeen,
  markAlertsViewed,
  recordAlerts,
  removeAlertHistory,
  setAlertStatus,
} from '@/storage/loginAlerts';

/**
 * Home → 🔔: logins of this account on OTHER phones that are still going and not answered yet,
 * newest first (from the server's login history; checked when the app opens, comes back to the
 * front and when the screen shows; not push). Offline the last known alerts stay.
 * Also the history (Notifications → Earlier): every alert found, with how it ended; it stays until
 * the user removes it.
 */
const CHECK_WHILE_OPEN_MS = 60_000;

// The last known lists of each account, shared by every screen using this hook (Home, then
// Notifications): a screen opens with them at once instead of empty (it flickered: empty state,
// then rows, then cards).
type Cached = { alerts: ServerLogin[]; history: AlertHistoryEntry[]; viewed: number[] };
const cache = new Map<number, Cached>();

export const useLoginAlerts = () => {
  const { user } = useAuth();
  const userId = user?.id;
  const cached = userId !== undefined ? cache.get(userId) : undefined;
  const [alerts, setAlerts] = useState<ServerLogin[]>(cached?.alerts ?? []);
  // Answered / ended alerts (the "new" ones show as `alerts`).
  const [history, setHistory] = useState<AlertHistoryEntry[]>(cached?.history ?? []);
  // Alerts already seen on Notifications: the 🔔 badge counts only the others.
  const [viewed, setViewed] = useState<number[]>(cached?.viewed ?? []);
  // The lists were read at least once (this session or by this screen): an empty list is real.
  const [loaded, setLoaded] = useState(Boolean(cached));
  // Which account the lists above belong to (they are swapped when the account changes).
  const ownerRef = useRef(userId);

  const loadHistory = useCallback(async () => {
    if (userId === undefined) {
      setHistory([]);
      setViewed([]);
      return;
    }
    const [list, seen] = await Promise.all([getAlertHistory(userId), getViewedAlerts(userId)]);
    setHistory(list.filter((entry) => entry.status !== 'new'));
    setViewed(seen);
    setLoaded(true);
  }, [userId]);

  const refresh = useCallback(async () => {
    if (userId === undefined) {
      setAlerts([]);
      setHistory([]);
      return;
    }
    try {
      const [logins, state, seen] = await Promise.all([
        getServerLoginHistory(),
        getAlertState(userId),
        getViewedAlerts(userId),
      ]);
      const found = logins.filter((login) => isNewLoginAlert(login, state));
      // Seen list first, in the same update: the badge never flashes alerts already seen.
      setViewed(seen);
      setAlerts(found);
      // The same alerts as Android notifications (each once).
      void notifyLoginAlerts(userId, found);
      // Into the history; the ones gone since (that phone logged out) become "ended".
      await recordAlerts(userId, found);
      await endMissingAlerts(
        userId,
        found.map((login) => login.id),
      );
    } catch {
      // Offline / server down: keep what was shown (the history doesn't change).
    }
    await loadHistory();
  }, [userId, loadHistory]);

  // Kept for the next screen. Before the account effect below: right after a switch the lists
  // still belong to the old account and must not be saved under the new one.
  useEffect(() => {
    if (userId === undefined || ownerRef.current !== userId || !loaded) return;
    cache.set(userId, { alerts, history, viewed });
  }, [userId, alerts, history, viewed, loaded]);

  // Another account in use: its own last known lists, then its saved history. The server check
  // runs once, from useFocusEffect below (it ran here too: two checks, two redraws).
  useEffect(() => {
    if (ownerRef.current !== userId) {
      ownerRef.current = userId;
      const next = userId !== undefined ? cache.get(userId) : undefined;
      setAlerts(next?.alerts ?? []);
      setHistory(next?.history ?? []);
      setViewed(next?.viewed ?? []);
      setLoaded(Boolean(next));
    }
    void loadHistory();
  }, [userId, loadHistory]);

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

  // Each time the screen using it shows (Home, Notifications).
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  // Answered: off the bell, and its notification off the phone's notification bar.
  const answered = (id: number) => {
    setAlerts((current) => current.filter((alert) => alert.id !== id));
    if (userId !== undefined) dismissLoginAlertNotification(userId, id);
  };

  /** "Yes, it's me". */
  const confirmMine = async (id: number) => {
    if (userId === undefined) return;
    answered(id);
    await markAlertsSeen(userId, [id]);
    await setAlertStatus(userId, id, 'confirmed');
    await loadHistory();
  };

  /** "Not my device": that login is logged out on its phone. Throws (AuthError) when the server
   * can't be reached; the alert then stays. */
  const notMine = async (id: number) => {
    if (userId === undefined) return;
    await logoutServerLogins([id]);
    answered(id);
    await markAlertsSeen(userId, [id]);
    await setAlertStatus(userId, id, 'denied');
    await loadHistory();
  };

  /** Notifications → Earlier: swipe a row away. */
  const removeHistory = async (ids: number[]) => {
    if (userId === undefined) return;
    setHistory((current) => current.filter((entry) => !ids.includes(entry.loginId)));
    await removeAlertHistory(userId, ids);
  };

  /** Notifications → Earlier → Clear all (alerts still waiting for an answer stay). */
  const clearHistory = async () => {
    if (userId === undefined) return;
    setHistory([]);
    await clearAlertHistory(userId);
  };

  /** Notifications is open: every alert shown now counts as seen (the 🔔 badge clears). */
  const markViewed = useCallback(() => {
    if (userId === undefined) return;
    const ids = alerts.map((alert) => alert.id);
    if (ids.length === 0 || ids.every((id) => viewed.includes(id))) return;
    setViewed((current) => [...ids.filter((id) => !current.includes(id)), ...current]);
    void markAlertsViewed(userId, ids);
  }, [userId, alerts, viewed]);

  // The 🔔 badge: only alerts not seen yet (seen ones still wait under NEW for an answer).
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
