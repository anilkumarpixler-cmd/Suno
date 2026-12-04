import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { DraggableSheet } from '@/components/Common/DraggableSheet';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { APP_AUTHOR, APP_NAME, APP_VERSION } from '@/constants/appInfo';
import { STORY_ALBUMS } from '@/Data/albums';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { DetailRow, IconBadge, ManageRow } from './AccountPage';
import { SectionTitle } from './ProfilePage';

const APP_ICON = require('../../../assets/images/new icon.png');

type IconName = keyof typeof MaterialIcons.glyphMap;

const FEATURES: Array<{ icon: IconName; text: string }> = [
  { icon: 'mic', text: 'Record family voices' },
  {
    icon: 'auto-awesome',
    text: `Create stories in ${STORY_ALBUMS.map((album) => album.language).join(', ')}`,
  },
  { icon: 'headphones', text: 'Listen in a family voice or System Voice' },
  { icon: 'widgets', text: 'Play from the home-screen widget and lock screen' },
  { icon: 'favorite', text: 'Favorites, Recently played and search' },
  { icon: 'palette', text: 'Themes, light and dark' },
  { icon: 'security', text: 'Login alerts for your account' },
  { icon: 'bedtime', text: 'Sleep timer for bedtime' },
];

/** What's new: the latest additions (written by hand with each release). */
const WHATS_NEW: Array<{ icon: IconName; text: string }> = [
  { icon: 'photo-camera', text: 'Profile photo: take one and crop it, or pick from your gallery' },
  { icon: 'notifications', text: 'Notifications grouped by Today, Yesterday and Older' },
  { icon: 'location-on', text: 'Login alerts show the device and city' },
  { icon: 'widgets', text: 'The widget follows your app theme' },
  { icon: 'swap-horiz', text: 'A smoother tab bar' },
];

// Badge colours of the More rows (any theme colour): Help blue, Privacy green, What's new amber.
const HELP_BLUE = '#3B82F6';
const PRIVACY_GREEN = '#10B981';
const NEW_AMBER = '#F59E0B';

// How far the content sheet overlaps the bottom of the gradient top (as on My account).
const SHEET_OVERLAP = 24;

