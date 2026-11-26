import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React from 'react';
import { Pressable, ScrollView, Text, useColorScheme, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { useApp } from '@/Context/AppContext';
import { accents, theme, THEME_ACCENTS, ThemeAccent, ThemeColors } from '@/Theme/Index';
import {
  AppearanceMode,
  appearanceLabel,
  useAppTheme,
  useThemedStyles,
} from '@/Theme/ThemeProvider';
import { SectionTitle } from './ProfilePage';

const DEFAULT_MODE: AppearanceMode = 'system';
const DEFAULT_ACCENT: ThemeAccent = 'purple';

const options: Array<{ mode: AppearanceMode; subtitle: string; icon: keyof typeof MaterialIcons.glyphMap }> = [
  { mode: 'light', subtitle: 'Bright', icon: 'light-mode' },
  { mode: 'dark', subtitle: 'For bedtime', icon: 'dark-mode' },
  { mode: 'system', subtitle: 'Follows phone', icon: 'smartphone' },
];

export const AppearanceScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { mode, setMode, scheme, accent, setAccent, colors, gradients } = useAppTheme();
  const deviceScheme = useColorScheme();
  const styles = useThemedStyles(makeStyles);

  const deviceLabel = deviceScheme === 'dark' ? 'Dark' : 'Light';
  const isDefault = mode === DEFAULT_MODE && accent === DEFAULT_ACCENT;

  const resetToDefault = () => {
    setMode(DEFAULT_MODE);
    setAccent(DEFAULT_ACCENT);
  };

  return (
    <SafeAreaView style={styles.container}>
      <Header title="Appearance" showBack onBack={() => setCurrentScreen('Profile')} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]} showsVerticalScrollIndicator={false}>
        {/* Drawn with the live theme, so it changes the moment a mode or color is picked. */}
        <View
          style={styles.previewCard}
          accessible
          accessibilityLabel={`Preview: ${scheme} mode, ${accents[accent].label} color`}>
          <LinearGradient colors={gradients.hero} style={styles.previewHero}>
            <Text style={styles.previewHeroTitle} numberOfLines={2}>
              Stories in the voices they love.
            </Text>
            <MaterialIcons name="auto-stories" size={34} color={colors.primary} />
          </LinearGradient>
          <View style={styles.previewStory}>
            <View style={styles.previewArt}>
              <MaterialIcons name="bedtime" size={20} color={colors.primary} />
            </View>
            <View style={styles.previewStoryText}>
              <Text style={styles.previewStoryTitle} numberOfLines={1}>
                The Sleepy Moon
              </Text>
              <Text style={styles.previewStoryMeta} numberOfLines={1}>
                Mummy's voice · Bedtime
              </Text>
            </View>
          </View>
          <View style={styles.previewPlayer}>
            <View style={styles.previewPlayBtn}>
              <MaterialIcons name="play-arrow" size={20} color={colors.onPrimary} />
            </View>
            <View style={styles.previewTrack}>
              <View style={styles.previewFill} />
            </View>
            <Text style={styles.previewTime}>1:24</Text>
          </View>
        </View>

        {/* Closer to the preview than the other section titles (SectionTitle's top margin). */}
        <Text style={styles.modeSectionTitle}>Mode</Text>
        {/* A settings-style list: one row per mode, a radio on the right of each. */}
        <View style={styles.modeList} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
          {options.map((option, index) => {
            const selected = option.mode === mode;
            const title = appearanceLabel(option.mode);
            const subtitle = option.mode === 'system' ? `Now ${deviceLabel}` : option.subtitle;

            return (
              <View key={option.mode}>
                {index > 0 ? <View style={styles.modeDivider} /> : null}
                <Pressable
                  style={({ pressed }) => [styles.modeRow, pressed && styles.modeRowPressed]}
                  onPress={() => setMode(option.mode)}
                  accessibilityRole="radio"
                  // Radios are read by `checked` ("checked" / "not checked"), not `selected`.
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${title}, ${subtitle}`}>
                  <View style={[styles.modeIcon, selected && styles.modeIconSelected]}>
                    <MaterialIcons
                      name={option.icon}
                      size={22}
                      color={selected ? colors.primary : colors.textDark}
                    />
                  </View>
                  <View style={styles.modeText}>
                    <Text style={[styles.modeTitle, selected && styles.modeTitleSelected]} numberOfLines={1}>
                      {title}
                    </Text>
                    <Text style={styles.modeSubtitle} numberOfLines={1}>
                      {subtitle}
                    </Text>
                  </View>
                  <MaterialIcons
                    name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
                    size={24}
                    color={selected ? colors.primary : colors.textMuted}
                  />
                </Pressable>
              </View>
            );
          })}
        </View>

        <SectionTitle>Theme color</SectionTitle>
        <View
          style={styles.swatchCard}
          accessibilityRole="radiogroup"
          accessibilityLabel="Theme color">
          {THEME_ACCENTS.map((name) => {
            const selected = name === accent;
            const { label } = accents[name];
            return (
              <Pressable
                key={name}
                style={styles.swatchItem}
                onPress={() => setAccent(name)}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={label}>
                {/* Each swatch shows its color as it looks in the current light / dark mode. */}
                <View
                  style={[
                    styles.swatch,
                    { backgroundColor: accents[name][scheme].colors.primary },
                    selected && styles.swatchSelected,
                  ]}>
                  {selected && <MaterialIcons name="check" size={20} color={colors.onPrimary} />}
                </View>
                <Text style={[styles.swatchLabel, selected && styles.swatchLabelSelected]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.caption}>Your choices are saved on this device.</Text>

        <Pressable
          style={[styles.resetBtn, isDefault && styles.resetBtnDisabled]}
          onPress={resetToDefault}
          disabled={isDefault}
          accessibilityRole="button"
          accessibilityState={{ disabled: isDefault }}
          accessibilityLabel="Reset to default: Match device and Purple">
          <MaterialIcons name="restart-alt" size={20} color={colors.primary} />
          <Text style={styles.resetText}> Reset to default</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
};

export default AppearanceScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 8 },
  previewCard: {
    padding: 10,
    gap: 8,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  previewHero: {
    borderRadius: 16,
    padding: 14,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  previewHeroTitle: { ...theme.typography.section, color: colors.textDark, flex: 1, marginRight: 8 },
  previewStory: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    padding: 10,
    borderRadius: 16,
    backgroundColor: colors.continueCard,
    borderWidth: 1,
    borderColor: colors.continueBorder,
  },
  previewArt: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.pillBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginRight: 10,
  },
  previewStoryText: { flex: 1, minWidth: 0 },
  previewStoryTitle: { ...theme.typography.section, fontSize: 15, color: colors.textDark },
  previewStoryMeta: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
  previewPlayer: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: colors.playerBg,
  },
  previewPlayBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  previewTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.sliderTrack,
    overflow: 'hidden' as const,
  },
  previewFill: { width: '40%' as const, height: '100%' as const, backgroundColor: colors.primary },
  previewTime: { ...theme.typography.caption, color: colors.playerMuted },
  modeSectionTitle: {
    ...theme.typography.section,
    color: colors.textDark,
    marginTop: 18,
    marginBottom: 12,
  },
  modeList: {
    borderRadius: 21,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    overflow: 'hidden' as const,
  },
  modeRow: {
    minHeight: 68,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  modeRowPressed: { backgroundColor: colors.pillBg },
  modeDivider: { height: 1, backgroundColor: colors.borderLight, marginLeft: 70 },
  modeIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.pillBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  modeIconSelected: { backgroundColor: colors.purpleLightBg },
  modeText: { flex: 1, minWidth: 0, marginHorizontal: 14 },
  modeTitle: { ...theme.typography.section, color: colors.textDark },
  modeTitleSelected: { color: colors.primary },
  modeSubtitle: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
  swatchCard: {
    paddingVertical: 18,
    paddingHorizontal: 8,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    flexDirection: 'row' as const,
    // Two rows of five: ten swatches don't fit in one row on a phone.
    flexWrap: 'wrap' as const,
    rowGap: 16,
    justifyContent: 'flex-start' as const,
  },
  swatchItem: { alignItems: 'center' as const, width: '20%' as const },
  swatch: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  // Ring in the text color, so it shows on any swatch in light and dark mode.
  swatchSelected: { borderWidth: 3, borderColor: colors.textDark },
  swatchLabel: { ...theme.typography.badge, color: colors.textMuted, marginTop: 8 },
  swatchLabelSelected: { color: colors.textDark },
  caption: { ...theme.typography.body, color: colors.textMuted, marginTop: 12 },
  resetBtn: {
    alignSelf: 'center' as const,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    marginTop: 20,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  resetBtnDisabled: { opacity: 0.45 },
  resetText: { ...theme.typography.section, color: colors.primary },
});
