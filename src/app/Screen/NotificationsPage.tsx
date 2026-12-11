import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, LayoutChangeEvent, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { SwipeToRemove } from '@/components/Common/SwipeToRemove';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useLoginAlerts } from '@/hooks/useLoginAlerts';
import { ConfirmModal } from '@/modal/confirmModal';
import { AuthError, type ServerLogin } from '@/services/authApi';
import type { AlertHistoryEntry, AlertStatus } from '@/services/loginAlerts';
import { onAlertHighlight, takeAlertHighlight } from '@/services/alertHighlight';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';

/** How long a tapped notification's login stays highlighted. */
const HIGHLIGHT_MS = 4000;

/** "Today, 7:05 pm", "Yesterday, 9:12 am", else "28 Nov, 7:05 pm". */
const whenText = (ms: number) => {
  const date = new Date(ms);
  const clock = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = new Date(ms);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / (24 * 60 * 60 * 1000));
  if (diff === 0) return `Today, ${clock}`;
  if (diff === 1) return `Yesterday, ${clock}`;
  return `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${clock}`;
};

type DayGroup = 'TODAY' | 'YESTERDAY' | 'OLDER';

/** Which heading a login goes under: today, yesterday, or anything before. */
const dayGroup = (ms: number): DayGroup => {
  const day = new Date(ms);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / (24 * 60 * 60 * 1000));
  return diff <= 0 ? 'TODAY' : diff === 1 ? 'YESTERDAY' : 'OLDER';
};

const errorText = (error: unknown) =>
  error instanceof AuthError && error.status === 0
    ? 'No internet. Try again.'
    : error instanceof Error
      ? error.message
      : 'Something went wrong. Please try again.';

/** Answered / ended: how each past alert ended. */
const STATUS_LABEL: Record<Exclude<AlertStatus, 'new'>, string> = {
  confirmed: 'You confirmed',
  denied: 'Logged out',
  ended: 'Ended',
};

/** One notification in the list: a new alert (its card) or an answered / ended one (its row). */
type Item =
  | { kind: 'new'; loginId: number; loggedInAt: number; alert: ServerLogin }
  | { kind: 'past'; loginId: number; loggedInAt: number; entry: AlertHistoryEntry };

/** Home → 🔔: logins of this account on other phones, under Today / Yesterday / Older, each one on
 * its own. New ones: "Yes, it's me" clears it; "Not my device" logs that phone out and offers a
 * password change. Answered / ended ones stay until the user removes them (swipe, Clear all). */
