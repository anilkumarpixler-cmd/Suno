import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { APP_AUTHOR, APP_NAME, APP_VERSION } from '@/constants/appInfo';
import { STORY_ALBUMS } from '@/Data/albums';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { DetailRow } from './AccountPage';
import { SectionTitle } from './ProfilePage';

const APP_ICON = require('../../../assets/images/new icon.png');

const FEATURES: Array<{ icon: keyof typeof MaterialIcons.glyphMap; text: string }> = [
  { icon: 'mic', text: 'Record family voices' },
  {
    icon: 'auto-awesome',
    text: `Create stories in ${STORY_ALBUMS.map((album) => album.language).join(', ')}`,
  },
  { icon: 'headphones', text: 'Listen in a family voice or System Voice' },
  { icon: 'library-music', text: 'Albums by language' },
  { icon: 'bedtime', text: 'Sleep timer for bedtime' },
];

/** About Suno (Profile → About Suno): the app, what it does and this build's details. */
export const AboutScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const styles = useThemedStyles(makeStyles);

  return (
    <SafeAreaView style={styles.container}>
      <Header title="About" showBack onBack={() => setCurrentScreen('Profile')} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]} showsVerticalScrollIndicator={false}>
        <View style={styles.hero} accessible accessibilityLabel={`${APP_NAME}, version ${APP_VERSION}`}>
          <Image source={APP_ICON} style={styles.icon} contentFit="contain" />
          <Text style={styles.appName}>{APP_NAME}</Text>
          <Text style={styles.version}>Version {APP_VERSION}</Text>
          <Text style={styles.tagline}>Stories in the voices they love.</Text>
        </View>

        <SectionTitle>What you can do</SectionTitle>
        <View style={styles.list}>
          {FEATURES.map((feature, index) => (
            <View key={feature.text}>
              {index > 0 ? <View style={styles.divider} /> : null}
              <View style={styles.featureRow} accessible accessibilityLabel={feature.text}>
                <MaterialIcons name={feature.icon} size={22} color={colors.primary} />
                <Text style={styles.featureText}>{feature.text}</Text>
              </View>
            </View>
          ))}
        </View>

        <SectionTitle>App info</SectionTitle>
        <View style={styles.list}>
          <DetailRow icon="info-outline" label="Version" value={APP_VERSION} />
          <View style={styles.divider} />
          <DetailRow icon="code" label="Made by" value={APP_AUTHOR} />
          <View style={styles.divider} />
          <DetailRow
            icon="translate"
            label="Languages"
            value={STORY_ALBUMS.map((album) => album.label).join(' · ')}
          />
          {user ? (
            <>
              <View style={styles.divider} />
              <DetailRow icon="person-outline" label="Signed in as" value={user.name} />
            </>
          ) : null}
        </View>

        <Text style={styles.footer}>Made with by {APP_AUTHOR}</Text>
      </ScrollView>
    </SafeAreaView>
  );
};

export default AboutScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 16 },
  hero: {
    alignItems: 'center' as const,
    paddingVertical: 24,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  icon: { width: 88, height: 88, borderRadius: 22 },
  appName: { ...theme.typography.cardTitle, fontSize: 22, lineHeight: 28, color: colors.textDark, marginTop: 14 },
  version: { ...theme.typography.body, color: colors.textMuted, marginTop: 4 },
  tagline: {
    ...theme.typography.body,
    color: colors.primary,
    textAlign: 'center' as const,
    marginTop: 12,
  },
  list: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    overflow: 'hidden' as const,
  },
  featureRow: {
    minHeight: 52,
    paddingHorizontal: 16,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  featureText: { ...theme.typography.body, color: colors.textDark, marginLeft: 14, flex: 1 },
  divider: { height: 1, backgroundColor: colors.borderLight, marginLeft: 52 },
  footer: {
    ...theme.typography.caption,
    color: colors.textMuted,
    textAlign: 'center' as const,
    marginTop: 24,
  },
});
