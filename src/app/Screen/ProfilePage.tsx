import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TopSafeView } from '@/components/Common/TopSafeView';
import { ActiveDot } from '@/components/Common/ActiveDot';import { Header } from '@/components/Common/header';
import { UserAvatar } from '@/components/Common/UserAvatar';
import { ConnectionState, useApp, VoicesStatus } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { APP_VERSION } from '@/constants/appInfo';
import { useAccountSwitcher } from '@/hooks/useAccountSwitcher';
import { type AvatarOrigin, AvatarViewerModal } from '@/modal/avatarViewerModal';
import { ConfirmModal } from '@/modal/confirmModal';
import { formatDays, formatTime, SleepModeSettings } from '@/services/sleepMode';
import { accents, theme, ThemeColors } from '@/Theme/Index';
import { appearanceLabel, useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { RootScreen } from '@/Types';

export type SettingIcon =
  | 'globe'
  | 'moon'
  | 'microphone'
  | 'lock'
  | 'shield'
  | 'sun'
  | 'device'
  | 'info'
  | 'help';

const SETTING_ICONS: Record<SettingIcon, keyof typeof MaterialIcons.glyphMap> = {
  info: 'info-outline',
  help: 'help-outline',
  globe: 'language',
  moon: 'dark-mode',
  sun: 'light-mode',
  microphone: 'mic',
  lock: 'lock',
  shield: 'security',
  device: 'smartphone',
};

const YELLOW_ICON = '#F5C84B';

export const IconContainer: React.FC<{ icon: SettingIcon }> = ({ icon }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const isYellow = icon === 'moon' || icon === 'lock' || icon === 'sun';

  return (
    <View style={styles.iconContainer} accessible accessibilityLabel={`${icon} icon`}>
      <MaterialIcons
        name={SETTING_ICONS[icon]}
        size={26}
        color={isYellow ? YELLOW_ICON : colors.textDark}
      />
    </View>
  );
};

interface ProfileCardProps {
  name: string;
  /** Second line under the name (the signed-in user's email). */
  detail: string;
  avatar: string;
  /** The profile photo's server path, if any (else the first letter `avatar`). */
  avatarPath?: string | null;
  onEdit: () => void;
}

export const ProfileCard: React.FC<ProfileCardProps> = ({ name, detail, avatar, avatarPath, onEdit }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  // Long press on the avatar (only with a photo): the photo full size, growing out of the avatar.
  const [viewing, setViewing] = useState(false);
  const [origin, setOrigin] = useState<AvatarOrigin | null>(null);
  const avatarRef = useRef<View>(null);
  const openPhoto = () => {
    const avatarView = avatarRef.current;
    if (!avatarView) {
      setOrigin(null);
      setViewing(true);
      return;
    }
    avatarView.measureInWindow((x, y, width, height) => {
      setOrigin(width > 0 ? { x, y, width, height } : null);
      setViewing(true);
    });
  };

  return (
    <View style={styles.profileCard}>
      {/* The avatar row opens the account page (My account). Two buttons side by side, never one
          inside the other: on web each Pressable is a real <button>, and a button inside a button
          is an error. */}
      <View style={styles.profileRow}>
        <Pressable
          ref={avatarRef}
          onPress={onEdit}
          onLongPress={avatarPath ? openPhoto : undefined}
          delayLongPress={350}
          accessibilityRole="button"
          accessibilityLabel="Profile photo, open account details"
          accessibilityHint={avatarPath ? 'Long press to see your photo' : undefined}>
          <UserAvatar user={{ name: avatar, avatarPath }} style={styles.avatarCircle} textStyle={styles.avatar}>
            {/* The account in use (as on Home's avatar). */}
            <ActiveDot size={14} ringColor={colors.cardBg} />
          </UserAvatar>
        </Pressable>
        <Pressable
          style={styles.profileDetailsRow}
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel={`${name}, open account details`}>
          <View style={styles.profileDetails}>
            <Text style={styles.profileName} numberOfLines={1}>
              {name}
            </Text>
            <Text style={styles.profileAge} numberOfLines={1}>
              {detail}
            </Text>
          </View>
          <View style={styles.editButton}>
            <MaterialIcons name="chevron-right" size={24} color={colors.textDark} />
          </View>
        </Pressable>
      </View>
      <AvatarViewerModal
        visible={viewing}
        name={name}
        avatarPath={avatarPath}
        origin={origin}
        onClose={() => setViewing(false)}
      />
    </View>
  );
};

export const SectionTitle: React.FC<{ children: string }> = ({ children }) => {
  const styles = useThemedStyles(makeStyles);
  return <Text style={styles.sectionTitle}>{children}</Text>;
};

interface SettingsCardProps {
  title: string;
  subtitle: string;
  icon: SettingIcon;
  onPress: () => void;
}

export const SettingsCard: React.FC<SettingsCardProps> = ({ title, subtitle, icon, onPress }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  return (
    <Pressable
      style={styles.settingsCard}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}>
      <IconContainer icon={icon} />
      <View style={styles.settingDetails}>
        <Text style={styles.settingTitle}>{title}</Text>
        <Text style={styles.settingSubtitle}>{subtitle}</Text>
      </View>
      <MaterialIcons name="chevron-right" size={26} color={colors.textDark} style={styles.chevron} />
    </Pressable>
  );
};

