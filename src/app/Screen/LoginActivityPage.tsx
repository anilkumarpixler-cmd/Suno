import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActiveDot } from '@/components/Common/ActiveDot';
import { Header } from '@/components/Common/header';
import { showToast } from '@/components/Common/Toast';
import { UserAvatar } from '@/components/Common/UserAvatar';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { useAccountSwitcher } from '@/hooks/useAccountSwitcher';
import { ConfirmModal } from '@/modal/confirmModal';
import { AuthError, type ServerLogin } from '@/services/authApi';
import { getServerLoginHistory, logoutServerLogins } from '@/services/authSession';
import { deviceName, deviceType, deviceTypeOf, type DeviceType } from '@/services/deviceInfo';
import { onLoginLocationSent } from '@/services/loginLocation';
import { getLoginHistory, removeLogins, type LoginHistoryEntry } from '@/storage/loginHistory';
import { useFocusEffect } from 'expo-router';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';

/** "7:05 pm" (the day is the group's heading). */
const loginClock = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** "Today", "Yesterday", else "28 Nov". */
const dayLabel = (ms: number) => {
  const day = new Date(ms);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / (24 * 60 * 60 * 1000));
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return day.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

/** One row of Recent logins: from the server (every phone) or, offline, this phone's own list. */
type LoginRow = {
  key: string;
  /** The server's id of this login (it can be logged out); null for this phone's own list. */
  serverId: number | null;
  deviceName: string;
  /** Phone / tablet / computer (older logins: guessed from the name). */
  deviceType: DeviceType;
  /** The city when that phone allowed location, else null ("Location unknown"). */
  location: string | null;
  loggedInAt: number;
  loggedOutAt: number | null;
  active: boolean;
  /** This phone's login. */
  current: boolean;
};

const fromServer = (logins: ServerLogin[]): LoginRow[] =>
  logins.map((login) => ({
    key: `s-${login.id}`,
    serverId: login.id,
    deviceName: login.deviceName,
    deviceType: deviceTypeOf(login.deviceType, login.deviceName),
    location: login.location,
    loggedInAt: login.loggedInAt,
    loggedOutAt: login.loggedOutAt,
    active: login.active,
    current: login.current,
  }));

const fromPhone = (entries: LoginHistoryEntry[]): LoginRow[] =>
  entries.map((entry) => ({
    key: entry.id,
    serverId: null,
    deviceName: entry.deviceName,
    // This phone's own list: it is this phone.
    deviceType: deviceType(),
    location: null,
    loggedInAt: entry.loggedInAt,
    loggedOutAt: entry.loggedOutAt,
    active: entry.loggedOutAt === null,
    current: entry.loggedOutAt === null,
  }));

/** The icon for a login's device. */
const DEVICE_ICON: Record<DeviceType, keyof typeof MaterialIcons.glyphMap> = {
  phone: 'smartphone',
  tablet: 'tablet-android',
  computer: 'computer',
};

/** The rows (newest first) under their day's heading. */
const groupByDay = (entries: LoginRow[]) => {
  const groups: Array<{ label: string; entries: LoginRow[] }> = [];
  for (const entry of entries) {
    const label = dayLabel(entry.loggedInAt);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.entries.push(entry);
    else groups.push({ label, entries: [entry] });
  }
  return groups;
};

/** Profile → Security → Login activity: the signed-in user's own account and their own logins on
 * every phone (from the server; offline: this phone's own list). Active logins can be selected and
 * logged out, on any phone. Other accounts saved on the phone are never shown: each user sees
 * only their own. */
