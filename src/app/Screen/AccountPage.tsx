import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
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
}> = ({ icon, label, value, muted = false }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}, ${value}`}>
      <MaterialIcons name={icon} size={22} color={colors.textMuted} />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, muted && styles.rowValueMuted]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
};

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
  const { colors } = useAppTheme();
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
    <SafeAreaView style={styles.container}>
      <Header
        title="My Account"
        showBack
        onBack={() => setCurrentScreen('Profile')}
        rightElement={
          user ? (
            <ProfileMoreMenu
              name={name || user.email || 'Your account'}
              email={user.email ?? ''}
              onShare={() => setShareVisible(true)}
              onShowQr={() => setQrVisible(true)}
            />
          ) : null
        }
      />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]} showsVerticalScrollIndicator={false}>
        {/* Profile header card: the avatar, name and email centred, with Edit profile inside. */}
        <View style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
            {/* The account in use (as on Home and Profile). */}
            {/* Moved in from the corner: on a big circle the corner is off its edge. */}
            {user ? (
              <View style={styles.dotSpot} pointerEvents="none">
                <ActiveDot size={18} ringColor={colors.cardBg} />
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
              <MaterialIcons name="edit" size={18} color={colors.primary} />
              <Text style={styles.editText}>Edit profile</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.sectionLabel}>ACCOUNT DETAILS</Text>
        <View style={styles.list}>
          <DetailRow
            icon="person-outline"
            label="Name"
            value={name || 'Not set'}
            muted={!name}
          />
          <View style={styles.divider} />
          <DetailRow icon="mail-outline" label="Email" value={user?.email ?? '—'} />
        </View>
        {!name && (
          <Text style={styles.hint}>Tap Edit profile to add your name.</Text>
        )}

        <View style={[styles.list, styles.logoutList]}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => setLogoutVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Log out">
            <MaterialIcons name="logout" size={22} color={colors.danger} />
            <Text style={styles.logoutText}>Log out</Text>
          </Pressable>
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
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 16 },
  profileCard: {
    alignItems: 'center' as const,
    paddingTop: 24,
    paddingBottom: 20,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  avatarText: { fontSize: 36, fontWeight: 'bold' as const, color: colors.primary },
  dotSpot: { position: 'absolute' as const, right: 6, bottom: 6, width: 18, height: 18 },
  userName: {
    ...theme.typography.cardTitle,
    color: colors.textDark,
    marginTop: 14,
    textAlign: 'center' as const,
  },
  userEmail: {
    ...theme.typography.body,
    color: colors.textMuted,
    marginTop: 4,
    textAlign: 'center' as const,
  },
  // A small outlined pill in the accent colour, inside the card.
  editButton: {
    minHeight: 40,
    marginTop: 16,
    paddingHorizontal: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.primary,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  editText: { ...theme.typography.section, color: colors.primary, marginLeft: 6 },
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
  rowValue: {
    ...theme.typography.body,
    color: colors.textDark,
    flex: 1,
    textAlign: 'right' as const,
    marginLeft: 16,
  },
  rowValueMuted: { color: colors.textMuted },
  divider: { height: 1, backgroundColor: colors.borderLight, marginLeft: 52 },
  hint: { ...theme.typography.caption, color: colors.textMuted, marginTop: 8, marginLeft: 4 },
  logoutList: { marginTop: 28 },
  logoutText: { ...theme.typography.section, color: colors.danger, marginLeft: 14 },
});
