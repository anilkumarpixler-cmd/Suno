import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { useApp } from '@/Context/AppContext';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';

/** Profile → Security: the account's sign-in settings (for now: Change password). */
export const SecurityScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();

  return (
    <SafeAreaView style={styles.container}>
      <Header title="Security" showBack onBack={() => setCurrentScreen('Profile')} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.sectionLabel}>PASSWORD</Text>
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
      </ScrollView>
    </SafeAreaView>
  );
};

export default SecurityScreen;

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
});