const settings: Array<{
  id: string;
  title: string;
  subtitle: string;
  icon: SettingIcon;
  destination?: RootScreen;
}> = [
  { id: 'language', title: 'Language', subtitle: 'Hindi + English', icon: 'globe' },
  { id: 'sleepTimer', title: 'Sleep timer', subtitle: 'Off', icon: 'moon', destination: 'SleepTimer' },
  // Subtitle is the live count from the server's voice list (see familyVoicesLabel).
  { id: 'familyVoices', title: 'Family voices', subtitle: '', icon: 'microphone', destination: 'Voices' },
  { id: 'security', title: 'Security', subtitle: 'Change password', icon: 'shield', destination: 'Security' },
  { id: 'privacy', title: 'Privacy', subtitle: 'Manage recordings', icon: 'lock', destination: 'Privacy' },
  { id: 'help', title: 'Help & Support', subtitle: 'FAQs and contact', icon: 'help', destination: 'Help' },
  { id: 'about', title: 'About Suno', subtitle: `Version ${APP_VERSION}`, icon: 'info', destination: 'About' },
];

const sleepModeLabel = (settings: SleepModeSettings) =>
  settings.enabled
    ? `${formatTime(settings.startMinutes)} – ${formatTime(settings.endMinutes)} · ${formatDays(settings.days)}`
    : 'Off';

/** Live count, e.g. "2 voices"; no "0 voices" while the list is still loading or the server is down. */
const familyVoicesLabel = (count: number, status: VoicesStatus, connection: ConnectionState) => {
  if (status === 'loading' && count === 0) return 'Loading…';
  if (status === 'offline' && count === 0) {
    return connection === 'noNetwork' ? 'No network connection' : 'Server not connected';
  }
  return `${count} ${count === 1 ? 'voice' : 'voices'}`;
};

