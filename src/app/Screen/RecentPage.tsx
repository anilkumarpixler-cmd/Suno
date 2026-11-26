import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { StoryArt } from '@/components/Common/StoryArt';
import { SwipeToRemove } from '@/components/Common/SwipeToRemove';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import { ConfirmModal } from '@/modal/confirmModal';
import {
  clearRecentPlays,
  getRecentPlays,
  peekRecentPlays,
  RecentPlay,
  removeRecentPlays,
} from '@/storage/recentPlays';
import { borderRadius, spacing, theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { Story } from '@/Types';

// The rows' animated art starts this long after the page opens (its fade is 200 ms).
const ART_DELAY_MS = 300;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5 min ago", "3 hours ago", "Yesterday", "4 days ago". */
const playedAgo = (playedAt: number) => {
  const ago = Date.now() - playedAt;
  if (ago < MINUTE) return 'just now';
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)} min ago`;
  if (ago < DAY) {
    const hours = Math.floor(ago / HOUR);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }
  const days = Math.floor(ago / DAY);
  return days === 1 ? 'Yesterday' : `${days} days ago`;
};

const storiesLabel = (count: number) => `${count} ${count === 1 ? 'story' : 'stories'}`;

/**
 * Now Playing ⋮ → Recently played: the stories this account played on this phone, newest first.
 * Tap plays; ✕, a swipe left or right, or Select (several) removes; Clear all empties the list.
 */
export const RecentScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { stories, activeStory, playStory, setCurrentScreen } = useApp();
  const { user } = useAuth();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  // The list known in memory is there on the first frame (no empty state blinking while storage is
  // read); `loaded` once storage answered, so "No stories played yet" only shows when it's true.
  const [plays, setPlays] = useState<RecentPlay[]>(() => peekRecentPlays() ?? []);
  const [loaded, setLoaded] = useState(() => peekRecentPlays() !== undefined);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [clearVisible, setClearVisible] = useState(false);
  // The rows' animated art starts once the page's fade-in is done (not competing with it).
  const [artReady, setArtReady] = useState(false);

  useEffect(() => {
    // Just after the 200 ms page fade (_layout.tsx animationDuration).
    const timer = setTimeout(() => setArtReady(true), ART_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  // Each account's own list (read again on an account change).
  useEffect(() => {
    let mounted = true;
    const known = peekRecentPlays();
    setPlays(known ?? []);
    setLoaded(known !== undefined);
    void getRecentPlays().then((saved) => {
      if (!mounted) return;
      setPlays(saved);
      setLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, [user?.id]);

  // Only stories that still exist (a deleted one is skipped, not shown blank).
  const items = useMemo(() => {
    const byId = new Map(stories.map((story) => [story.id, story]));
    return plays
      .map((play) => ({ play, story: byId.get(play.storyId) }))
      .filter((item): item is { play: RecentPlay; story: Story } => Boolean(item.story));
  }, [plays, stories]);

  const remove = (storyIds: string[]) => {
    const gone = new Set(storyIds);
    setPlays((current) => current.filter((play) => !gone.has(play.storyId)));
    void removeRecentPlays(storyIds);
  };

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };

  const toggleSelected = (storyId: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(storyId)) next.delete(storyId);
      else next.add(storyId);
      return next;
    });

  const allSelected = items.length > 0 && selected.size === items.length;

  const removeSelected = () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    remove(ids);
    stopSelecting();
    showToast(`${storiesLabel(ids.length)} removed`, 'success');
  };

  const clearAll = () => {
    setClearVisible(false);
    setPlays([]);
    stopSelecting();
    void clearRecentPlays();
    showToast('Recently played cleared', 'success');
  };

  return (
    <SafeAreaView style={styles.container}>
      <Header
        title="Recently played"
        showBack
        onBack={() => setCurrentScreen('NowPlaying')}
        rightElement={
          items.length > 0 ? (
            <TouchableOpacity
              style={styles.headerAction}
              onPress={selecting ? stopSelecting : () => setSelecting(true)}
              accessibilityRole="button"
              accessibilityLabel={selecting ? 'Cancel selecting' : 'Select stories'}>
              <Text style={styles.headerActionText}>{selecting ? 'Cancel' : 'Select'}</Text>
            </TouchableOpacity>
          ) : null
        }
      />
      <FlatList
        data={items}
        keyExtractor={({ play }) => play.storyId}
        contentContainerStyle={[styles.list, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}
        // A screenful first (the page opens sooner); the rest builds while scrolling.
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={7}
        ListHeaderComponent={
          items.length > 0 ? (
            <View style={styles.listHeader}>
              <Text style={styles.count}>
                {selecting ? `${selected.size} selected` : storiesLabel(items.length)}
              </Text>
              {selecting ? (
                <Pressable
                  onPress={() => setSelected(allSelected ? new Set() : new Set(items.map(({ play }) => play.storyId)))}
                  hitSlop={8}
                  accessibilityRole="button">
                  <Text style={styles.linkText}>{allSelected ? 'Deselect all' : 'Select all'}</Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => setClearVisible(true)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Clear all recently played">
                  <Text style={styles.linkText}>Clear all</Text>
                </Pressable>
              )}
            </View>
          ) : null
        }
        ListEmptyComponent={
          // Nothing until storage answered: an empty state only when the list really is empty.
          !loaded ? null : (
          <View style={styles.empty}>
            {/* Watermark (as on Home / Search / Favorites): a faded clock. */}
            <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
              <MaterialIcons name="history" size={88} color={colors.textMuted} />
            </View>
            <Text style={styles.emptyTitle}>No stories played yet</Text>
            <Text style={styles.emptySub}>Stories you play show up here.</Text>
          </View>
          )
        }
        renderItem={({ item: { play, story } }) => {
          const isActive = activeStory?.id === story.id;
          const isSelected = selected.has(story.id);
          return (
            // Swipe left or right: the row slides out and is removed (light per row: fast page).
            <View style={styles.rowSpace}>
            <SwipeToRemove enabled={!selecting} onRemove={() => remove([story.id])}>
              <View style={[styles.row, isActive && styles.rowActive, isSelected && styles.rowSelected]}>
                <Pressable
                  style={styles.mainPress}
                  onPress={() => (selecting ? toggleSelected(story.id) : playStory(story, true))}
                  accessibilityRole={selecting ? 'checkbox' : 'button'}
                  accessibilityState={selecting ? { checked: isSelected } : undefined}
                  accessibilityLabel={`${story.title}, played ${playedAgo(play.playedAt)}`}
                  accessibilityHint={selecting ? undefined : 'Swipe left or right to remove'}>
                  {selecting ? (
                    <MaterialIcons
                      name={isSelected ? 'check-circle' : 'radio-button-unchecked'}
                      size={24}
                      color={isSelected ? colors.primary : colors.textMuted}
                      style={styles.check}
                    />
                  ) : null}
                  <View style={styles.art}>
                    <StoryArt category={story.category} emoji={story.artwork} size={30} autoplay={artReady} />
                  </View>
                  <View style={styles.body}>
                    <View style={styles.titleRow}>
                      <Text style={styles.title} numberOfLines={1}>
                        {story.title}
                      </Text>
                      {isActive ? <Text style={styles.playingBadge}>Playing</Text> : null}
                    </View>
                    <Text style={styles.meta} numberOfLines={1}>
                      {story.category} · {playedAgo(play.playedAt)}
                    </Text>
                  </View>
                </Pressable>
                {selecting ? null : (
                  <TouchableOpacity
                    style={styles.removeBtn}
                    onPress={() => remove([story.id])}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${story.title} from recently played`}>
                    <MaterialIcons name="close" size={20} color={colors.textMuted} />
                  </TouchableOpacity>
                )}
              </View>
            </SwipeToRemove>
            </View>
          );
        }}
      />
      {/* Select mode: removes the picked stories. */}
      {selecting ? (
        <View style={styles.selectBar}>
          <Pressable
            style={[styles.removeSelected, selected.size === 0 && styles.disabled]}
            onPress={removeSelected}
            disabled={selected.size === 0}
            accessibilityRole="button"
            accessibilityState={{ disabled: selected.size === 0 }}
            accessibilityLabel={`Remove ${selected.size} selected`}>
            <MaterialIcons name="delete-outline" size={20} color={colors.onPrimary} />
            <Text style={styles.removeSelectedText}>Remove ({selected.size})</Text>
          </Pressable>
        </View>
      ) : null}
      <ConfirmModal
        visible={clearVisible}
        title="Clear recently played?"
        message="All stories leave this list. The stories themselves stay in Suno."
        confirmLabel="Clear all"
        onCancel={() => setClearVisible(false)}
        onConfirm={clearAll}
      />
    </SafeAreaView>
  );
};

