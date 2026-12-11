import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActiveDot } from '@/components/Common/ActiveDot';
import { DraggableSheet } from '@/components/Common/DraggableSheet';
import { Header } from '@/components/Common/header';
import { showToast } from '@/components/Common/Toast';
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

/** How long a login lasted: "< 1 min", "35 min", "2 h 5 min", "3 days"; null while it lasts. */
const loginLength = (from: number, to: number | null) => {
  if (to === null) return null;
  const minutes = Math.round((to - from) / 60000);
  if (minutes < 1) return '< 1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day' : `${days} days`;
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
  const { setCurrentScreen, loginActivityReturn } = useApp();
  const { user } = useAuth();
  const { logoutAccounts } = useAccountSwitcher();
  const styles = useThemedStyles(makeStyles);
  const { colors, scheme } = useAppTheme();
  const [history, setHistory] = useState<LoginRow[]>([]);
  // The server couldn't be reached: this phone's own list is shown instead.
  const [phoneOnly, setPhoneOnly] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  // Recent logins → Select: active logins (from the server) can be picked and logged out.
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [confirmLogins, setConfirmLogins] = useState<number[] | null>(null);
  const [working, setWorking] = useState(false);
  // Header ⋮: HISTORY (ended logins) in a sheet from the bottom.
  const [historyOpen, setHistoryOpen] = useState(false);
  const { height: windowHeight } = useWindowDimensions();
  // The sheet's content height, the same in every state (with the handle and bottom gap it stays
  // under the sheet's 92 % limit).
  const historyBodyHeight = Math.round(windowHeight * 0.6);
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

  // ACTIVE NOW: the account's other devices logged in now (only the server knows them).
  const activeOthers = phoneOnly
    ? []
    : history.filter((row) => row.active && !row.current && row.serverId !== null);
  const activeOtherIds = activeOthers.map((row) => row.serverId as number);
  // HISTORY: logins that have ended (offline: this phone's own).
  const pastLogins = history.filter((row) => !row.active);
  // HISTORY → Select: ended logins the server knows can be deleted (offline: none).
  const selectable = phoneOnly
    ? []
    : pastLogins.filter((row) => row.serverId !== null).map((row) => row.serverId as number);
  const allSelected = selectable.length > 0 && selectable.every((id) => selected.includes(id));
  const toggleAll = () => setSelected(allSelected ? [] : selectable);

  const leaveSelectMode = () => {
    setSelectMode(false);
    setSelected([]);
  };

  // The sheet closed (drag down, outside, Back): it opens again with nothing selected.
  const closeHistory = () => {
    setHistoryOpen(false);
    leaveSelectMode();
  };

  const toggle = (id: number) =>
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  const confirmRows = history.filter((row) => row.serverId !== null && confirmLogins?.includes(row.serverId));
  const confirmHasActive = confirmRows.some((row) => row.active);

  // The server logs those logins out (and removes them from the history). This phone is never
  // among them; if it were, it logs out here too.
  const runLogoutLogins = (ids: number[]) => {
    const loggedOut = history.filter((row) => row.serverId !== null && ids.includes(row.serverId) && row.active);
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
        showToast(
          loggedOut.length === 1
            ? `Logged out ${loggedOut[0].deviceName}`
            : loggedOut.length > 1
              ? `Logged out ${loggedOut.length} devices`
              : ids.length === 1
                ? 'Deleted 1 login'
                : `Deleted ${ids.length} logins`,
          'success',
        );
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

  /** Each kind of device its own colour: phone the accent, tablet green, computer blue. */
  const deviceTint = (type: DeviceType) => {
    if (type === 'computer') return scheme === 'dark' ? '#5AA2FF' : '#2F7DE1';
    return type === 'tablet' ? colors.success : colors.primary;
  };

  /** A device's icon, name and lines under it (time, city), as in every row of the page. `live`:
   * logged in now (tinted icon with the green dot); else an ended login (grey). */
  const renderLoginText = (entry: LoginRow, time: string, live: boolean) => {
    const tint = live ? deviceTint(entry.deviceType) : colors.textMuted;
    return (
      <>
        <View style={[styles.badge, { backgroundColor: `${tint}1F` }]}>
          <MaterialIcons name={DEVICE_ICON[entry.deviceType]} size={20} color={tint} />
          {live ? <ActiveDot size={12} ringColor={colors.cardBg} /> : null}
        </View>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {entry.deviceName}
          </Text>
          <Text style={styles.rowSub} numberOfLines={1}>
            {time}
          </Text>
          {/* The city that phone allowed after login; none: "Location unknown". */}
          <View style={styles.locationRow}>
            <MaterialIcons name={entry.location ? 'place' : 'location-off'} size={13} color={colors.textMuted} />
            <Text style={styles.locationText} numberOfLines={1}>
              {entry.location ?? 'Location unknown'}
            </Text>
          </View>
        </View>
      </>
    );
  };

  /** Log out as a red outlined pill (this phone, each active device). */
  const renderLogoutPill = (onPress: () => void, accessibilityLabel: string) => (
    <Pressable
      style={({ pressed }) => [styles.logoutPill, pressed && styles.pressed, working && styles.disabled]}
      onPress={onPress}
      disabled={working}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}>
      <Text style={styles.logoutPillText}>Log out</Text>
    </Pressable>
  );

  /** A section's title with its count in a chip ("ACTIVE NOW [2]"). */
  const renderSectionTitle = (title: string, count: number, countLabel: string) => (
    <View
      style={styles.sectionTitle}
      accessible
      accessibilityRole="header"
      accessibilityLabel={count > 0 ? `${title}, ${countLabel}` : title}>
      <Text style={[styles.sectionLabel, styles.sectionLabelInRow]}>{title}</Text>
      {count > 0 ? (
        <View style={styles.countChip}>
          <Text style={styles.countChipText}>{count}</Text>
        </View>
      ) : null}
    </View>
  );

  const otherCount = activeOthers.length;

  return (
    <SafeAreaView style={styles.container}>
      <Header
        title="Login activity"
        showBack
        onBack={() => setCurrentScreen(loginActivityReturn)}
        rightElement={
          <Pressable
            style={({ pressed }) => [styles.moreButton, (pressed || historyOpen) && styles.morePressed]}
            onPress={() => setHistoryOpen(true)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Login history"
            accessibilityState={{ expanded: historyOpen }}>
            <MaterialIcons name="more-vert" size={24} color={colors.textDark} />
          </Pressable>
        }
      />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}>
        {/* This phone and the account in use, in one card: Log out here. */}
        <View style={styles.phoneCard}>
          <View style={[styles.phoneBadge, { backgroundColor: `${colors.primary}26` }]}>
            <MaterialIcons name={DEVICE_ICON[thisDeviceType]} size={26} color={colors.primary} />
            <ActiveDot size={14} ringColor={colors.background} />
          </View>
          <View
            style={styles.rowText}
            accessible
            accessibilityLabel={`${thisDeviceWord}, ${thisDevice}, active now${user ? `, logged in as ${user.email}` : ''}${thisLocation ? `, ${thisLocation}` : ''}`}>
            <Text style={styles.phoneTitle} numberOfLines={1}>
              {thisDevice}
            </Text>
            <Text style={[styles.rowSub, styles.inUse]}>{`${thisDeviceWord} · Active now`}</Text>
            {user ? (
              <Text style={styles.rowSub} numberOfLines={1}>
                {user.email}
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
          {user
            ? renderLogoutPill(() => setConfirmVisible(true), `Log out ${label} on ${thisDeviceWord.toLowerCase()}`)
            : null}
        </View>

        {/* Other devices logged in now: each with its own Log out. */}
        <View style={[styles.sectionRow, styles.nextSection]}>
          {renderSectionTitle(
            'ACTIVE NOW',
            otherCount,
            otherCount === 1 ? '1 other device' : `${otherCount} other devices`,
          )}
        </View>
        {phoneOnly ? (
          <Text style={styles.offlineNote}>Showing this phone only (offline).</Text>
        ) : null}
        <View style={styles.list}>
          {otherCount === 0 ? (
            <Text style={styles.empty}>
              {phoneOnly ? 'Connect to the internet to see your other devices.' : 'No other devices are logged in.'}
            </Text>
          ) : (
            activeOthers.map((entry, index) => (
              <View key={entry.key}>
                {index > 0 ? <View style={styles.divider} /> : null}
                <View style={styles.row}>
                  {renderLoginText(entry, `${dayLabel(entry.loggedInAt)} · ${loginClock(entry.loggedInAt)}`, true)}
                  {renderLogoutPill(() => setConfirmLogins([entry.serverId as number]), `Log out ${entry.deviceName}`)}
                </View>
              </View>
            ))
          )}
        </View>
        {otherCount > 1 ? (
          <Pressable
            style={({ pressed }) => [styles.dangerButton, working && styles.disabled, pressed && styles.pressed]}
            onPress={() => setConfirmLogins(activeOtherIds)}
            disabled={working}
            accessibilityRole="button"
            accessibilityState={{ disabled: working, busy: working }}
            accessibilityLabel="Log out all other devices">
            {working ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.dangerButtonText}>Log out all other devices</Text>
            )}
          </Pressable>
        ) : null}

        <Text style={styles.hint}>
          {phoneOnly ? 'Only your logins on this phone are shown.' : 'Your logins on all your phones.'}
        </Text>
      </ScrollView>
      {/* Header ⋮: logins that ended, by day: Select → Delete. The list scrolls, so only the
          handle drags the sheet. */}
      <DraggableSheet
        visible={historyOpen}
        onClose={closeHistory}
        dragHandleOnly
        top={(closeThen) => (
          // One fixed height: Select (Select all + Delete), Cancel or a refresh never resize the
          // sheet, so it never jumps; the list takes the space that is left.
          <View style={{ height: historyBodyHeight }}>
            {/* Icon, title and a line under it; Select / Cancel as a pill on the right. */}
            <View style={styles.sheetHeader}>
              <View style={[styles.sheetIcon, { backgroundColor: `${colors.primary}1F` }]}>
                <MaterialIcons name="history" size={24} color={colors.primary} />
              </View>
              <View style={styles.sheetHeaderText} accessible accessibilityRole="header">
                <Text style={styles.sheetTitle}>History</Text>
                <Text style={styles.sheetSub} numberOfLines={1}>
                  {phoneOnly
                    ? 'This phone only (offline)'
                    : pastLogins.length === 0
                      ? 'Logins that ended'
                      : pastLogins.length === 1
                        ? '1 login ended'
                        : `${pastLogins.length} logins ended`}
                </Text>
              </View>
              {selectable.length > 0 ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.selectPill,
                    selectMode && styles.selectPillOn,
                    pressed && styles.pressed,
                  ]}
                  onPress={selectMode ? leaveSelectMode : () => setSelectMode(true)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={selectMode ? 'Cancel selecting' : 'Select logins'}>
                  <Text style={[styles.selectPillText, selectMode && styles.selectPillTextOn]}>
                    {selectMode ? 'Cancel' : 'Select'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {/* Select mode: Select all and the count, above the list (outside the scroll). */}
            {selectMode ? (
              <Pressable
                style={({ pressed }) => [styles.selectAllBar, pressed && styles.pressed]}
                onPress={toggleAll}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: allSelected }}
                accessibilityLabel="Select all logins">
                <MaterialIcons
                  name={allSelected ? 'check-box' : 'check-box-outline-blank'}
                  size={24}
                  color={allSelected ? colors.danger : colors.textMuted}
                  style={styles.check}
                />
                <Text style={[styles.rowTitle, styles.flexText]}>Select all</Text>
                <Text style={styles.selectedCount}>{`${selected.length} selected`}</Text>
              </Pressable>
            ) : null}

            {pastLogins.length === 0 ? (
              // Centred in the sheet, a faded clock as on the other empty pages.
              <View style={styles.sheetEmpty}>
                <View style={styles.watermark} importantForAccessibility="no-hide-descendants">
                  <MaterialIcons name="history" size={64} color={colors.textMuted} />
                </View>
                <Text style={styles.rowTitle}>No past logins yet</Text>
                <Text style={styles.sheetEmptySub}>Logins that end show up here.</Text>
              </View>
            ) : (
              <ScrollView style={styles.historyScroll} showsVerticalScrollIndicator={false}>
                {/* Each day its own card under its heading: TODAY / YESTERDAY / the date. */}
                {groupByDay(pastLogins).map((group) => (
                  <View key={group.label} style={styles.dayGroup}>
                    <Text style={styles.dayHeading} accessibilityRole="header">
                      {group.label.toUpperCase()}
                    </Text>
                    <View style={styles.list}>
                      {group.entries.map((entry, index) => {
                        const pickable = selectMode && entry.serverId !== null;
                        const checked = entry.serverId !== null && selected.includes(entry.serverId);
                        const time = entry.loggedOutAt
                          ? `${loginClock(entry.loggedInAt)} – ${loginClock(entry.loggedOutAt)}`
                          : `Logged in at ${loginClock(entry.loggedInAt)}`;
                        const length = loginLength(entry.loggedInAt, entry.loggedOutAt);
                        return (
                          <View key={entry.key}>
                            {index > 0 ? <View style={styles.divider} /> : null}
                            <Pressable
                              style={({ pressed }) => [
                                styles.row,
                                checked && { backgroundColor: `${colors.danger}12` },
                                pressed && pickable && styles.pressed,
                              ]}
                              onPress={pickable ? () => toggle(entry.serverId as number) : undefined}
                              disabled={!pickable}
                              accessibilityRole={pickable ? 'checkbox' : undefined}
                              accessibilityState={pickable ? { checked } : undefined}
                              accessibilityLabel={`${entry.deviceName}, ${group.label} ${time}${length ? `, ${length}` : ''}, ${entry.location ?? 'location unknown'}, logged out`}>
                              {selectMode ? (
                                <MaterialIcons
                                  name={checked ? 'check-box' : 'check-box-outline-blank'}
                                  size={24}
                                  color={checked ? colors.danger : colors.textMuted}
                                  style={styles.check}
                                />
                              ) : null}
                              {renderLoginText(entry, time, false)}
                              {/* How long that login lasted (every row here is logged out). */}
                              <View style={styles.lengthChip}>
                                <MaterialIcons name="schedule" size={12} color={colors.textMuted} />
                                <Text style={styles.lengthText}>{length ?? 'Ended'}</Text>
                              </View>
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                ))}
              </ScrollView>
            )}
            {selectMode ? (
              <Pressable
                style={({ pressed }) => [
                  styles.dangerButton,
                  (selected.length === 0 || working) && styles.disabled,
                  pressed && styles.pressed,
                ]}
                // The sheet slides away first, then "Delete these logins?" asks.
                onPress={() => {
                  const ids = selected;
                  closeThen(() => {
                    setHistoryOpen(false);
                    setConfirmLogins(ids);
                  });
                }}
                disabled={selected.length === 0 || working}
                accessibilityRole="button"
                accessibilityState={{ disabled: selected.length === 0 || working, busy: working }}
                accessibilityLabel={`Delete ${selected.length} logins`}>
                {working ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <Text style={styles.dangerButtonText}>{`Delete (${selected.length})`}</Text>
                )}
              </Pressable>
            ) : null}
          </View>
        )}
      />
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
            ? confirmRows.length === 1
              ? 'Log out this device?'
              : 'Log out all other devices?'
            : confirmRows.length === 1
              ? 'Delete this login?'
              : 'Delete these logins?'
        }
        message={
          confirmHasActive
            ? confirmRows.length === 1
              ? `${confirmRows[0].deviceName} will be logged out and removed from your history. You stay logged in on this phone.`
              : `${confirmRows.length} devices will be logged out and removed from your history. You stay logged in on this phone.`
            : confirmRows.length === 1
              ? `${confirmRows[0].deviceName} is removed from your history.`
              : `${confirmRows.length} logins are removed from your history.`
        }
        confirmLabel={confirmHasActive ? 'Log out' : 'Delete'}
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
  // Header ⋮ (as on My account): opens HISTORY.
  moreButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  morePressed: { backgroundColor: colors.purpleLightBg },
  // The History sheet's list: the space left under the title (and above Delete in select mode).
  historyScroll: { flex: 1 },
  // The History sheet: icon + title + line, Select pill on the right.
  sheetHeader: { flexDirection: 'row' as const, alignItems: 'center' as const, marginBottom: 14 },
  sheetIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  sheetHeaderText: { flex: 1, minWidth: 0, marginHorizontal: 12 },
  // The same size as the other sheets' titles.
  sheetTitle: { ...theme.typography.cardTitle, color: colors.textDark },
  sheetSub: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
  selectPill: {
    minHeight: 34,
    paddingHorizontal: 16,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  selectPillOn: { borderColor: colors.borderLight, backgroundColor: colors.pillBg },
  selectPillText: { ...theme.typography.badge, fontSize: 13, color: colors.primary },
  selectPillTextOn: { color: colors.textDark },
  // Select mode: Select all + "N selected", a bar above the list.
  selectAllBar: {
    minHeight: 50,
    paddingHorizontal: 16,
    marginBottom: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  flexText: { flex: 1 },
  selectedCount: { ...theme.typography.badge, color: colors.danger },
  // One card per day, its heading above it (as on Notifications).
  dayGroup: { marginBottom: 14 },
  dayHeading: {
    ...theme.typography.caption,
    color: colors.textMuted,
    letterSpacing: 0.8,
    marginBottom: 6,
    marginLeft: 4,
  },
  // How long the login lasted, a small grey chip.
  lengthChip: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: `${colors.textMuted}1F`,
  },
  lengthText: { ...theme.typography.badge, fontSize: 12, color: colors.textMuted },
  // Nothing yet: centred in the sheet's fixed height.
  sheetEmpty: {
    flex: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingBottom: 24,
  },
  watermark: { opacity: 0.25, marginBottom: 12 },
  sheetEmptySub: { ...theme.typography.body, color: colors.textMuted, marginTop: 6, textAlign: 'center' as const },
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
  // Log out: a red outlined pill.
  logoutPill: {
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.danger,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  logoutPillText: { ...theme.typography.badge, fontSize: 13, color: colors.danger },
  // A section's title with its count chip.
  sectionTitle: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  countChip: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 7,
    borderRadius: 10,
    backgroundColor: `${colors.primary}1F`,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  countChipText: { ...theme.typography.badge, fontSize: 12, lineHeight: 16, color: colors.primary },
  // Under the 40 px badge: starts where the text does (16 + 40 + 12).
  divider: { height: 1, backgroundColor: colors.borderLight, marginLeft: 68 },
  empty: { ...theme.typography.body, color: colors.textMuted, padding: 16, textAlign: 'center' as const },
  hint: { ...theme.typography.caption, color: colors.textMuted, marginTop: 8, marginLeft: 4 },
  offlineNote: { ...theme.typography.caption, color: colors.textMuted, marginBottom: 8, marginLeft: 4 },
  // HISTORY with Select on the right.
  sectionRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    marginBottom: 8,
  },
  sectionLabelInRow: { marginTop: 0, marginBottom: 0 },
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
