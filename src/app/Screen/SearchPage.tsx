           import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { TopSafeView } from '@/components/Common/TopSafeView';
import { Header } from '@/components/Common/header';
import { StoryCard } from '@/components/Common/Home/StoryCart';
import { BouncingDots } from '@/components/Common/BouncingDots';
import { useTabState } from '@/components/Common/TabPager';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { albumLabel, storyLanguage } from '@/Data/albums';
import { borderRadius, spacing, theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { Story } from '@/Types';
import {
  addSearchHistory,
  clearSearchHistory,
  getSearchHistory,
  normalize,
  removeSearchHistory,
  searchHistoryClearCount,
  wordStartIndex,
} from '@/storage/searchHistory';

/** A story's searchable text, normalized once per story list (not on every key press): the title,
 * the child's name and the language (its name and its Albums label, "hindi" / "हिंदी"). The story
 * text itself is never searched. */
type SearchEntry = { story: Story; title: string; child: string; languages: string[] };

/** A search result: lower ranks are listed first. */
type SearchMatch = { story: Story; rank: number };

// Small words in many titles ("The Moon and the Star"): in a search of several words they
// don't have to match.
const FILLER_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'is', 'was', 'it',
  'my', 'his', 'her', 'ka', 'ki', 'ke', 'aur', 'hai', 'me', 'mein', 'se', 'ko', 'ek',
]);

const startsWord = (text: string, word: string) => wordStartIndex(text, word) !== -1;

/** The story's language: its whole name, or its start from 3 letters ("hin" finds Hindi and
 * Hinglish, "eng" English). Shorter text ("hi", "en") would find nearly every story. */
const isLanguage = (entry: SearchEntry, text: string) =>
  entry.languages.some((name) => name === text || (text.length >= 3 && name.startsWith(text)));

/** Title, child's name and language. Title and name match from the start of a word ("aar" finds
 * "Aarav", "ravi" doesn't find "Gravity"). The typed text as a whole: 0 title, 1 child's name,
 * 2 language. Several words: 3 when every word that matters is in the title, name or language,
 * in any order ("hindi moon" finds Hindi stories with "Moon" in the title). null = no match. */
const matchStory = (entry: SearchEntry, query: string, words: string[]): SearchMatch | null => {
  const { story } = entry;
  if (startsWord(entry.title, query)) return { story, rank: 0 };
  if (startsWord(entry.child, query)) return { story, rank: 1 };
  if (isLanguage(entry, query)) return { story, rank: 2 };
  if (words.length < 2) return null;
  const inStory = (word: string) =>
    startsWord(entry.title, word) || startsWord(entry.child, word) || isLanguage(entry, word);
  return words.every(inStory) ? { story, rank: 3 } : null;
};

