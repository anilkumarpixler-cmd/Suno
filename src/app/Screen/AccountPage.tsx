import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { ConfirmModal } from '@/modal/confirmModal';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';

/** A settings-style row: icon and label on the left, the value on the right. */
const DetailRow: React.FC<{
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

/** The signed-in account's details (read-only: the server has no way to change them yet). */
export const AccountScreen: React.FC = () => {
  const { setCurrentScreen, closePlayer } = useApp();
  const { user, logout } = useAuth();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
//  const [logoutVisible, setLogoutVisible] = useState(false);

  const name = user?.username || '';
  const initial = (name || user?.email || '?').charAt(0).toUpperCase();

  // const handleLogout = () => {
  //   setLogoutVisible(false);
  //   closePlayer();
  //   void logout().then(() => showToast('Logged out', 'success'));
  // };

  return (
    <SafeAreaView style={styles.container}>
      <Header title="My account" showBack onBack={() => setCurrentScreen('Profile')} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.userRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
          <View style={styles.userText}>
            <Text style={styles.userName} numberOfLines={1}>
              {name || 'Your account'}
            </Text>
            {Boolean(user?.email) && (
              <Text style={styles.userEmail} numberOfLines={1}>
                {user?.email}
              </Text>
            )}
          </View>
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
          <Text style={styles.hint}>Log out and log in again to show your name.</Text>
        )}

        {/* <View style={[styles.list, styles.logoutList]}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => setLogoutVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Log out">
            <MaterialIcons name="logout" size={22} color={colors.danger} />
            <Text style={styles.logoutText}>Log out</Text>
          </Pressable>
        </View> */}
      </ScrollView>
      {/* <ConfirmModal
        visible={logoutVisible}
        title="Log out?"
        message="Are you sure you want to log out of Suno?"
        confirmLabel="Log out"
        onCancel={() => setLogoutVisible(false)}
        onConfirm={handleLogout}
      /> */}
    </SafeAreaView>
  );
};

export default AccountScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // Extra bottom space so the last row clears the mini player.
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 140 },
  userRow: { flexDirection: 'row' as const, alignItems: 'center' as const, paddingVertical: 8 },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  avatarText: { fontSize: 24, fontWeight: 'bold' as const, color: colors.primary },
  userText: { flex: 1, marginLeft: 14 },
  userName: { ...theme.typography.cardTitle, color: colors.textDark },
  userEmail: { ...theme.typography.body, color: colors.textMuted, marginTop: 2 },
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