export const ProfileScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen, sleepMode, voices, voicesStatus, connection } = useApp();
  const { user, accounts } = useAuth();
  // Switching is a long press on the Home avatar; Profile adds an account and logs out of one
  // (the same Log out as My account).
  const { addAccount, logoutCurrent, logoutMessage } = useAccountSwitcher();
  const { mode, scheme, accent, colors } = useAppTheme();
  const styles = useThemedStyles(makeStyles);
  const [logoutVisible, setLogoutVisible] = useState(false);

  const name = user?.name || 'Your account';

  const handleLogout = () => {
    setLogoutVisible(false);
    logoutCurrent();
  };

  return (
    <TopSafeView style={styles.container}>
      <Header title="Profile" showBack onBack={() => setCurrentScreen('Home')} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}>
        <ProfileCard
          name={name}
          detail={user?.email ?? ''}
          avatar={name.charAt(0).toUpperCase()}
          avatarPath={user?.avatarPath}
          onEdit={() => setCurrentScreen('Account')}
        />
        <SectionTitle>Settings</SectionTitle>
        <SettingsCard
          title="Appearance"
          subtitle={`${appearanceLabel(mode)} · ${scheme === 'dark' ? 'Dark' : 'Light'} · ${accents[accent].label}`}
          icon={scheme === 'dark' ? 'moon' : 'sun'}
          onPress={() => setCurrentScreen('Appearance')}
        />
        {settings.map((setting) => (
          <SettingsCard
            key={setting.id}
            title={setting.title}
            subtitle={
              setting.id === 'sleepTimer'
                ? sleepModeLabel(sleepMode)
                : setting.id === 'familyVoices'
                  ? familyVoicesLabel(voices.length, voicesStatus, connection)
                  : setting.subtitle
            }
            icon={setting.icon}
            onPress={() => {
              if (setting.destination) {
                setCurrentScreen(setting.destination);
              }
            }}
          />
        ))}
        {/* End of the settings: Add Account, then Log out (same button, accent color). */}
        <Pressable
          style={styles.addAccountButton}
          onPress={addAccount}
          accessibilityRole="button"
          accessibilityLabel="Add account"
          accessibilityHint={
            accounts.length > 1 ? 'Long press your avatar on Home to switch account' : undefined
          }>
          <MaterialIcons name="person-add" size={22} color={colors.primary} />
          <Text style={styles.addAccountText}> Add Account</Text>
        </Pressable>
        <Pressable
          style={styles.logoutButton}
          onPress={() => setLogoutVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Log out">
          <MaterialIcons name="logout" size={22} color={colors.danger} />
          <Text style={styles.logoutText}>Logout</Text>
        </Pressable>
      </ScrollView>
      <ConfirmModal
        visible={logoutVisible}
        title="Log out?"
        message={logoutMessage}
        confirmLabel="Log out"
        onCancel={() => setLogoutVisible(false)}
        onConfirm={handleLogout}
      />
    </TopSafeView>
  );
};

export default ProfileScreen;

export const SettingsPlaceholderScreen: React.FC<{ title: string }> = ({ title }) => {
  const { setCurrentScreen } = useApp();
  const styles = useThemedStyles(makeStyles);

  return (
    <SafeAreaView style={styles.container}>
      <Header title={title} showBack onBack={() => setCurrentScreen('Profile')} />
      <View style={styles.placeholder}>
        <Text style={styles.placeholderTitle}>{title}</Text>
        <Text style={styles.placeholderText}>This setting will be available here.</Text>
      </View>
    </SafeAreaView>
  );
};

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 16 },
  profileCard: {
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  profileRow: {
    minHeight: 90,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  avatar: { fontSize: 27 ,color: colors.primary,fontWeight: 'bold' as const},
  // Name, email and chevron: the rest of the row (full height, so the whole row stays tappable).
  profileDetailsRow: {
    flex: 1,
    alignSelf: 'stretch' as const,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    marginLeft: 14,
  },
  profileDetails: { flex: 1 },
  profileName: { ...theme.typography.cardTitle, color: colors.textDark },
  profileAge: { ...theme.typography.body, color: colors.textMuted, marginTop: 4 },
  editButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.cardBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    shadowColor: colors.textDark,
    shadowOpacity: 0.08,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  // The Log out button's shape in the accent color (the last card's margin is above it).
  addAccountButton: {
    minHeight: 56,
    marginTop: 6,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.cardBg,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  addAccountText: { ...theme.typography.section, color: colors.primary, marginLeft: 8 },
  sectionTitle: {
    color: colors.textDark,
    ...theme.typography.section,
    marginTop: 32,
    marginBottom: 14,
  },
  settingsCard: {
    minHeight: 88,
    marginBottom: 13,
    paddingHorizontal: 18,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  iconContainer: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  settingDetails: { flex: 1, marginLeft: 16 },
  settingTitle: { ...theme.typography.section, color: colors.textDark },
  settingSubtitle: { ...theme.typography.body, color: colors.textMuted, marginTop: 4 },
  chevron: { marginLeft: 10 },
  logoutButton: {
    minHeight: 56,
    marginTop: 19,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.cardBg,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  logoutText: { ...theme.typography.section, color: colors.danger, marginLeft: 8 },
  placeholder: { flex: 1, alignItems: 'center' as const, justifyContent: 'center' as const, padding: 20 },
  placeholderTitle: { ...theme.typography.cardTitle, color: colors.textDark },
  placeholderText: { ...theme.typography.body, color: colors.textMuted, marginTop: 8 },
});