export const SearchScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const { stories, storiesStatus, connection, playingNarrator, playStory, setCurrentScreen } = useApp();
  const { colors } = useAppTheme();
  const styles = useThemedStyles(makeStyles);
  const [query, setQuery] = useState('');
  const inputRef = useRef<TextInput>(null);
  const [history, setHistory] = useState<string[]>([]);
  // Search is also built next to Home and Voices: the keyboard opens once Search is the tab shown
  // after a tab tap (not after a swipe: it pushed the page up on every swipe through), and closes
  // when a swipe or tap leaves it.
  const { active: tabActive, bySwipe } = useTabState();
  useEffect(() => {
    if (!tabActive) inputRef.current?.blur();
    else if (!bySwipe) inputRef.current?.focus();
  }, [tabActive]);
  const { user } = useAuth();
  const userId = user?.id ?? null;

  // Each account's own recent searches: loaded again on an account change, and the last
  // account's list is never shown meanwhile.
  useEffect(() => {
    let mounted = true;
    setHistory([]);
    void getSearchHistory().then((saved) => {
      if (mounted) setHistory(saved);
    });
    return () => {
      mounted = false;
    };
  }, [userId]);

  const entries = useMemo<SearchEntry[]>(
    () =>
      stories.map((story) => ({
        story,
        title: normalize(story.title),
        child: story.childName ? normalize(story.childName) : '',
        languages: [normalize(storyLanguage(story)), normalize(albumLabel(storyLanguage(story)))],
      })),
    [stories],
  );

  const normalizedQuery = normalize(query);
  const allWords = normalizedQuery.split(' ').filter(Boolean);
  // Filler words don't count, unless only filler was typed ("the end" still needs "end").
  const meaningful = allWords.filter((word) => !FILLER_WORDS.has(word));
  const queryWords = meaningful.length > 0 ? meaningful : allWords;
  // Best matches first; sort is stable, so equal ranks keep the server's newest-first order.
  const results: { story: Story }[] = normalizedQuery
    ? entries
        .map((entry) => matchStory(entry, normalizedQuery, queryWords))
        .filter((match): match is SearchMatch => match !== null)
        .sort((a, b) => a.rank - b.rank)
    : stories.map((story) => ({ story }));
  const showHistory = !normalizedQuery && history.length > 0;

  // Saved on the Search key or on opening a result, not per keystroke ("a", "aa", "aar"…).
  const rememberQuery = () => {
    if (!normalizedQuery) return;
    const askedAt = searchHistoryClearCount();
    // A save that finishes after "Clear all" must not put the old list back on screen.
    void addSearchHistory(query).then((next) => {
      if (searchHistoryClearCount() === askedAt) setHistory(next);
    });
  };

  const handleClearHistory = () => {
    setHistory([]);
    void clearSearchHistory();
  };

  // ↖ on a recent search: the word goes into the search bar with the keyboard open, to change it.
  const handleEditHistory = (item: string) => {
    setQuery(item);
    inputRef.current?.focus();
  };

  // ✕ on one recent search: it goes from the screen at once, then from the saved list.
  const handleRemoveHistory = (item: string) => {
    setHistory((current) => current.filter((entry) => entry !== item));
    void removeSearchHistory(item);
  };

  return (
    <TopSafeView style={styles.container}>
      <Header title="Search" showBack onBack={() => setCurrentScreen('Home')} />

      <View style={styles.searchBox}>
        <MaterialIcons name="search" size={22} color={colors.textMuted} style={styles.searchIcon} />
        <TextInput
          ref={inputRef}
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search titles, names or a language"
          placeholderTextColor={colors.placeholder}
          selectionColor={colors.primary}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={rememberQuery}
          accessibilityLabel="Search stories"
        />
        {query !== '' && (
          <Pressable
            style={styles.clearButton}
            onPress={() => setQuery('')}
            accessibilityRole="button"
            accessibilityLabel="Clear search">
            <MaterialIcons name="close" size={20} color={colors.textMuted} />
          </Pressable>
        )}
      </View>

      <FlatList
        data={results}
        keyExtractor={(result) => result.story.id}
        contentContainerStyle={[styles.list, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={
          <>
            {showHistory && (
              <View style={styles.history}>
                <View style={styles.historyHeader}>
                  <Text style={styles.sectionTitle}>Recent searches</Text>
                  <Pressable
                    onPress={handleClearHistory}
                    hitSlop={8}
                    accessibilityRole="link"
                    accessibilityLabel="Clear all recent searches">
                    <Text style={styles.clearAllText}>Clear all</Text>
                  </Pressable>
                </View>
                {history.map((item) => (
                  <Pressable
                    key={item}
                    style={styles.historyItem}
                    onPress={() => setQuery(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Search ${item}`}>
                    <MaterialIcons
                      name="history"
                      size={20}
                      color={colors.textMuted}
                      style={styles.historyIcon}
                    />
                    <Text style={styles.historyText} numberOfLines={1}>
                      {item}
                    </Text>
                    {/* ↖ puts this search into the search bar to edit it. */}
                    <Pressable
                      style={styles.historyRemove}
                      onPress={() => handleEditHistory(item)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Put ${item} in the search bar`}>
                      <MaterialIcons name="north-west" size={18} color={colors.textMuted} />
                    </Pressable>
                    {/* Removes only this search; the rest of the row still fills the box. */}
                    <Pressable
                      style={styles.historyRemove}
                      onPress={() => handleRemoveHistory(item)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${item} from recent searches`}>
                      <MaterialIcons name="close" size={18} color={colors.textMuted} />
                    </Pressable>
                  </Pressable>
                ))}
              </View>
            )}
            {results.length > 0 && (
              <Text style={styles.sectionTitle}>
                {normalizedQuery
                  ? `${results.length} ${results.length === 1 ? 'story' : 'stories'} found`
                  : 'Popular stories'}
              </Text>
            )}
          </>
        }
        ListEmptyComponent={
          // No stories at all yet (as on Home): loading dots, or "Server not connected" when the
          // server can't be reached, or "No stories yet". With stories: a search that finds none.
          stories.length === 0 && storiesStatus === 'loading' ? (
            <View style={styles.empty}>
              <BouncingDots accessibilityLabel="Loading stories" />
            </View>
          ) : stories.length === 0 && storiesStatus === 'offline' ? (
            <View style={styles.empty}>
              {/* Watermark (as on Home), faded: no Wi-Fi / data, or the server not answering. */}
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
              <Text style={styles.emptySub}>
                {connection === 'noNetwork'
                  ? 'Check your Wi-Fi or mobile data.'
                  : "Your stories will show up once it's back."}
              </Text>
            </View>
          ) : (
            <View style={styles.empty}>
              {/* Watermark: "search, no result" for a search; a book when there are no stories. */}
              <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
                <MaterialIcons
                  name={normalizedQuery ? 'search-off' : 'auto-stories'}
                  size={88}
                  color={colors.textMuted}
                />
              </View>
              <Text style={styles.emptyTitle}>
                {normalizedQuery ? `No stories found for "${query.trim()}"` : 'No stories yet'}
              </Text>
              <Text style={styles.emptySub}>
                {normalizedQuery
                  ? 'Try a different word.'
                  : 'Create a story and it will show up here.'}
              </Text>
            </View>
          )
        }
        renderItem={({ item: { story } }) => (
          <StoryCard
            story={story}
            narrator={playingNarrator}
            onPress={() => {
              rememberQuery();
              playStory(story, true);
            }}
          />
        )}
      />
    </TopSafeView>
  );
};

export default SearchScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  searchBox: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: 14,
    minHeight: 51,
    borderRadius: borderRadius.card,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  searchIcon: { marginRight: 8 },
  searchInput: {
    flex: 1,
    paddingVertical: 13,
    color: colors.textDark,
    ...theme.typography.body,
  },
  clearButton: {
    width: 32,
    height: 32,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  sectionTitle: { ...theme.typography.section, color: colors.textDark, marginBottom: spacing.sm },
  history: { marginBottom: spacing.md },
  historyHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
  },
  clearAllText: { ...theme.typography.caption, color: colors.primary, marginBottom: spacing.sm },
  historyItem: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    minHeight: 44,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  historyIcon: { marginRight: 10 },
  historyText: { flex: 1, ...theme.typography.body, color: colors.textMuted },
  historyRemove: {
    width: 32,
    height: 32,
    marginLeft: 8,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  list: { padding: spacing.md, flexGrow: 1 },
  // Centred in the space under the search box (no extra top padding pushing it down).
  empty: {
    flex: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
  emptyTitle: {
    ...theme.typography.section,
    color: colors.textDark,
    marginBottom: 8,
    textAlign: 'center' as const,
  },
  emptySub: { ...theme.typography.body, color: colors.textMuted, textAlign: 'center' as const },
  // Faded so it reads as a watermark (as on Home).
  watermark: { opacity: 0.25, marginBottom: 12, alignItems: 'center' as const },
});
