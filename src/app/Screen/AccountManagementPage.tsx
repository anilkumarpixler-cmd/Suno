import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { useApp } from '@/Context/AppContext';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { DEACTIVATE_AMBER } from './DeactivateAccountPage';

/** One action as its own card: coloured badge, title, a short explanation and an arrow. */
const ActionCard: React.FC<{
  icon: keyof typeof MaterialIcons.glyphMap;
  color: string;
  title: string;
  text: string;
  /** Delete: a light red tint, so it reads as the serious one. */
  danger?: boolean;
  onPress: () => void;
}> = ({ icon, color, title, text, danger = false, onPress }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        danger && { backgroundColor: `${colors.danger}0F`, borderColor: `${colors.danger}40` },
        pressed && styles.pressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${text}`}>
      <View style={[styles.badge, { backgroundColor: `${color}1F` }]}>
        <MaterialIcons name={icon} size={24} color={color} />
      </View>
      <View style={styles.cardText}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardBody}>{text}</Text>
      </View>
      <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
    </Pressable>
  );
};

/** My account → Account management: Deactivate account and Delete account, each its own page. */
export const AccountManagementScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen, backTargets } = useApp();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();

  return (
    <SafeAreaView style={styles.container}>
      {/* Back where it was opened from: My account, or Privacy (Delete my data). */}
      <Header
        title="Account management"
        showBack
        onBack={() => setCurrentScreen(backTargets.AccountManagement)}
      />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}>
        <ActionCard
          icon="pause-circle-outline"
          color={DEACTIVATE_AMBER}
          title="Deactivate account"
          text="Pause your account for 7 days. Log in again to come back; your voices and stories stay."
          onPress={() => setCurrentScreen('DeactivateAccount')}
        />
        <ActionCard
          icon="delete-outline"
          color={colors.danger}
          title="Delete account"
          text="Deleted permanently after 7 days. Log in before then to cancel."
          danger
          onPress={() => setCurrentScreen('DeleteAccount')}
        />
      </ScrollView>
    </SafeAreaView>
  );
};

export default AccountManagementScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 16, gap: 12 },
  // As the other cards (My account, Privacy): page card colour, thin border, radius 16.
  card: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  pressed: { opacity: 0.7 },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  cardText: { flex: 1, marginHorizontal: 14 },
  cardTitle: { ...theme.typography.cardTitle, color: colors.textDark },
  cardBody: { ...theme.typography.body, color: colors.textMuted, marginTop: 4 },
});
