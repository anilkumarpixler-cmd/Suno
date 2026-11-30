import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAccountSwitcher } from '@/hooks/useAccountSwitcher';
import { ConfirmModal } from '@/modal/confirmModal';
import { AuthError } from '@/services/authApi';
import { deactivateAccount } from '@/services/authSession';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { makeFormPageStyles } from './AccountEditPage';

// The row's badge colour on My account.
export const DEACTIVATE_AMBER = '#F59E0B';

const POINTS: { icon: keyof typeof MaterialIcons.glyphMap; text: string }[] = [
  { icon: 'schedule', text: "Your account is paused for 7 days and you're logged out on all your phones." },
  { icon: 'mic-none', text: 'Your voices and stories are kept.' },
  { icon: 'login', text: 'Log in again any time to come back.' },
];

/** My account → Account management → Deactivate account. */
export const DeactivateAccountScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { logoutCurrent } = useAccountSwitcher();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [working, setWorking] = useState(false);

  // The server ends every login of the account (other phones too); this one then logs out.
  const handleDeactivate = () => {
    setConfirmVisible(false);
    setWorking(true);
    deactivateAccount()
      .then(() => logoutCurrent('Account deactivated.'))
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

  return (
    <SafeAreaView style={styles.container}>
      <Header title="Deactivate account" showBack onBack={() => setCurrentScreen('AccountManagement')} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.infoCard}>
          <View style={styles.infoHead}>
            <View style={[styles.badge, { backgroundColor: `${DEACTIVATE_AMBER}1F` }]}>
              <MaterialIcons name="pause-circle-outline" size={22} color={DEACTIVATE_AMBER} />
            </View>
            <Text style={styles.infoTitle}>Take a break for 7 days</Text>
          </View>
          {POINTS.map((point) => (
            <View key={point.text} style={styles.point}>
              <MaterialIcons name={point.icon} size={20} color={colors.textMuted} />
              <Text style={styles.pointText}>{point.text}</Text>
            </View>
          ))}
        </View>

        <Pressable
          style={({ pressed }) => [styles.button, working && styles.buttonDisabled, pressed && styles.pressed]}
          onPress={() => setConfirmVisible(true)}
          disabled={working}
          accessibilityRole="button"
          accessibilityState={{ disabled: working, busy: working }}
          accessibilityLabel="Deactivate">
          {working ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={styles.buttonText}>Deactivate</Text>
          )}
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}
          onPress={() => setCurrentScreen('AccountManagement')}
          accessibilityRole="button"
          accessibilityLabel="Cancel">
          <Text style={styles.outlineText}>Cancel</Text>
        </Pressable>
      </ScrollView>
      <ConfirmModal
        visible={confirmVisible}
        title="Deactivate your account?"
        message="You'll be logged out on all your phones. Log in again any time to come back."
        confirmLabel="Deactivate"
        confirmVariant="primary"
        onCancel={() => setConfirmVisible(false)}
        onConfirm={handleDeactivate}
      />
    </SafeAreaView>
  );
};

export default DeactivateAccountScreen;

/** The info card and buttons, also used by Delete account. */
export const makeAccountActionStyles = (colors: ThemeColors) => ({
  ...makeFormPageStyles(colors),
  infoCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    padding: 16,
  },
  infoHead: { flexDirection: 'row' as const, alignItems: 'center' as const, marginBottom: 6 },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  infoTitle: { ...theme.typography.cardTitle, color: colors.textDark, marginLeft: 12, flex: 1 },
  point: { flexDirection: 'row' as const, alignItems: 'flex-start' as const, marginTop: 12 },
  pointText: { ...theme.typography.body, color: colors.textMuted, marginLeft: 12, flex: 1 },
  outlineButton: {
    minHeight: 54,
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  outlineText: { ...theme.typography.section, color: colors.textDark },
});

const makeStyles = makeAccountActionStyles;
