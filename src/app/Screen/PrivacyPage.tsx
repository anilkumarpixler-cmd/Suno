import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { RootScreen } from '@/Types';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';

type IconName = keyof typeof MaterialIcons.glyphMap;

// The badge colours, as on My account: theme colour, blue, red; plus amber for permissions.
const ACCOUNT_BLUE = '#3B82F6';
const PERMISSIONS_AMBER = '#F59E0B';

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

/** A row at the bottom of a card that opens another page (`destination`) or does `onPress`. */
const ActionRow: React.FC<{
  icon: IconName;
  label: string;
  destination?: RootScreen;
  onPress?: () => void;
}> = ({ icon, label, destination, onPress }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const { setCurrentScreen } = useApp();
  return (
    <>
      <View style={styles.divider} />
      <Pressable
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        onPress={onPress ?? (() => destination && setCurrentScreen(destination))}
        accessibilityRole="button"
        accessibilityLabel={label}>
        <MaterialIcons name={icon} size={22} color={colors.textMuted} />
        <Text style={styles.rowLabel}>{label}</Text>
        <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
      </Pressable>
    </>
  );
};

/** Profile → Privacy: what Suno keeps, its permissions and how to remove your data, in five short
 * cards. */
export const PrivacyScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen, backTargets } = useApp();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();

  return (
    <SafeAreaView style={styles.container}>
      {/* Back where it was opened from: Profile or About. */}
      <Header title="Privacy" showBack onBack={() => setCurrentScreen(backTargets.Privacy)} />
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
          icon="place"
          color={colors.success}
          title="Logins & location"
          text="Each login saves its device and, if you allow it, the city — never your exact position.">
          <ActionRow icon="devices" label="Login activity" destination="LoginActivity" />
        </InfoCard>

        <InfoCard
          icon="lock-outline"
          color={PERMISSIONS_AMBER}
          title="App permissions"
          text="Microphone for family voices, notifications for login alerts, location for the login city. Change them any time.">
          <ActionRow
            icon="settings"
            label="Open settings"
            onPress={() => {
              Linking.openSettings().catch(() => showToast("Couldn't open Settings", 'error'));
            }}
          />
        </InfoCard>

        <InfoCard
          icon="delete-outline"
          color={colors.danger}
          title="Delete my data"
          text="Delete a voice on the Voices page, old logins in Login activity, or your whole account in Account management.">
          <ActionRow icon="manage-accounts" label="Account management" destination="AccountManagement" />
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