export const NotificationsScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { alerts, history, loaded, confirmMine, notMine, removeHistory, clearHistory, markViewed } =
    useLoginAlerts();
  // Open: every alert shown counts as seen, also one coming in while it's open (the 🔔 badge
  // on Home clears; the alerts stay new until answered).
  useFocusEffect(
    useCallback(() => {
      markViewed();
    }, [markViewed]),
  );
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  // The alert "Not my device" asks about, then the password suggestion after it.
  const [notMineAlert, setNotMineAlert] = useState<ServerLogin | null>(null);
  const [passwordAskVisible, setPasswordAskVisible] = useState(false);
  const [working, setWorking] = useState<number | null>(null);
  const [clearVisible, setClearVisible] = useState(false);

  // Every notification, newest first, under Today / Yesterday / Older (empty groups hidden).
  const items: Item[] = [
    ...alerts.map((alert): Item => ({ kind: 'new', loginId: alert.id, loggedInAt: alert.loggedInAt, alert })),
    ...history
      .filter((entry) => !alerts.some((alert) => alert.id === entry.loginId))
      .map((entry): Item => ({ kind: 'past', loginId: entry.loginId, loggedInAt: entry.loggedInAt, entry })),
  ].sort((a, b) => b.loggedInAt - a.loggedInAt);
  const groups = (['TODAY', 'YESTERDAY', 'OLDER'] as const)
    .map((label) => ({ label, items: items.filter((item) => dayGroup(item.loggedInAt) === label) }))
    .filter((group) => group.items.length > 0);

  // A tapped login notification: that login's card is scrolled to and highlighted for a moment.
  const scrollRef = useRef<ScrollView>(null);
  // Each card's top in the list (from its layout), to scroll to it.
  const positionsRef = useRef(new Map<number, number>());
  // The login still to scroll to (its card may not be laid out yet: the list is loading).
  const scrollTargetRef = useRef<number | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);

  const scrollToLogin = (loginId: number) => {
    const y = positionsRef.current.get(loginId);
    if (y === undefined) return false;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
    return true;
  };

  // Takes a pending highlight (on focus, and when a tap comes in while this page is open).
  const takeHighlight = useCallback(() => {
    const loginId = takeAlertHighlight();
    if (loginId === null) return;
    setHighlightId(loginId);
    scrollTargetRef.current = loginId;
    if (scrollToLogin(loginId)) scrollTargetRef.current = null;
  }, []);

  useFocusEffect(
    useCallback(() => {
      takeHighlight();
      // Leaving the page ends the highlight.
      return () => {
        setHighlightId(null);
        scrollTargetRef.current = null;
      };
    }, [takeHighlight]),
  );
  useEffect(() => onAlertHighlight(takeHighlight), [takeHighlight]);

  // The highlight shows for a few seconds; a card that never appears (gone) is given up on.
  useEffect(() => {
    if (highlightId === null) return;
    const timer = setTimeout(() => {
      setHighlightId(null);
      scrollTargetRef.current = null;
    }, HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlightId]);

  /** A card laid out: its place is kept, and it is scrolled to if it's the tapped login. */
  const onCardLayout = (loginId: number) => (event: LayoutChangeEvent) => {
    positionsRef.current.set(loginId, event.nativeEvent.layout.y);
    if (scrollTargetRef.current === loginId && scrollToLogin(loginId)) scrollTargetRef.current = null;
  };

  const pillStyle = (status: AlertStatus) =>
    status === 'confirmed' ? styles.pillConfirmed : status === 'denied' ? styles.pillDenied : styles.pillEnded;

  const handleRemove = (loginId: number) => {
    void removeHistory([loginId]);
    showToast('Removed', 'success');
  };

  const handleClearAll = () => {
    setClearVisible(false);
    void clearHistory();
    showToast('Notification history cleared', 'success');
  };

  const handleMine = (alert: ServerLogin) => {
    void confirmMine(alert.id);
    showToast('Thanks for confirming', 'success');
  };

  const handleNotMine = () => {
    const alert = notMineAlert;
    setNotMineAlert(null);
    if (!alert) return;
    setWorking(alert.id);
    notMine(alert.id)
      .then(() => {
        setWorking(null);
        showToast(`${alert.deviceName} was logged out`, 'success');
        setPasswordAskVisible(true);
      })
      .catch((error: unknown) => {
        setWorking(null);
        showToast(errorText(error), 'error');
      });
  };

  /** A new alert: its own card with "Was this you?" and the two answers. */
  const renderNew = (alert: ServerLogin) => (
    <View
      key={alert.id}
      style={[styles.card, highlightId === alert.id && styles.highlighted]}
      onLayout={onCardLayout(alert.id)}>
      <View style={styles.cardHead}>
        <View style={[styles.badge, { backgroundColor: `${colors.danger}1F` }]}>
          <MaterialIcons name="security" size={22} color={colors.danger} />
        </View>
        <View style={styles.cardText}>
          <Text style={styles.cardTitle}>{`New login on ${alert.deviceName}`}</Text>
          <Text style={styles.cardSub}>
            {alert.location ? `${whenText(alert.loggedInAt)} · ${alert.location}` : whenText(alert.loggedInAt)}
          </Text>
          <Text style={styles.question}>Was this you?</Text>
        </View>
      </View>
      <View style={styles.actions}>
        <Pressable
          style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}
          onPress={() => handleMine(alert)}
          disabled={working === alert.id}
          accessibilityRole="button"
          accessibilityLabel={`Yes, it's me, ${alert.deviceName}`}>
          <Text style={styles.outlineText}>Yes, it&apos;s me</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.dangerButton,
            working === alert.id && styles.disabled,
            pressed && styles.pressed,
          ]}
          onPress={() => setNotMineAlert(alert)}
          disabled={working === alert.id}
          accessibilityRole="button"
          accessibilityLabel={`Not my device, ${alert.deviceName}`}>
          {working === alert.id ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={styles.dangerText}>Not my device</Text>
          )}
        </Pressable>
      </View>
    </View>
  );

  /** An answered / ended alert: its own row with how it ended (swipe to remove). */
  const renderPast = (entry: AlertHistoryEntry) => {
    const status = entry.status === 'new' ? 'ended' : entry.status;
    const when = entry.location ? `${whenText(entry.loggedInAt)} · ${entry.location}` : whenText(entry.loggedInAt);
    return (
      <View key={entry.loginId} onLayout={onCardLayout(entry.loginId)}>
        <SwipeToRemove enabled onRemove={() => handleRemove(entry.loginId)}>
          <View
            style={[styles.historyRow, highlightId === entry.loginId && styles.highlighted]}
            accessible
            accessibilityLabel={`New login on ${entry.deviceName}, ${when}, ${STATUS_LABEL[status]}`}
            accessibilityHint="Swipe left or right to remove">
            <View style={[styles.badge, { backgroundColor: `${colors.textMuted}1F` }]}>
              <MaterialIcons name="security" size={20} color={colors.textMuted} />
            </View>
            <View style={styles.cardText}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {`New login on ${entry.deviceName}`}
              </Text>
              <Text style={styles.cardSub} numberOfLines={1}>
                {when}
              </Text>
            </View>
            <Text style={[styles.pill, pillStyle(status)]}>{STATUS_LABEL[status]}</Text>
          </View>
        </SwipeToRemove>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <Header title="Notifications" showBack onBack={() => setCurrentScreen('Home')} />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}>
        {/* Only once the lists were read: before that, nothing (no "No new notifications" flash). */}
        {loaded && items.length === 0 ? (
          <View style={styles.empty}>
            {/* Watermark (as on Home / Search / Favorites): a faded bell. */}
            <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
              <MaterialIcons name="notifications-none" size={88} color={colors.textMuted} />
            </View>
            <Text style={styles.emptyTitle}>No new notifications</Text>
            <Text style={styles.emptySub}>We&apos;ll let you know when your account logs in on another phone.</Text>
          </View>
        ) : null}
        {groups.map((group, groupIndex) => (
          <React.Fragment key={group.label}>
            {/* TODAY / YESTERDAY / OLDER; the first heading carries Clear all (answered ones). */}
            <View style={[styles.sectionRow, groupIndex > 0 && styles.nextSection]}>
              <Text style={[styles.sectionLabel, styles.sectionLabelInRow]}>{group.label}</Text>
              {groupIndex === 0 && history.length > 0 ? (
                <Pressable
                  onPress={() => setClearVisible(true)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Clear all notification history">
                  <Text style={styles.sectionAction}>Clear all</Text>
                </Pressable>
              ) : null}
            </View>
            {group.items.map((item) => (item.kind === 'new' ? renderNew(item.alert) : renderPast(item.entry)))}
          </React.Fragment>
        ))}
      </ScrollView>
      <ConfirmModal
        visible={clearVisible}
        title="Clear notification history?"
        message="Answered notifications leave this list. New ones still waiting for an answer stay."
        confirmLabel="Clear all"
        onCancel={() => setClearVisible(false)}
        onConfirm={handleClearAll}
      />
      <ConfirmModal
        visible={notMineAlert !== null}
        title="Log out that device?"
        message={`${notMineAlert?.deviceName ?? 'That device'} will be logged out right away.`}
        confirmLabel="Log out"
        onCancel={() => setNotMineAlert(null)}
        onConfirm={handleNotMine}
      />
      <ConfirmModal
        visible={passwordAskVisible}
        title="Change your password?"
        message="Someone may know it. Change it to keep your account safe."
        cancelLabel="Later"
        confirmLabel="Change password"
        confirmVariant="primary"
        onCancel={() => setPasswordAskVisible(false)}
        onConfirm={() => {
          setPasswordAskVisible(false);
          setCurrentScreen('ChangePassword');
        }}
      />
    </SafeAreaView>
  );
};