export default RecentScreen;

// Rows as on Favorites.
const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  headerAction: { minHeight: 44, paddingHorizontal: 8, alignItems: 'center' as const, justifyContent: 'center' as const },
  headerActionText: { ...theme.typography.section, color: colors.primary },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  list: { padding: spacing.md, flexGrow: 1 },
  listHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    marginBottom: spacing.sm,
    marginHorizontal: spacing.xs,
  },
  count: { ...theme.typography.badge, color: colors.textMuted },
  linkText: { ...theme.typography.badge, color: colors.primary },
  // The gap between rows (outside the swipe area, so the red never shows in it).
  rowSpace: { marginBottom: spacing.sm },
  row: {
    backgroundColor: colors.cardBg,
    borderRadius: borderRadius.button,
    borderWidth: 1,
    borderColor: colors.borderLight,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    overflow: 'hidden' as const,
  },
  rowActive: { backgroundColor: colors.continueCard, borderColor: colors.continueBorder },
  rowSelected: { borderColor: colors.primary },
  mainPress: {
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    minWidth: 0,
    paddingVertical: 12,
    paddingLeft: spacing.sm,
  },
  check: { marginLeft: 4, marginRight: 2 },
  art: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.pillBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginHorizontal: spacing.sm,
  },
  body: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  title: { ...theme.typography.section, color: colors.textDark, flexShrink: 1 },
  playingBadge: {
    ...theme.typography.badge,
    color: colors.primary,
    backgroundColor: colors.purpleLightBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden' as const,
  },
  meta: { ...theme.typography.caption, color: colors.textMuted, marginTop: 4 },
  removeBtn: {
    width: 48,
    alignSelf: 'stretch' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  // Centred in the space under the header (no extra top padding pushing it down), as on Search.
  empty: {
    flex: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
  // Faded so it reads as a watermark (as on Home / Search / Favorites).
  watermark: { opacity: 0.25, marginBottom: 12, alignItems: 'center' as const },
  emptyTitle: { ...theme.typography.section, color: colors.textDark, marginBottom: 8 },
  emptySub: { ...theme.typography.body, color: colors.textMuted, textAlign: 'center' as const },
  selectBar: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    backgroundColor: colors.background,
  },
  removeSelected: {
    minHeight: 50,
    borderRadius: 16,
    backgroundColor: colors.danger,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 8,
  },
  removeSelectedText: { ...theme.typography.section, color: colors.onPrimary },
  disabled: { opacity: 0.45 },
});
