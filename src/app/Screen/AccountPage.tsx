import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActiveDot } from '@/components/Common/ActiveDot';
import { Header } from '@/components/Common/header';
import { ProfileMoreMenu } from '@/components/Common/ProfileMoreMenu';
import { ProfileCardModal } from '@/modal/profileCardModal';
import { ProfileQrModal } from '@/modal/profileQrModal';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { useAccountSwitcher } from '@/hooks/useAccountSwitcher';
import { ConfirmModal } from '@/modal/confirmModal';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';

/** A settings-style row: icon and label on the left, the value on the right (also About). */
export const DetailRow: React.FC<{
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  value: string;
  muted?: boolean;
  /** The icon in a soft round badge of this colour (My account); none: a plain grey icon. */
  badgeColor?: string;
}> = ({ icon, label, value, muted = false, badgeColor }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}, ${value}`}>
      {badgeColor ? (
        <IconBadge icon={icon} color={badgeColor} />
      ) : (
        <MaterialIcons name={icon} size={22} color={colors.textMuted} />
      )}
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, muted && styles.rowValueMuted]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
};

/** An icon in a round badge: the colour at ~12% behind it. */
const IconBadge: React.FC<{ icon: keyof typeof MaterialIcons.glyphMap; color: string }> = ({
  icon,
  color,
}) => {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.badge, { backgroundColor: `${color}1F` }]}>
      <MaterialIcons name={icon} size={20} color={color} />
    </View>
  );
};

/** A row that opens its page (badge, label, chevron): My account → Account management, and the
 * Account management page's Deactivate / Delete rows. */
export const ManageRow: React.FC<{
  icon: keyof typeof MaterialIcons.glyphMap;
  color: string;
  label: string;
  onPress: () => void;
}> = ({ icon, color, label, onPress }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <IconBadge icon={icon} color={color} />
      <Text style={[styles.rowLabel, styles.manageLabel]}>{label}</Text>
      <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
    </Pressable>
  );
};

// The rows' badge colours: Name in the theme colour, Email blue, Log out red (any theme colour).
const EMAIL_BLUE = '#3B82F6';

// How far the rows' sheet overlaps the bottom of the gradient top.
const SHEET_OVERLAP = 24;

/** The signed-in account's details. Edit profile opens Edit account, where the name can be changed
 * (saved on this phone). */
export const AccountScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { user } = useAuth();
  // The same Log out as Profile: only this account; with another saved it becomes active and the
  // app goes back to Profile, so this page never shows the next person's details.
  const { logoutCurrent, logoutMessage } = useAccountSwitcher();
  const styles = useThemedStyles(makeStyles);
  const { colors, scheme } = useAppTheme();
  const { top } = useSafeAreaInsets();
  // The gradient runs up behind the status bar: its icons turn white while this page shows, and
  // go back to the theme's when another page opens on top or this one closes.
  useFocusEffect(
    useCallback(() => {
      StatusBar.setStyle('light');
      return () => StatusBar.setStyle(scheme === 'dark' ? 'light' : 'dark');
    }, [scheme]),
  );
  const [logoutVisible, setLogoutVisible] = useState(false);
  // Header ⋮ → Share profile: the share card.
  const [shareVisible, setShareVisible] = useState(false);
  // Header ⋮ → Show QR code.
  const [qrVisible, setQrVisible] = useState(false);
  const name = user?.name || '';
  const initial = (name || user?.email || '?').charAt(0).toUpperCase();

  const handleLogout = () => {
    setLogoutVisible(false);
    logoutCurrent();
  };

  return (
    // No top safe area: the gradient fills it (its own padding keeps the header below the status bar).
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
        {/* Full gradient top, edge to edge from the status bar: the header, avatar, name, email and
            Edit profile in white on the theme's accent. */}
        <LinearGradient
          colors={[colors.primary, colors.primaryDark]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.hero, { paddingTop: top }]}>
          <Header
            title="My Account"
            showBack
            onBack={() => setCurrentScreen('Profile')}
            tint={colors.onPrimary}
            rightElement={
              user ? (
                <ProfileMoreMenu
                  name={name || user.email || 'Your account'}
                  email={user.email ?? ''}
                  onShare={() => setShareVisible(true)}
                  onShowQr={() => setQrVisible(true)}
                  iconColor={colors.onPrimary}
                />
              ) : null
            }
          />
          <View style={styles.profileHeader}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initial}</Text>
              {/* The account in use (as on Home and Profile), on the circle's edge. */}
              {user ? (
                <View style={styles.dotSpot} pointerEvents="none">
                  <ActiveDot size={22} ringColor={colors.onPrimary} />
                </View>
              ) : null}
            </View>
            <Text style={styles.userName} numberOfLines={1}>
              {name || 'Your account'}
            </Text>
            {Boolean(user?.email) && (
              <Text style={styles.userEmail} numberOfLines={1}>
                {user?.email}
              </Text>
            )}
            {user ? (
              <Pressable
                style={({ pressed }) => [styles.editButton, pressed && styles.rowPressed]}
                onPress={() => setCurrentScreen('AccountEdit')}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Edit profile">
                <MaterialIcons name="edit" size={18} color={colors.onPrimary} />
                <Text style={styles.editText}>Edit profile</Text>
              </Pressable>
            ) : null}
          </View>
        </LinearGradient>

        {/* The rows sit on a sheet in the page colour that overlaps the gradient's bottom. */}
        <View style={styles.sheet}>
        <Text style={styles.sectionLabel}>ACCOUNT DETAILS</Text>
        <View style={styles.list}>
          <DetailRow
            icon="person-outline"
            label="Name"
            value={name || 'Not set'}
            muted={!name}
            badgeColor={colors.primary}
          />
          <View style={[styles.divider, styles.badgeDivider]} />
          <DetailRow
            icon="mail-outline"
            label="Email"
            value={user?.email ?? '—'}
            badgeColor={EMAIL_BLUE}
          />
        </View>
        {!name && (
          <Text style={styles.hint}>Tap Edit profile to add your name.</Text>
        )}

        {/* Opens Account management: Deactivate account and Delete account. */}
        {user ? (
          <View style={[styles.list, styles.logoutList]}>
            <ManageRow
              icon="manage-accounts"
              color={colors.primary}
              label="Account management"
              onPress={() => setCurrentScreen('AccountManagement')}
            />
          </View>
        ) : null}

        <View style={[styles.list, styles.logoutList]}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => setLogoutVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Log out">
            <IconBadge icon="logout" color={colors.danger} />
            <Text style={styles.logoutText}>Log out</Text>
          </Pressable>
        </View>
        </View>
      </ScrollView>
      <ConfirmModal
        visible={logoutVisible}
        title="Log out?"
        message={logoutMessage}
        confirmLabel="Log out"
        onCancel={() => setLogoutVisible(false)}
        onConfirm={handleLogout}
      />
      {/* An empty name (an older login) shows the email instead. */}
      <ProfileCardModal
        visible={shareVisible}
        name={name || user?.email || 'Your account'}
        email={user?.email ?? ''}
        onClose={() => setShareVisible(false)}
      />
      <ProfileQrModal
        visible={qrVisible}
        name={name || user?.email || 'Your account'}
        email={user?.email ?? ''}
        onClose={() => setQrVisible(false)}
      />
    </SafeAreaView>
  );
};

export default AccountScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // Edge to edge; its bottom is covered by the sheet's overlap.
  hero: { paddingBottom: 28 + SHEET_OVERLAP },
  profileHeader: { alignItems: 'center' as const, paddingHorizontal: 20, paddingTop: 8 },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  sheet: {
    marginTop: -SHEET_OVERLAP,
    paddingHorizontal: 20,
    paddingTop: 4,
    borderTopLeftRadius: SHEET_OVERLAP,
    borderTopRightRadius: SHEET_OVERLAP,
    backgroundColor: colors.background,
  },
  avatar: {
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    // A soft white ring on the gradient.
    borderWidth: 4,
    borderColor: `${colors.onPrimary}59`,
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  avatarText: { fontSize: 46, fontWeight: 'bold' as const, color: colors.primary },
  // Moved in from the corner, so it sits on the circle's edge.
  // Bottom-right, on the circle's outer edge (as on Home and Profile): its centre sits on the rim
  // at 45°. Offsets are from inside the 4 px ring.
  dotSpot: { position: 'absolute' as const, right: 2, bottom: 2, width: 22, height: 22 },
  userName: {
    ...theme.typography.cardTitle,
    color: colors.onPrimary,
    marginTop: 12,
    textAlign: 'center' as const,
  },
  userEmail: {
    ...theme.typography.body,
    color: colors.onPrimary,
    opacity: 0.85,
    marginTop: 4,
    textAlign: 'center' as const,
  },
  // A small white-outlined glass pill under the email.
  editButton: {
    minHeight: 40,
    marginTop: 16,
    paddingHorizontal: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.onPrimary,
    backgroundColor: `${colors.onPrimary}26`,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  editText: { ...theme.typography.section, color: colors.onPrimary, marginLeft: 6 },
  sectionLabel: {
    ...theme.typography.caption,
    color: colors.textMuted,
    letterSpacing: 0.8,
    marginTop: 28,
    marginBottom: 8,
    marginLeft: 4,
  },
  list: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    overflow: 'hidden' as const,
  },
  row: {
    minHeight: 56,
    paddingHorizontal: 16,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  rowPressed: { opacity: 0.6 },
  rowLabel: { ...theme.typography.section, color: colors.textDark, marginLeft: 14 },
  manageLabel: { flex: 1 },
  rowValue: {
    ...theme.typography.body,
    color: colors.textDark,
    flex: 1,
    textAlign: 'right' as const,
    marginLeft: 16,
  },
  rowValueMuted: { color: colors.textMuted },
  divider: { height: 1, backgroundColor: colors.borderLight, marginLeft: 52 },
  // Under a badge row: starts where the label does (16 + 36 + 14).
  badgeDivider: { marginLeft: 66 },
  hint: { ...theme.typography.caption, color: colors.textMuted, marginTop: 8, marginLeft: 4 },
  logoutList: { marginTop: 28 },
  logoutText: { ...theme.typography.section, color: colors.danger, marginLeft: 14 },
});