export const LoginActivityScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { user } = useAuth();
  const { logoutAccounts } = useAccountSwitcher();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const [history, setHistory] = useState<LoginRow[]>([]);
  // The server couldn't be reached: this phone's own list is shown instead.
  const [phoneOnly, setPhoneOnly] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  // Recent logins → Select: active logins (from the server) can be picked and logged out.
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [confirmLogins, setConfirmLogins] = useState<number[] | null>(null);
  const [working, setWorking] = useState(false);
  const thisDevice = deviceName();
  const thisDeviceType = deviceType();
  // "This phone" / "This tablet" / "This computer", the same word everywhere on the page.
  const thisDeviceWord =
    thisDeviceType === 'computer' ? 'This computer' : thisDeviceType === 'tablet' ? 'This tablet' : 'This phone';
  const userId = user?.id;
  // This phone's own login row (from the server): its city, if location was allowed.
  const thisLocation = history.find((row) => row.current && row.active)?.location ?? null;

  // Only this user's logins (the server answers for the signed-in account only); again when the
  // account in use changes (a switch).
  const loadHistory = useCallback(() => {
    if (userId === undefined) {
      setHistory([]);
      return;
    }
    getServerLoginHistory()
      .then((logins) => {
        setHistory(fromServer(logins));
        setPhoneOnly(false);
      })
      .catch(() =>
        getLoginHistory(userId).then((entries) => {
          setHistory(fromPhone(entries));
          setPhoneOnly(true);
          // Offline nothing can be deleted: a selection from before ends with it.
          setSelectMode(false);
          setSelected([]);
        }),
      );
  }, [userId]);

  // Each time the page shows (also back from another page), so it's never out of date.
  useFocusEffect(
    useCallback(() => {
      loadHistory();
    }, [loadHistory]),
  );

  // The city of this login reached the server while the page is open: show it.
  useEffect(() => onLoginLocationSent(loadHistory), [loadHistory]);

  // Every login known to the server can be picked: active ones are logged out and removed,
  // logged-out ones just removed from the history (offline: none, that needs the server).
  const selectable = phoneOnly
    ? []
    : history.filter((row) => row.serverId !== null).map((row) => row.serverId as number);
  // Any picked login still going: the button and confirm say "Log out & delete".
  const isActiveId = (id: number) => history.some((row) => row.serverId === id && row.active);
  const selectedHasActive = selected.some(isActiveId);
  const allSelected = selectable.length > 0 && selectable.every((id) => selected.includes(id));

  const leaveSelectMode = () => {
    setSelectMode(false);
    setSelected([]);
  };

  const toggle = (id: number) =>
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  const confirmRows = history.filter((row) => row.serverId !== null && confirmLogins?.includes(row.serverId));
  const confirmHasCurrent = confirmRows.some((row) => row.current && row.active);
  const confirmHasActive = confirmRows.some((row) => row.active);

  // The server logs those logins out. This phone's among them: it logs out here too.
  const runLogoutLogins = (ids: number[]) => {
    const hadActive = ids.some(isActiveId);
    // Their login times, to remove them from this phone's own list as well.
    const times = history
      .filter((row) => row.serverId !== null && ids.includes(row.serverId))
      .map((row) => row.loggedInAt);
    setConfirmLogins(null);
    setWorking(true);
    logoutServerLogins(ids)
      .then(async (loggedOutCurrent) => {
        // Gone on the server: gone from the offline list too.
        if (user) await removeLogins(user.id, times);
        setWorking(false);
        leaveSelectMode();
        if (loggedOutCurrent && user) {
          void logoutAccounts([user.id]);
          return;
        }
        const count = ids.length === 1 ? '1 login' : `${ids.length} logins`;
        showToast(hadActive ? `Logged out and deleted ${count}` : `Deleted ${count}`, 'success');
        loadHistory();
      })
      .catch((error: unknown) => {
        setWorking(false);
        showToast(
          error instanceof AuthError && error.status === 0
            ? 'No internet. Try again.'
            : error instanceof Error
              ? error.message
              : 'Something went wrong. Please try again.',
          'error',
        );
      });
  };

  const label = user ? user.name || user.email : '';

  const handleLogout = () => {
    setConfirmVisible(false);
    if (user) void logoutAccounts([user.id]);
  };

  return (
    <SafeAreaView style={styles.container}>
      <Header title="Login activity" showBack onBack={() => setCurrentScreen('Security')} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}>
        {/* This phone: its model, and who is logged in (only this user). */}
        <View
          style={styles.phoneCard}
          accessible
          accessibilityLabel={`${thisDeviceWord}, ${thisDevice}${user ? `, logged in as ${user.email}` : ''}`}>
          <View style={[styles.phoneBadge, { backgroundColor: `${colors.primary}26` }]}>
            <MaterialIcons name={DEVICE_ICON[thisDeviceType]} size={26} color={colors.primary} />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.phoneTitle} numberOfLines={1}>
              {thisDevice}
            </Text>
            <Text style={[styles.rowSub, styles.inUse]}>{`${thisDeviceWord} · Active now`}</Text>
            {user ? (
              <Text style={styles.rowSub} numberOfLines={1}>
                {`Logged in as ${user.email}`}
              </Text>
            ) : null}
            {thisLocation ? (
              <View style={styles.locationRow}>
                <MaterialIcons name="place" size={13} color={colors.textMuted} />
                <Text style={styles.locationText} numberOfLines={1}>
                  {thisLocation}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {user ? (
          <>
            <Text style={[styles.sectionLabel, styles.nextSection]}>YOUR ACCOUNT</Text>
            <View style={styles.list}>
              <View style={styles.row} accessible accessibilityLabel={`${label}, ${user.email}, in use`}>
                <UserAvatar user={user} style={styles.avatar} textStyle={styles.avatarText}>
                  <ActiveDot size={12} ringColor={colors.cardBg} />
                </UserAvatar>
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {label}
                  </Text>
                  <Text style={styles.rowSub} numberOfLines={1}>
                    {user.email}
                  </Text>
                  <Text style={[styles.rowSub, styles.inUse]} numberOfLines={1}>
                    {`In use · ${thisDevice}`}
                  </Text>
                </View>
                <Pressable
                  onPress={() => setConfirmVisible(true)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Log out">
                  <Text style={styles.logoutText}>Log out</Text>
                </Pressable>
              </View>
            </View>
          </>
        ) : null}

        <View style={[styles.sectionRow, styles.nextSection]}>
          <Text style={[styles.sectionLabel, styles.sectionLabelInRow]}>RECENT LOGINS</Text>
          {/* Select: pick active logins (on any phone) to log them out. */}
          {selectable.length > 0 ? (
            <Pressable
              onPress={selectMode ? leaveSelectMode : () => setSelectMode(true)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={selectMode ? 'Cancel selecting' : 'Select logins'}>
              <Text style={styles.sectionAction}>{selectMode ? 'Cancel' : 'Select'}</Text>
            </Pressable>
          ) : null}
        </View>
        {phoneOnly ? (
          <Text style={styles.offlineNote}>Showing this phone only (offline).</Text>
        ) : null}
        <View style={styles.list}>
          {selectMode ? (
            <>
              <Pressable
                style={({ pressed }) => [styles.row, styles.selectAllRow, pressed && styles.pressed]}
                onPress={() => setSelected(allSelected ? [] : selectable)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: allSelected }}
                accessibilityLabel="Select all logins">
                <MaterialIcons
                  name={allSelected ? 'check-box' : 'check-box-outline-blank'}
                  size={24}
                  color={allSelected ? colors.danger : colors.textMuted}
                  style={styles.check}
                />
                <Text style={styles.rowTitle}>Select all</Text>
              </Pressable>
              <View style={styles.dividerFull} />
            </>
          ) : null}
          {history.length === 0 ? (
            <Text style={styles.empty}>No logins recorded yet.</Text>
          ) : (
            // Grouped by day: Today / Yesterday / the date.
            groupByDay(history).map((group, groupIndex) => (
              <View key={group.label}>
                {groupIndex > 0 ? <View style={styles.dividerFull} /> : null}
                <Text style={styles.dayLabel}>{group.label}</Text>
                {group.entries.map((entry, index) => {
                  const active = entry.active;
                  // Active or logged out: any login the server knows can be picked.
                  const pickable = selectMode && entry.serverId !== null;
                  const checked = entry.serverId !== null && selected.includes(entry.serverId);
                  return (
                    <View key={entry.key}>
                      {index > 0 ? <View style={styles.divider} /> : null}
                      <Pressable
                        style={({ pressed }) => [styles.row, pressed && pickable && styles.pressed]}
                        onPress={pickable ? () => toggle(entry.serverId as number) : undefined}
                        disabled={!pickable}
                        accessibilityRole={pickable ? 'checkbox' : undefined}
                        accessibilityState={pickable ? { checked } : undefined}
                        accessibilityLabel={`${entry.deviceName}, ${group.label} ${loginClock(entry.loggedInAt)}, ${entry.location ?? 'location unknown'}, ${active ? 'active' : 'logged out'}`}>
                        {selectMode ? (
                          <MaterialIcons
                            name={checked ? 'check-box' : 'check-box-outline-blank'}
                            size={24}
                            color={checked ? colors.danger : colors.textMuted}
                            style={styles.check}
                          />
                        ) : null}
                        <View style={[styles.badge, { backgroundColor: `${colors.textMuted}1F` }]}>
                          <MaterialIcons name={DEVICE_ICON[entry.deviceType]} size={20} color={colors.textMuted} />
                        </View>
                        <View style={styles.rowText}>
                          <Text style={styles.rowTitle} numberOfLines={1}>
                            {entry.current ? `${entry.deviceName} · ${thisDeviceWord}` : entry.deviceName}
                          </Text>
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {entry.loggedOutAt
                              ? `${loginClock(entry.loggedInAt)} – ${loginClock(entry.loggedOutAt)}`
                              : `Logged in at ${loginClock(entry.loggedInAt)}`}
                          </Text>
                          {/* The city that phone allowed after login; none: "Location unknown". */}
                          <View style={styles.locationRow}>
                            <MaterialIcons
                              name={entry.location ? 'place' : 'location-off'}
                              size={13}
                              color={colors.textMuted}
                            />
                            <Text style={styles.locationText} numberOfLines={1}>
                              {entry.location ?? 'Location unknown'}
                            </Text>
                          </View>
                        </View>
                        <Text style={[styles.pill, active ? styles.pillActive : styles.pillEnded]}>
                          {active ? 'Active' : 'Logged out'}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ))
          )}
        </View>
        {selectMode ? (
          <Pressable
            style={({ pressed }) => [
              styles.dangerButton,
              (selected.length === 0 || working) && styles.disabled,
              pressed && styles.pressed,
            ]}
            onPress={() => setConfirmLogins(selected)}
            disabled={selected.length === 0 || working}
            accessibilityRole="button"
            accessibilityState={{ disabled: selected.length === 0 || working, busy: working }}
            accessibilityLabel={
              selectedHasActive ? `Log out and delete ${selected.length} logins` : `Delete ${selected.length} logins`
            }>
            {working ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.dangerButtonText}>
                {selectedHasActive ? `Log out & delete (${selected.length})` : `Delete (${selected.length})`}
              </Text>
            )}
          </Pressable>
        ) : null}
        <Text style={styles.hint}>
          {phoneOnly ? 'Only your logins on this phone are shown.' : 'Your logins on all your phones.'}
        </Text>
      </ScrollView>
      <ConfirmModal
        visible={confirmVisible}
        title="Log out?"
        message={`${label} will be logged out of this phone.`}
        confirmLabel="Log out"
        onCancel={() => setConfirmVisible(false)}
        onConfirm={handleLogout}
      />
      <ConfirmModal
        visible={confirmLogins !== null}
        title={
          confirmHasActive
            ? 'Log out and delete?'
            : confirmRows.length === 1
              ? 'Delete this login?'
              : 'Delete these logins?'
        }
        message={
          confirmHasActive
            ? confirmRows.length === 1
              ? `${confirmRows[0].deviceName}${confirmHasCurrent ? ' (this phone)' : ''} will be logged out and removed from your history.`
              : `Active ones are logged out first, then all ${confirmRows.length} are removed from your history${confirmHasCurrent ? ', this phone too' : ''}.`
            : confirmRows.length === 1
              ? `${confirmRows[0].deviceName} is removed from your history.`
              : `${confirmRows.length} logins are removed from your history.`
        }
        confirmLabel={confirmHasActive ? 'Log out & delete' : 'Delete'}
        onCancel={() => setConfirmLogins(null)}
        onConfirm={() => confirmLogins && runLogoutLogins(confirmLogins)}
      />
    </SafeAreaView>
  );
};

export default LoginActivityScreen;

// Cards and rows as on Security / My account.
const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 16 },
  sectionLabel: {
    ...theme.typography.caption,
    color: colors.textMuted,
    letterSpacing: 0.8,
    marginTop: 12,
    marginBottom: 8,
    marginLeft: 4,
  },
  nextSection: { marginTop: 28 },
  // This phone, highlighted in the accent colour.
  phoneCard: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    padding: 16,
    marginTop: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: `${colors.primary}40`,
    backgroundColor: `${colors.primary}12`,
  },
  phoneBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  phoneTitle: { ...theme.typography.cardTitle, color: colors.textDark },
  list: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    overflow: 'hidden' as const,
  },
  row: {
    minHeight: 64,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  avatarText: { fontSize: 18, fontWeight: 'bold' as const, color: colors.primary },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  rowText: { flex: 1, marginHorizontal: 12 },
  rowTitle: { ...theme.typography.section, color: colors.textDark },
  rowSub: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
  inUse: { color: colors.success },
  // 📍 City under a login's time (or "Location unknown").
  locationRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 3, marginTop: 2 },
  locationText: { ...theme.typography.caption, color: colors.textMuted, flexShrink: 1 },
  logoutText: { ...theme.typography.section, color: colors.danger },
  dayLabel: {
    ...theme.typography.badge,
    color: colors.textMuted,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 2,
  },
  // Under the 40 px badge: starts where the text does (16 + 40 + 12).
  divider: { height: 1, backgroundColor: colors.borderLight, marginLeft: 68 },
  dividerFull: { height: 1, backgroundColor: colors.borderLight },
  pill: {
    ...theme.typography.badge,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden' as const,
  },
  pillActive: { color: colors.success, backgroundColor: `${colors.success}1F` },
  pillEnded: { color: colors.textMuted, backgroundColor: `${colors.textMuted}1F` },
  empty: { ...theme.typography.body, color: colors.textMuted, padding: 16, textAlign: 'center' as const },
  hint: { ...theme.typography.caption, color: colors.textMuted, marginTop: 8, marginLeft: 4 },
  offlineNote: { ...theme.typography.caption, color: colors.textMuted, marginBottom: 8, marginLeft: 4 },
  // RECENT LOGINS with Select on the right.
  sectionRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    marginBottom: 8,
  },
  sectionLabelInRow: { marginTop: 0, marginBottom: 0 },
  sectionAction: { ...theme.typography.section, color: colors.primary, paddingHorizontal: 4 },
  selectAllRow: { minHeight: 52 },
  check: { marginRight: 12 },
  pressed: { opacity: 0.6 },
  dangerButton: {
    minHeight: 52,
    marginTop: 16,
    borderRadius: 16,
    backgroundColor: colors.danger,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  dangerButtonText: { ...theme.typography.section, color: colors.onPrimary },
  disabled: { opacity: 0.45 },
});
