import React, { useEffect, useState } from 'react';
import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import { AppState, FlatList, View, ScrollView, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { Header } from '@/components/Common/header';
import { ActiveDot } from '@/components/Common/ActiveDot';
import { BouncingDots } from '@/components/Common/BouncingDots';
import { StoryCard } from '@/components/Common/Home/StoryCart';
import { Category, Story } from '@/Types';
import { STORY_TYPES } from '@/services/storySpeech';
import { borderRadius, spacing, theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { TopSafeView } from '@/components/Common/TopSafeView';
import { ConfirmModal } from '@/modal/confirmModal';
import { showToast } from '@/components/Common/Toast';
import { useAccountSwitcher } from '@/hooks/useAccountSwitcher';
import { useLoginAlerts } from '@/hooks/useLoginAlerts';
import { UserAvatar } from '@/components/Common/UserAvatar';

/** The greeting for an hour of the phone's local time (night suits a bedtime-stories app). */
const greetingFor = (hour: number) => {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 21) return 'Good evening';
  return 'Good night';
};

/** The greeting for now. Changes on the next full hour, and is checked again when the app
 * comes back to the front (a timer doesn't run while it is in the background). */
const useGreeting = () => {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    // Each check books the next one, also when the hour came out the same (the phone's clock
    // was changed meanwhile): the greeting never stops following the time.
    const scheduleNext = () => {
      const now = new Date();
      const untilNextHour =
        (60 - now.getMinutes()) * 60000 - now.getSeconds() * 1000 - now.getMilliseconds();
      timer = setTimeout(() => {
        setHour(new Date().getHours());
        scheduleNext();
      }, untilNextHour + 500);
    };
    scheduleNext();
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setHour(new Date().getHours());
    });
    return () => subscription.remove();
  }, []);
  return greetingFor(hour);
};

