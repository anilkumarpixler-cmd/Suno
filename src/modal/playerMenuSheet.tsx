import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { DraggableSheet } from '../components/Common/DraggableSheet';
import { StoryArt } from '../components/Common/StoryArt';
import type { Story } from '../Types';
import { theme, ThemeColors } from '../Theme/Index';
import { useAppTheme, useThemedStyles } from '../Theme/ThemeProvider';

// The red of Now Playing's heart when the story is a favourite.
const FAVORITE_RED = '#FF4D6D';

type PlayerMenuSheetProps = {
  visible: boolean;
  story: Story;
  /** The second line under the title, e.g. "Bedtime · Mummy's voice". */
  storyDetail: string;
  /** The Sleep timer row's value, e.g. "9:00 PM – 7:00 AM" or "Off". */
  sleepLabel: string;
  /** The stories after this one in the list being played (shown at full height). */
  upNext: Story[];
  /** Repeat (the same setting as the player's Repeat button) and Shuffle, toggled in place. */
  isRepeat: boolean;
  isShuffle: boolean;
  onToggleRepeat: () => void;
  onToggleShuffle: () => void;
  onClose: () => void;
  onFavorites: () => void;
  onRecent: () => void;
  onAlbums: () => void;
  onSleepTimer: () => void;
  onToggleFavorite: () => void;
  /** Opens the phone's share sheet with the story (after the sheet slid away). */
  onShare: () => void;
  onPlayStory: (story: Story) => void;
};

type RowProps = {
  icon: keyof typeof MaterialIcons.glyphMap;
  iconColor?: string;
  label: string;
  value?: string;
  /** A › at the end: the row opens a page. */
  opensPage?: boolean;
  /** An on / off row (Repeat, Shuffle): a toggle switch at the end. */
  toggled?: boolean;
  onPress: () => void;
};

/** One action row. Outside PlayerMenuSheet on purpose: Now Playing redraws ~4×/s while a story
 * plays, and a component made inside the render would be rebuilt on each, losing taps. */
const MenuRow = ({ icon, iconColor, label, value, opensPage, toggled, onPress }: RowProps) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const isToggle = toggled !== undefined;
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={onPress}
      accessibilityRole={isToggle ? 'switch' : 'button'}
      accessibilityState={isToggle ? { checked: toggled } : undefined}
      accessibilityLabel={value ? `${label}, ${value}` : label}>
      <MaterialIcons name={icon} size={24} color={iconColor ?? colors.primary} />
      <Text style={styles.rowLabel}>{label}</Text>
      {value ? (
        <Text style={styles.rowValue} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {/* The whole row toggles too; the switch shows the state (accent colour when on). */}
      {isToggle ? (
        <Switch
          value={toggled}
          onValueChange={onPress}
          trackColor={{ false: colors.borderLight, true: colors.primary }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={colors.borderLight}
          accessible={false}
          importantForAccessibility="no"
        />
      ) : null}
      {opensPage ? <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} /> : null}
    </Pressable>
  );
};

/** Now Playing ⋮: opens at half (the story and its 4 actions); drag up for full height (Up next),
 * down to go back to half or to close (DraggableSheet). */
