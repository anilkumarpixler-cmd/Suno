import React from 'react';
import { Pressable, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Story, Voice } from '../../../Types';
import { borderRadius, spacing, theme, ThemeColors } from '../../../Theme/Index';
import { useAppTheme, useThemedStyles } from '../../../Theme/ThemeProvider';
import { StoryArt } from '../StoryArt';
import { useAppSelector } from '../../../store';
import { wordStartIndex } from '../../../storage/searchHistory';

type StoryCardProps = {
  story: Story;
  narrator?: Voice;
  variant?: 'default' | 'continue';
  onPress: () => void;
  onRemove?: () => void;
  /** Screen-reader label of the top-right ✕ (remove from Favorites, or delete on Home). */
  removeLabel?: string;
  /** Search: a word found in the story text. The preview shows the line around it, in bold. */
  highlight?: string;
};

/** The story text from a little before `word` ("…" when cut), so the found word is on screen.
 * The same place Search matched: the start of a word, never inside one ("gravity" for "ravi"). */
const textAroundWord = (text: string, word: string) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  const at = wordStartIndex(flat.toLowerCase(), word.toLowerCase());
  if (at < 0) return null;
  let start = Math.max(0, at - 40);
  if (start > 0) {
    // Start at a whole word, not in the middle of one.
    const space = flat.indexOf(' ', start);
    start = space >= 0 && space < at ? space + 1 : at;
  }
  return {
    before: `${start > 0 ? '…' : ''}${flat.slice(start, at)}`,
    word: flat.slice(at, at + word.length),
    after: flat.slice(at + word.length),
  };
};

export const StoryCard: React.FC<StoryCardProps> = ({
  story,
  narrator,
  variant = 'default',
  onPress,
  onRemove,
  removeLabel,
  highlight,
}) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const isContinue = variant === 'continue';
  const narratorLabel = narrator?.name ? `${narrator.name}'s voice` : 'System Voice';
  // Created stories store the script's first 80 characters as their description: show the script,
  // so the cut lands at the line end with "…", not mid-word.
  const preview =
    !story.description || story.script.startsWith(story.description) ? story.script : story.description;
  const found = highlight ? textAroundWord(story.script || '', highlight) : null;
  // Continue bar: this session's live progress (Redux playback clock), else what the story carries.
  // Only the card of the story whose progress moves redraws on a tick.
  const live = useAppSelector((state) => (isContinue ? state.playback.progressByStory[story.id] : undefined));
  const progress = live?.progress ?? story.progress;
  const progressDuration = live?.progressDuration || story.progressDuration;

  return (
    <View style={[styles.card, isContinue && styles.continueCard]}>
      <Pressable
        style={styles.mainPress}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={story.title}>
        <View style={styles.art}>
          <StoryArt category={story.category} emoji={story.artwork} size={34} />
        </View>
        <View style={styles.body}>
          <Text style={styles.title} numberOfLines={1}>
            {story.title}
          </Text>
          <Text style={styles.preview} numberOfLines={2}>
            {found ? (
              <>
                {found.before}
                <Text style={styles.previewMatch}>{found.word}</Text>
                {found.after}
              </>
            ) : (
              preview
            )}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {narratorLabel} · {story.category}
          </Text>
          {isContinue && progress > 0 ? (
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    // Same voice as the progress; older saves without it use the story's length.
                    width: `${Math.min(
                      100,
                      (progress / Math.max(1, progressDuration || story.duration)) * 100,
                    )}%`,
                  },
                ]}
              />
            </View>
          ) : null}
        </View>
      </Pressable>
      {onRemove ? (
        <TouchableOpacity
          style={styles.removeBtn}
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={removeLabel ?? `Remove ${story.title} from favorites`}>
          <MaterialIcons name="close" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const makeStyles = (colors: ThemeColors) => ({
  card: {
    backgroundColor: colors.cardBg,
    borderRadius: borderRadius.card,
    flexDirection: 'row' as const,
    alignItems: 'stretch' as const,
    marginBottom: spacing.sm,
    overflow: 'hidden' as const,
  },
  mainPress: {
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    minWidth: 0,
    padding: spacing.md,
  },
  continueCard: {
    backgroundColor: colors.continueCard,
    borderWidth: 1,
    borderColor: colors.continueBorder,
  },
  art: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.pillBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginRight: spacing.md,
  },
  body: { flex: 1, minWidth: 0 },
  title: { ...theme.typography.cardTitle, color: colors.textDark },
  meta: { ...theme.typography.caption, color: colors.textMuted, marginTop: 4 },
  progressTrack: {
    height: 4,
    backgroundColor: colors.borderLight,
    borderRadius: 2,
    marginTop: 8,
    overflow: 'hidden' as const,
  },
  progressFill: { height: '100%' as const, backgroundColor: colors.primary },
  previewMatch: { fontWeight: '700' as const, color: colors.primary },
  preview: {
    ...theme.typography.caption,
    color: colors.textMuted,
    marginTop: 2,
  },
  removeBtn: {
    width: 44,
    alignItems: 'center' as const,
    justifyContent: 'flex-start' as const,
    paddingTop: spacing.md,
    paddingRight: spacing.sm,
  },
});