export const HomeScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const {
    child,
    stories,
    playingNarrator,
    playStory,
    setCurrentScreen,
    lastPlayedStoryId,
    deleteStory,
    storiesStatus,
    connection,
    loadMoreStories,
    hasMoreStories,
    loadingMoreStories,
  } = useApp();
  const { user } = useAuth();
  // "Good afternoon, Mangal": the first name only, so it fits on one line in the banner.
  const greeting = useGreeting();
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? '';
  // Long press on the avatar: the accounts saved on this phone.
  const { openSwitcher, switcher } = useAccountSwitcher();
  // 🔔: new logins of this account on other phones (Notifications).
  const { count: alertCount } = useLoginAlerts();
  const { gradients, colors } = useAppTheme();
  const styles = useThemedStyles(makeStyles);
  const [selectedCategory, setSelectedCategory] = useState<Category>('All');
  const [pendingDelete, setPendingDelete] = useState<Story | null>(null);
  // Kept after the pop-up closes, so its text doesn't flip to "this story" while it fades out.
  const [deleteTitle, setDeleteTitle] = useState('');

  const openDelete = (story: Story) => {
    setDeleteTitle(story.title);
    setPendingDelete(story);
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    deleteStory(pendingDelete.id);
    setPendingDelete(null);
    showToast('Story deleted', 'success');
  };

  // One pill per Create story type, plus Adventure for the built-in and older stories.
  const categories: { label: Category; icon?: keyof typeof MaterialIcons.glyphMap }[] = [
    { label: 'All' },
    ...STORY_TYPES.map((type) => ({ label: type.category, icon: type.icon })),
    { label: 'Adventure', icon: 'rocket-launch' },
  ];

  const continueStory = lastPlayedStoryId
    ? stories.find((s) => s.id === lastPlayedStoryId)
    : undefined;

  const filteredStories = selectedCategory === 'All'
    ? stories
    : stories.filter((s) => s.category === selectedCategory);

  // "Continue listening" only under "All": another pill shows just that category's stories.
  const showContinue = selectedCategory === 'All' ? continueStory : undefined;

  // The card shows the continued story, so the list leaves it out; with the card hidden (another
  // pill) it stays in its category's list.
  const popularStories = showContinue
    ? filteredStories.filter((s) => s.id !== showContinue.id)
    : filteredStories;

  return (
    <TopSafeView style={styles.container}>
      <Header
        rightElement={
          <View style={styles.headerRight}>
          {/* Login alerts: a badge with how many are waiting. */}
          <TouchableOpacity
            style={styles.bellBtn}
            onPress={() => setCurrentScreen('Notifications')}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={alertCount > 0 ? `Notifications, ${alertCount} new` : 'Notifications'}>
            <MaterialIcons
              name={alertCount > 0 ? 'notifications' : 'notifications-none'}
              size={26}
              color={colors.textDark}
            />
            {alertCount > 0 ? (
              <View style={styles.bellBadge} pointerEvents="none">
                <Text style={styles.bellBadgeText}>{alertCount > 9 ? '9+' : alertCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.avatarBtn}
            onPress={() => setCurrentScreen('Profile')}
            onLongPress={openSwitcher}
            accessibilityRole="button"
            accessibilityLabel={user?.name ? `${user.name}, open profile` : 'Open profile'}
            accessibilityHint="Long press to switch account"
            accessibilityActions={[{ name: 'longpress', label: 'Switch account' }]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === 'longpress') openSwitcher();
            }}>
            {/* The profile photo, else the first letter only (the whole name doesn't fit). */}
            {user?.name || user?.avatarPath ? (
              <UserAvatar user={user} style={styles.avatarFill} textStyle={styles.avatarText} />
            ) : (
              <MaterialIcons name="person" size={22} color={colors.textDark} />
            )}
            {/* The account in use. */}
            {user ? <ActiveDot size={11} ringColor={colors.background} /> : null}
          </TouchableOpacity>
          </View>
        }
      />
      <FlatList
        data={popularStories}
        keyExtractor={(story) => story.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomSpace }]}
        // The next page is asked for only once the list is scrolled near its end.
        onEndReached={hasMoreStories ? () => void loadMoreStories() : undefined}
        onEndReachedThreshold={0.3}
        ListFooterComponent={
          loadingMoreStories ? (
            <View style={styles.loadingMore}>
              <BouncingDots accessibilityLabel="Loading more stories" />
            </View>
          ) : null
        }
        ListHeaderComponent={
          <>
            <LinearGradient colors={gradients.hero} style={styles.heroCard}>
              <View style={styles.heroTextContainer}>
                <Text style={styles.heroGreeting} numberOfLines={1}>
                  {firstName ? `${greeting}, ${firstName}` : greeting}
                </Text>
                <Text style={styles.heroTitle}>Stories in the voices they love.</Text>
                <Text style={styles.heroSub}>
                  Listen to magical tales narrated by Mummy, Papa, Nani, or Dada's voice.
                </Text>
              </View>
              <MaterialIcons name="auto-stories" size={80} color={colors.primary} />
            </LinearGradient>

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                {user?.name ? `Stories for ${user.name}` : 'Your stories'}
              </Text>
              <TouchableOpacity
                accessibilityLabel="Create a story"
                accessibilityRole="button"
                style={styles.createStoryButton}
                onPress={() => setCurrentScreen('Create')}
              >
                <MaterialIcons name="add" size={22} color={colors.primary} />
                <Text style={styles.createStoryText}>Create</Text>
              </TouchableOpacity>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pillsScroll}>
              {categories.map((cat) => {
                const isActive = selectedCategory === cat.label;
                return (
                  <TouchableOpacity
                    key={cat.label}
                    style={[styles.pill, isActive && styles.activePill]}
                    onPress={() => setSelectedCategory(cat.label)}
                  >
                    {cat.icon ? (
                      <MaterialIcons
                        name={cat.icon}
                        size={18}
                        color={isActive ? colors.onPrimary : colors.textDark}
                      />
                    ) : null}
                    <Text style={[styles.pillText, isActive && styles.activePillText]}>
                      {cat.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {showContinue && (
              <View style={styles.section}>
                <Text style={styles.subSectionTitle}>Continue listening</Text>
                <StoryCard
                  story={showContinue}
                  variant="continue"
                  narrator={playingNarrator}
                  onPress={() => playStory(showContinue, true)}
                  // onRemove={() => openDelete(showContinue)}
                  removeLabel={`Delete ${showContinue.title}`}
                />
              </View>
            )}

            <Text style={[styles.subSectionTitle, styles.popularTitle]}>Popular stories</Text>
          </>
        }
        // Only when the category has none: the one in "Continue listening" is left out of this list.
        ListEmptyComponent={
          filteredStories.length > 0 ? null : storiesStatus === 'loading' ? (
            <View style={styles.loading}>
              <BouncingDots accessibilityLabel="Loading stories" />
            </View>
          ) : storiesStatus === 'offline' ? (
            // No Retry: the app reconnects on its own once the server is back.
            <View style={styles.empty}>
              {/* Watermark, faded: no Wi-Fi / data at all, or the server not answering. */}
              <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
                <MaterialIcons
                  name={connection === 'noNetwork' ? 'wifi-off' : 'cloud-off'}
                  size={88}
                  color={colors.textMuted}
                />
              </View>
              <Text style={styles.emptyTitle}>
                {connection === 'noNetwork' ? 'No network connection' : 'Server not connected'}
              </Text>
              {connection === 'noNetwork' ? (
                <Text style={styles.emptySub}>Check your Wi-Fi or mobile data.</Text>
              ) : null}
            </View>
          ) : (
            <View style={styles.empty}>
              {/* Watermark: a book, faded; the same on every pill, the text below names the category. */}
              <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
                <MaterialIcons name="auto-stories" size={88} color={colors.textMuted} />
              </View>
              <Text style={styles.emptyTitle}>
                {selectedCategory === 'All' ? 'No stories yet' : `No ${selectedCategory} stories yet`}
              </Text>
              <Text style={styles.emptySub}>Tap + Create to make one.</Text>
            </View>
          )
        }
        renderItem={({ item: story }) => (
          <StoryCard
            story={story}
            narrator={playingNarrator}
            onPress={() => playStory(story, true)}
           onRemove={() => openDelete(story)}
            removeLabel={`Delete ${story.title}`}
          />
        )}
      />
      <ConfirmModal
        visible={pendingDelete !== null}
        title="Delete story"
        message={`Remove "${deleteTitle}"? This cannot be undone.`}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
      />
      {switcher}
    </TopSafeView>
  );
};

export default HomeScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  // flexGrow: the loader can fill the space left under the header and sit in its middle.
  scrollContent: { padding: spacing.md, flexGrow: 1 },
  // The bell, then the avatar.
  headerRight: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10 },
  bellBtn: {
    width: 36,
    height: 36,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  bellBadge: {
    position: 'absolute' as const,
    top: 1,
    right: 0,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.background,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  bellBadgeText: { fontSize: 10, lineHeight: 12, fontWeight: '700' as const, color: colors.onPrimary },
  avatarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.accentPink,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  avatarText: { fontSize: 17, fontWeight: '700' as const, color: colors.textDark },
  // The photo / letter fills the round button.
  avatarFill: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  heroCard: {
    minHeight: 180,
    borderRadius: borderRadius.card,
    padding: spacing.lg,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    marginBottom: spacing.lg,
  },
  heroTextContainer: { flex: 1, marginRight: spacing.sm },
  heroGreeting: { ...theme.typography.section, color: colors.primary, marginBottom: 6 },
  heroTitle: { ...theme.typography.hero, color: colors.textDark, marginBottom: 8 },
  heroSub: { ...theme.typography.body, color: colors.textMuted },
  sectionHeader: {
    marginBottom: spacing.sm,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
  },
  sectionTitle: { ...theme.typography.section, color: colors.textDark },
  createStoryButton: {
    paddingVertical: spacing.xs,
    paddingLeft: spacing.sm,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 2,
  },
  createStoryText: {
    color: colors.primary,
    fontSize: 21,
    lineHeight: 20,
    fontWeight: '700' as const,
  },
  subSectionTitle: { ...theme.typography.hero, fontSize: 24, lineHeight: 30, color: colors.textDark, marginBottom: spacing.sm },
  popularTitle: { marginTop: spacing.xs, },
  // Sized by its pills (no fixed height that would crop them).
  pillsScroll: { marginBottom: spacing.md, flexGrow: 0 },
  pill: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: borderRadius.pill,
    backgroundColor: colors.pillBg,
    marginRight: 8,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
  },
  activePill: { backgroundColor: colors.primary },
  // Same size selected or not, so the row doesn't shift when a category is picked.
  pillText: { ...theme.typography.badge, color: colors.textDark, fontSize: 17, lineHeight: 22 },
  activePillText: { color: colors.onPrimary },
  section: { marginTop: spacing.xs },
  // "Server not connected" / "No stories yet": centred in the space under the list title, like the
  // loading dots.
  empty: {
    flex: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  loading: { flex: 1, alignItems: 'center' as const, justifyContent: 'center' as const },
  loadingMore: { paddingVertical: spacing.md, alignItems: 'center' as const },
  emptyTitle: {
    ...theme.typography.section,
    color: colors.textDark,
    marginBottom: 8,
    textAlign: 'center' as const,
  },
  emptySub: { ...theme.typography.body, color: colors.textMuted, textAlign: 'center' as const },
  // Faded so it reads as a watermark, not a card.
  watermark: { opacity: 0.25, marginBottom: 12, alignItems: 'center' as const },
});