/** About Suno (Profile → About Suno): the app, what it does, links and this build's details. */
export const AboutScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { user } = useAuth();
  const { colors, scheme } = useAppTheme();
  const styles = useThemedStyles(makeStyles);
  const { top } = useSafeAreaInsets();
  const [whatsNewVisible, setWhatsNewVisible] = useState(false);
  // An account with no name: its email.
  const signedInAs = user?.name || user?.email || '';
  // The gradient runs up behind the status bar: its icons turn white while this page shows, and
  // go back to the theme's when another page opens on top or this one closes (as My account).
  useFocusEffect(
    useCallback(() => {
      StatusBar.setStyle('light');
      return () => StatusBar.setStyle(scheme === 'dark' ? 'light' : 'dark');
    }, [scheme]),
  );

  return (
    // No top safe area: the gradient fills it (its own padding keeps the header below the status bar).
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
        {/* Full gradient top, edge to edge from the status bar: the header, icon, name, version
            and tagline in white on the theme colour. */}
        <LinearGradient
          colors={[colors.primary, colors.primaryDark]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.hero, { paddingTop: top }]}>
          <Header title="About" showBack onBack={() => setCurrentScreen('Profile')} tint={colors.onPrimary} />
          <View accessible accessibilityLabel={`${APP_NAME}, version ${APP_VERSION}`} style={styles.heroInner}>
            <View style={styles.iconRing}>
              <Image source={APP_ICON} style={styles.icon} contentFit="contain" />
            </View>
            <Text style={styles.appName}>{APP_NAME}</Text>
            <Text style={styles.version}>Version {APP_VERSION}</Text>
            <Text style={styles.tagline}>Stories in the voices they love.</Text>
          </View>
        </LinearGradient>

        {/* The cards sit on a sheet in the page colour that overlaps the gradient's bottom. */}
        <View style={styles.sheet}>

        <SectionTitle>What you can do</SectionTitle>
        <View style={styles.list}>
          {FEATURES.map((feature, index) => (
            <View key={feature.text}>
              {index > 0 ? <View style={styles.divider} /> : null}
              <View style={styles.featureRow} accessible accessibilityLabel={feature.text}>
                <IconBadge icon={feature.icon} color={colors.primary} />
                <Text style={styles.featureText}>{feature.text}</Text>
              </View>
            </View>
          ))}
        </View>

        <SectionTitle>More</SectionTitle>
        <View style={styles.list}>
          <ManageRow icon="help-outline" color={HELP_BLUE} label="Help & Support" onPress={() => setCurrentScreen('Help')} />
          <View style={styles.divider} />
          <ManageRow icon="lock-outline" color={PRIVACY_GREEN} label="Privacy" onPress={() => setCurrentScreen('Privacy')} />
          <View style={styles.divider} />
          <ManageRow icon="new-releases" color={NEW_AMBER} label="What's new" onPress={() => setWhatsNewVisible(true)} />
        </View>

        <SectionTitle>App info</SectionTitle>
        <View style={styles.list}>
          <DetailRow icon="info-outline" label="Version" value={APP_VERSION} />
          <View style={styles.infoDivider} />
          <DetailRow icon="code" label="Made by" value={APP_AUTHOR} />
          <View style={styles.infoDivider} />
          <DetailRow
            icon="translate"
            label="Languages"
            value={STORY_ALBUMS.map((album) => album.label).join(' · ')}
          />
          {signedInAs ? (
            <>
              <View style={styles.infoDivider} />
              <DetailRow icon="person-outline" label="Signed in as" value={signedInAs} />
            </>
          ) : null}
        </View>

        <Text style={styles.footer}>Made with ❤️ by {APP_AUTHOR}</Text>
        </View>
      </ScrollView>

      {/* What's new: the latest additions, and a Close button like the photo sheet's Cancel. */}
      <DraggableSheet
        visible={whatsNewVisible}
        onClose={() => setWhatsNewVisible(false)}
        top={(closeThen) => (
          <>
            <Text style={styles.sheetTitle}>What&apos;s new</Text>
            {WHATS_NEW.map((item) => (
              <View key={item.text} style={styles.newRow} accessible accessibilityLabel={item.text}>
                <IconBadge icon={item.icon} color={colors.primary} />
                <Text style={styles.featureText}>{item.text}</Text>
              </View>
            ))}
            <Pressable
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
              onPress={() => closeThen(() => undefined)}
              accessibilityRole="button"
              accessibilityLabel="Close">
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </>
        )}
      />
    </SafeAreaView>
  );
};

export default AboutScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  hero: { paddingBottom: 28 + SHEET_OVERLAP },
  heroInner: { alignItems: 'center' as const, paddingTop: 8, paddingHorizontal: 20 },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  sheet: {
    marginTop: -SHEET_OVERLAP,
    paddingHorizontal: 20,
    paddingTop: 4,
    borderTopLeftRadius: SHEET_OVERLAP,
    borderTopRightRadius: SHEET_OVERLAP,
    backgroundColor: colors.background,
  },
  // A soft white ring around the icon, so it stands out on any theme colour.
  iconRing: {
    padding: 6,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  icon: { width: 88, height: 88, borderRadius: 22 },
  appName: { ...theme.typography.cardTitle, fontSize: 22, lineHeight: 28, color: colors.onPrimary, marginTop: 14 },
  version: { ...theme.typography.body, color: colors.onPrimary, opacity: 0.8, marginTop: 4 },
  tagline: {
    ...theme.typography.body,
    color: colors.onPrimary,
    opacity: 0.9,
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
    minHeight: 56,
    paddingHorizontal: 16,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  featureText: { ...theme.typography.body, color: colors.textDark, marginLeft: 14, flex: 1 },
  // Under a badge row the line starts where the label does (16 + 36 + 14); App info's plain
  // icons: 52.
  divider: { height: 1, backgroundColor: colors.borderLight, marginLeft: 66 },
  infoDivider: { height: 1, backgroundColor: colors.borderLight, marginLeft: 52 },
  footer: {
    ...theme.typography.caption,
    color: colors.textMuted,
    textAlign: 'center' as const,
    marginTop: 24,
  },
  sheetTitle: { ...theme.typography.cardTitle, color: colors.textDark, marginBottom: 8 },
  newRow: { minHeight: 54, flexDirection: 'row' as const, alignItems: 'center' as const },
  closeButton: {
    minHeight: 50,
    marginTop: 14,
    borderRadius: 16,
    backgroundColor: colors.pillBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  closeText: { ...theme.typography.section, fontWeight: '700' as const, color: colors.textDark },
  pressed: { opacity: 0.6 },
});
