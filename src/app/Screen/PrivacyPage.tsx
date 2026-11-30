import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { useApp } from '@/Context/AppContext';
import { RootScreen } from '@/Types';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';

type IconName = keyof typeof MaterialIcons.glyphMap;

// The badge colours, as on My account: theme colour, blue, red.
const ACCOUNT_BLUE = '#3B82F6';

/** One section: a coloured round badge, the title and one or two short lines. */
const InfoCard: React.FC<{
  icon: IconName;
  color: string;
  title: string;
  text: string;
  children?: React.ReactNode;
}> = ({ icon, color, title, text, children }) => {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.card}>
      <View style={styles.cardBody} accessible accessibilityLabel={`${title}. ${text}`}>
        <View style={styles.cardHead}>
          <View style={[styles.badge, { backgroundColor: `${color}1F` }]}>
            <MaterialIcons name={icon} size={20} color={color} />
          </View>
          <Text style={styles.cardTitle}>{title}</Text>
        </View>
        <Text style={styles.cardText}>{text}</Text>
      </View>
      {children}
    </View>
  );
};

/** A row at the bottom of a card that opens another page. */
const ActionRow: React.FC<{ icon: IconName; label: string; destination: RootScreen }> = ({
  icon,
  label,
  destination,
}) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const { setCurrentScreen } = useApp();
  return (
    <>
      <View style={styles.divider} />
      <Pressable
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        onPress={() => setCurrentScreen(destination)}
        accessibilityRole="button"
        accessibilityLabel={label}>
        <MaterialIcons name={icon} size={22} color={colors.textMuted} />
        <Text style={styles.rowLabel}>{label}</Text>
        <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
      </Pressable>
    </>
  );
};

/** Profile → Privacy: what Suno keeps and how to remove it, in three short cards. */
export const PrivacyScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();

  return (
    <SafeAreaView style={styles.container}>
      <Header title="Privacy" showBack onBack={() => setCurrentScreen('Profile')} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}>
        <InfoCard
          icon="mic"
          color={colors.primary}
          title="Voice recordings"
          text="Kept on Suno's server and used only to make your family's narrator voices.">
          <ActionRow icon="mic-none" label="Manage recordings" destination="Voices" />
        </InfoCard>

        <InfoCard
          icon="person-outline"
          color={ACCOUNT_BLUE}
          title="Your account data"
          text="Your name and email. Your password is never saved as plain text, and your login stays safely on this phone."
        />

        <InfoCard
          icon="delete-outline"
          color={colors.danger}
          title="Delete my data"
          text="Delete a voice on the Voices page; Log out removes your login from this phone. To delete your account, contact support.">
          <ActionRow icon="help-outline" label="Help & Support" destination="Help" />
        </InfoCard>
      </ScrollView>
    </SafeAreaView>
  );
};

export default PrivacyScreen;

// Cards and rows as on Security / My account.
const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 16, gap: 14 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    overflow: 'hidden' as const,
  },
  cardBody: { padding: 16 },
  cardHead: { flexDirection: 'row' as const, alignItems: 'center' as const },
  badge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  cardTitle: { ...theme.typography.section, color: colors.textDark, marginLeft: 12, flex: 1 },
  // Lined up under the title (36 badge + 12 gap).
  cardText: { ...theme.typography.body, color: colors.textMuted, marginTop: 6, marginLeft: 48 },
  divider: { height: 1, backgroundColor: colors.borderLight },
  row: {
    minHeight: 52,
    paddingHorizontal: 16,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  rowPressed: { opacity: 0.6 },
  rowLabel: { ...theme.typography.section, color: colors.textDark, marginLeft: 14, flex: 1 },
});
