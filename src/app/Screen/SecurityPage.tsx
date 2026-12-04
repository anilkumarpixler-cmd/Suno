import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Header } from '@/components/Common/header';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import type { ServerLogin } from '@/services/authApi';
import { getServerLoginHistory } from '@/services/authSession';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';

// The account's logins still going on OTHER phones, last known per account: the card opens with
// them at once (no "Checking…" flash every visit) and is updated from the server.
const lastOthers = new Map<number, ServerLogin[]>();

const TIPS = [
  "Don't share your password with anyone.",
  'Tap "Not my device" on a login alert you don\'t know.',
  'Not sure? Change your password: other phones are logged out.',
];

/** Profile → Security: a status card (other phones logged in), the account's sign-in settings
 * (Change password, Login activity) and short tips. */
export const SecurityScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { user } = useAuth();
  const userId = user?.id;
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  // null: not known yet (first visit, or offline with nothing known).
  const [others, setOthers] = useState<ServerLogin[] | null>(
    userId !== undefined ? (lastOthers.get(userId) ?? null) : null,
  );
  const [offline, setOffline] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (userId === undefined) return;
      let live = true;
      setOthers(lastOthers.get(userId) ?? null);
      getServerLoginHistory()
        .then((logins) => {
          const found = logins.filter((login) => login.active && !login.current);
          lastOthers.set(userId, found);
          if (!live) return;
          setOthers(found);
          setOffline(false);
        })
        .catch(() => {
          if (live) setOffline(true);
        });
      return () => {
        live = false;
      };
    }, [userId]),
  );

  const openLoginActivity = () => setCurrentScreen('LoginActivity');

  const renderStatus = () => {
    if (others === null) {
      return (
        <View style={styles.statusCard}>
          <View style={[styles.statusIcon, { backgroundColor: `${colors.textMuted}1F` }]}>
            <MaterialIcons name={offline ? 'cloud-off' : 'shield'} size={24} color={colors.textMuted} />
          </View>
          <View style={styles.statusText}>
            <Text style={styles.statusTitle}>{offline ? "Can't check right now" : 'Checking your account…'}</Text>
            <Text style={styles.statusSub}>
              {offline ? 'Connect to the internet to see other phones.' : 'Looking for other phones'}
            </Text>
          </View>
        </View>
      );
    }
    if (others.length === 0) {
      return (
        <View style={[styles.statusCard, { borderColor: `${colors.success}55` }]}>
          <View style={[styles.statusIcon, { backgroundColor: `${colors.success}1F` }]}>
            <MaterialIcons name="verified-user" size={24} color={colors.success} />
          </View>
          <View style={styles.statusText}>
            <Text style={styles.statusTitle}>Your account is safe</Text>
            <Text style={styles.statusSub}>Only this phone is logged in</Text>
          </View>
        </View>
      );
    }
    const newest = others[0];
    const where = [newest.deviceName, newest.location].filter(Boolean).join(' · ');
    return (
      <View style={[styles.statusCard, { borderColor: `${colors.danger}55` }]}>
        <View style={[styles.statusIcon, { backgroundColor: `${colors.danger}1F` }]}>
          <MaterialIcons name="gpp-maybe" size={24} color={colors.danger} />
        </View>
        <View style={styles.statusText}>
          <Text style={styles.statusTitle}>
            {others.length === 1 ? '1 other phone logged in' : `${others.length} other phones logged in`}
          </Text>
          <Text style={styles.statusSub} numberOfLines={1}>
            {others.length > 1 ? `${where} and ${others.length - 1} more` : where}
          </Text>
          <Pressable
            style={({ pressed }) => [styles.reviewButton, pressed && styles.rowPressed]}
            onPress={openLoginActivity}
            accessibilityRole="button"
            accessibilityLabel="Review other logins">
            <Text style={styles.reviewLabel}>Review</Text>
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <Header title="Security" showBack onBack={() => setCurrentScreen('Profile')} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}>
        {renderStatus()}

        <Text style={[styles.sectionLabel, styles.nextSection]}>PASSWORD</Text>
        <View style={styles.list}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => setCurrentScreen('ChangePassword')}
            accessibilityRole="button"
            accessibilityLabel="Change password">
            <MaterialIcons name="lock-outline" size={22} color={colors.textMuted} />
            <Text style={styles.rowLabel}>Change password</Text>
            <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
          </Pressable>
        </View>

        <Text style={[styles.sectionLabel, styles.nextSection]}>LOGIN ACTIVITY</Text>
        <View style={styles.list}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={openLoginActivity}
            accessibilityRole="button"
            accessibilityLabel="Login activity">
            <MaterialIcons name="devices" size={22} color={colors.textMuted} />
            <Text style={styles.rowLabel}>Login activity</Text>
            <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
          </Pressable>
        </View>

        <Text style={[styles.sectionLabel, styles.nextSection]}>SECURITY TIPS</Text>
        <View style={[styles.list, styles.tips]}>
          {TIPS.map((tip) => (
            <View key={tip} style={styles.tipRow}>
              <MaterialIcons name="check-circle-outline" size={18} color={colors.primary} />
              <Text style={styles.tipText}>{tip}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default SecurityScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 16 },
  statusCard: {
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  statusIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  statusText: { flex: 1, marginLeft: 14 },
  statusTitle: { ...theme.typography.section, color: colors.textDark },
  statusSub: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
  reviewButton: {
    alignSelf: 'flex-start' as const,
    marginTop: 10,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.danger,
  },
  reviewLabel: { ...theme.typography.caption, color: '#FFFFFF', fontWeight: '700' as const },
  sectionLabel: {
    ...theme.typography.caption,
    color: colors.textMuted,
    letterSpacing: 0.8,
    marginTop: 12,
    marginBottom: 8,
    marginLeft: 4,
  },
  nextSection: { marginTop: 28 },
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
  rowLabel: { ...theme.typography.section, color: colors.textDark, marginLeft: 14, flex: 1 },
  tips: { paddingVertical: 6 },
  tipRow: {
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  tipText: { ...theme.typography.caption, color: colors.textDark, marginLeft: 10, flex: 1 },
});