export const PlayerMenuSheet = ({
  visible,
  story,
  storyDetail,
  sleepLabel,
  upNext,
  isRepeat,
  isShuffle,
  onToggleRepeat,
  onToggleShuffle,
  onClose,
  onFavorites,
  onRecent,
  onAlbums,
  onSleepTimer,
  onToggleFavorite,
  onShare,
  onPlayStory,
}: PlayerMenuSheetProps) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();

  return (
    <DraggableSheet
      visible={visible}
      onClose={onClose}
      // The rows that open a page let the sheet slide away first (closeThen), then go.
      top={(closeThen) => (
        <>
          <View style={styles.storyRow}>
            <View style={styles.storyArt}>
              <StoryArt category={story.category} emoji={story.artwork} size={26} />
            </View>
            <View style={styles.storyText}>
              <Text style={styles.storyTitle} numberOfLines={1}>
                {story.title}
              </Text>
              <Text style={styles.storyDetail} numberOfLines={1}>
                {storyDetail}
              </Text>
            </View>
          </View>
          <View style={styles.divider} />
          {/* Toggled in place: the sheet stays open. The icon is muted while Off. */}
          <MenuRow
            icon={isRepeat ? 'repeat-one' : 'repeat'}
            iconColor={isRepeat ? colors.primary : colors.textMuted}
            label="Repeat"
            toggled={isRepeat}
            onPress={onToggleRepeat}
          />
          <MenuRow
            icon="shuffle"
            iconColor={isShuffle ? colors.primary : colors.textMuted}
            label="Shuffle"
            toggled={isShuffle}
            onPress={onToggleShuffle}
          />
          <MenuRow icon="favorite" label="Favorites" opensPage onPress={() => closeThen(onFavorites)} />
          <MenuRow icon="history" label="Recently played" opensPage onPress={() => closeThen(onRecent)} />
          <MenuRow icon="library-music" label="Albums" opensPage onPress={() => closeThen(onAlbums)} />
          <MenuRow
            icon="bedtime"
            label="Sleep timer"
            value={sleepLabel}
            opensPage
            onPress={() => closeThen(onSleepTimer)}
          />
          <MenuRow
            icon={story.isFavorite ? 'favorite' : 'favorite-border'}
            iconColor={story.isFavorite ? FAVORITE_RED : colors.primary}
            label={story.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            onPress={onToggleFavorite}
          />
          <MenuRow icon="share" label="Share story" onPress={() => closeThen(onShare)} />
        </>
      )}>
      {(_closeThen, inScroll) => {
        // Portrait: seen once dragged up to full, its own scrolling list. Landscape (inScroll):
        // part of the sheet's one scrolling body, so just the rows (no flex, no inner scroll).
        const List = inScroll ? View : ScrollView;
        return (
      <View style={[styles.upNext, inScroll && styles.upNextInScroll]}>
        <Text style={styles.sectionTitle}>Up next</Text>
        {upNext.length === 0 ? (
          <Text style={styles.emptyText}>No more stories in this list.</Text>
        ) : (
          <List style={inScroll ? undefined : styles.upNextList} showsVerticalScrollIndicator={false}>
            {upNext.map((next) => (
              <Pressable
                key={next.id}
                style={({ pressed }) => [styles.nextRow, pressed && styles.rowPressed]}
                onPress={() => onPlayStory(next)}
                accessibilityRole="button"
                accessibilityLabel={`Play ${next.title}`}>
                <View style={styles.nextArt}>
                  <StoryArt category={next.category} emoji={next.artwork} size={22} />
                </View>
                <View style={styles.storyText}>
                  <Text style={styles.nextTitle} numberOfLines={1}>
                    {next.title}
                  </Text>
                  <Text style={styles.storyDetail} numberOfLines={1}>
                    {next.category}
                  </Text>
                </View>
                <MaterialIcons name="play-arrow" size={24} color={colors.primary} />
              </Pressable>
            ))}
          </List>
        )}
      </View>
        );
      }}
    </DraggableSheet>
  );
};

const makeStyles = (colors: ThemeColors) => ({
  storyRow: { flexDirection: 'row' as const, alignItems: 'center' as const, paddingBottom: 12 },
  storyArt: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    overflow: 'hidden' as const,
  },
  storyText: { flex: 1, minWidth: 0, marginLeft: 12 },
  storyTitle: { ...theme.typography.section, color: colors.textDark },
  storyDetail: { ...theme.typography.caption, color: colors.textMuted, marginTop: 3 },
  divider: { height: 1, backgroundColor: colors.borderLight, marginBottom: 4 },
  row: {
    minHeight: 54,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: 12,
  },
  rowPressed: { opacity: 0.6 },
  rowLabel: { ...theme.typography.section, color: colors.textDark, marginLeft: 14, flex: 1 },
  rowValue: {
    ...theme.typography.body,
    color: colors.textMuted,
    marginLeft: 12,
    flexShrink: 1,
    maxWidth: '50%' as const,
  },
  upNext: {
    flex: 1,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    marginTop: 8,
    paddingTop: 16,
  },
  sectionTitle: { ...theme.typography.section, color: colors.textDark, marginBottom: 8 },
  emptyText: { ...theme.typography.body, color: colors.textMuted },
  upNextList: { flex: 1 },
  // Inside the sheet's one scrolling body (landscape): its natural height.
  upNextInScroll: { flex: 0 },
  nextRow: { minHeight: 60, flexDirection: 'row' as const, alignItems: 'center' as const },
  nextArt: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    overflow: 'hidden' as const,
  },
  nextTitle: { ...theme.typography.body, fontWeight: '600' as const, color: colors.textDark },
});