export default NotificationsScreen;

// Cards as on Login activity.
const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 16, gap: 12, flexGrow: 1 },
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  cardHead: { flexDirection: 'row' as const, alignItems: 'flex-start' as const },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  cardText: { flex: 1, marginLeft: 12 },
  cardTitle: { ...theme.typography.section, color: colors.textDark },
  cardSub: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
  question: { ...theme.typography.body, color: colors.textDark, marginTop: 8 },
  actions: { flexDirection: 'row' as const, gap: 10, marginTop: 14 },
  outlineButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  outlineText: { ...theme.typography.section, color: colors.textDark },
  dangerButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: colors.danger,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  dangerText: { ...theme.typography.section, color: colors.onPrimary },
  // TODAY / YESTERDAY / OLDER, as the section labels on Security / Login activity.
  sectionLabel: {
    ...theme.typography.caption,
    color: colors.textMuted,
    letterSpacing: 0.8,
    marginLeft: 4,
  },
  sectionRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
  },
  sectionLabelInRow: { marginTop: 0, marginBottom: 0 },
  sectionAction: { ...theme.typography.section, color: colors.primary, paddingHorizontal: 4 },
  nextSection: { marginTop: 16 },
  // One past alert (its own card, so the swipe's red stays inside its rounded corners).
  historyRow: {
    minHeight: 64,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  // Pills as on Login activity.
  pill: {
    ...theme.typography.badge,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden' as const,
    marginLeft: 8,
  },
  pillConfirmed: { color: colors.success, backgroundColor: `${colors.success}1F` },
  pillDenied: { color: colors.danger, backgroundColor: `${colors.danger}1F` },
  pillEnded: { color: colors.textMuted, backgroundColor: `${colors.textMuted}1F` },
  // The login whose notification was tapped: an accent border and tint for a few seconds. The same
  // 1 px border width as always, so the card's size (and everything below it) never moves.
  highlighted: { borderColor: colors.primary, backgroundColor: `${colors.primary}14` },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.7 },
  // Centred in the space under the header, as on Albums / Search.
  empty: { flex: 1, alignItems: 'center' as const, justifyContent: 'center' as const, paddingBottom: 48 },
  watermark: { opacity: 0.25, marginBottom: 12, alignItems: 'center' as const },
  emptyTitle: { ...theme.typography.section, color: colors.textDark, marginBottom: 8 },
  emptySub: { ...theme.typography.body, color: colors.textMuted, textAlign: 'center' as const, paddingHorizontal: 24 },
});
