import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { StoryCard } from '@/components/Common/Home/StoryCart';
import { useApp } from '@/Context/AppContext';
import { albumLabel, STORY_ALBUMS, storyLanguage } from '@/Data/albums';
import { categoryArtwork, STORY_TYPES } from '@/services/storySpeech';
import { Category, Story, StoryLanguage } from '@/Types';
import { borderRadius, spacing, theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { normalize } from '@/storage/searchHistory';

const formatLength = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))} min`;

// Album list: two square covers per row.
const GRID_COLUMNS = 2;
const GRID_GAP = spacing.md;
const MAX_COVER_HEIGHT = 220;

/** The switch under the header: albums by language (left) or by mood (right). */
type Side = 'language' | 'mood';
const SIDES: { side: Side; label: string }[] = [
  { side: 'language', label: 'Language' },
  { side: 'mood', label: 'Mood' },
];
const pageOf = (side: Side) => (side === 'mood' ? 1 : 0);
const kindOf = (side: Side) => (side === 'language' ? 'albums' : 'moods');

type Mood = { key: string; mood: Category | null; label: string; icon: string };

// Mood side: All stories, then the Create form's story types (Home's pills), then Adventure (the
// built-in story and older ones). Each mood's emoji is its stories' art.
const MOODS: Mood[] = [
  { key: 'All', mood: null, label: 'All stories', icon: categoryArtwork('All') },
  ...[...STORY_TYPES.map((type) => type.category), 'Adventure' as const].map((category) => ({
    key: category,
    mood: category,
    label: category,
    icon: categoryArtwork(category),
  })),
];

/** One cover in the grid, from either side. */
type Cover = {
  key: string;
  label: string;
  icon: string;
  stories: Story[];
  playing: boolean;
  open: () => void;
  play: () => void;
};

type CoverGridProps = {
  pageSide: Side;
  covers: Cover[];
  width: number;
  coverWidth: number;
  coverHeight: number;
  bottomSpace: number;
  /** The search text, for the "no albums named …" message. */
  query: string;
};

/** One page of the pager: a side's covers, two per row. Memoised: switching sides (or anything
 * else on the page) doesn't redraw the covers, so a swipe never waits for them. */
const CoverGrid = memo(function CoverGrid({
  pageSide,
  covers,
  width,
  coverWidth,
  coverHeight,
  bottomSpace,
  query,
}: CoverGridProps) {
  const styles = useThemedStyles(makeStyles);
  const { colors, gradients } = useAppTheme();
  // One cover per album, from the theme's own gradients: they follow the theme color and dark mode.
  const backgrounds = [gradients.hero, gradients.createHero, gradients.playerArt] as const;
  return (
    <FlatList
      style={{ width }}
      data={covers}
      keyExtractor={(cover) => cover.key}
      numColumns={GRID_COLUMNS}
      columnWrapperStyle={styles.gridRow}
      contentContainerStyle={[styles.list, { paddingBottom: bottomSpace }]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListEmptyComponent={
        <View style={styles.empty}>
          {/* Watermark (as on Search): faded "search, no result". */}
          <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
            <MaterialIcons name="search-off" size={88} color={colors.textMuted} />
          </View>
          <Text style={styles.emptyTitle}>{`No ${kindOf(pageSide)} named "${query}"`}</Text>
          <Text style={styles.emptySub}>Try a different name.</Text>
        </View>
      }
      renderItem={({ item: cover, index }) => {
        const count = cover.stories.length;
        const isEmpty = count === 0;
        const totalSeconds = cover.stories.reduce((sum, story) => sum + (story.duration || 0), 0);
        const name = pageSide === 'language' ? `${cover.label} album` : cover.label;
        return (
          <LinearGradient
            colors={backgrounds[index % backgrounds.length]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.cover, { width: coverWidth, height: coverHeight }, isEmpty && styles.cardEmpty]}>
            {/* The whole cover opens the album; the play button sits on top of it, not inside. */}
            <Pressable
              style={styles.coverPress}
              disabled={isEmpty}
              onPress={cover.open}
              accessibilityRole="button"
              accessibilityLabel={`${name}, ${count} ${count === 1 ? 'story' : 'stories'}`}
              accessibilityState={{ disabled: isEmpty }}>
              <View style={styles.coverTop}>
                <View style={styles.coverArt}>
                  <Text style={styles.coverEmoji}>{cover.icon}</Text>
                </View>
                {cover.playing ? <Text style={styles.playingBadge}>Playing</Text> : null}
              </View>
              <View style={styles.coverInfo}>
                <Text style={styles.coverTitle} numberOfLines={1}>
                  {cover.label}
                </Text>
                <Text style={styles.coverMeta} numberOfLines={1}>
                  {isEmpty ? 'No stories yet' : `${count} ${count === 1 ? 'story' : 'stories'}`}
                </Text>
                {isEmpty ? null : (
                  <Text style={styles.coverMeta} numberOfLines={1}>
                    {formatLength(totalSeconds)}
                  </Text>
                )}
              </View>
            </Pressable>
            {isEmpty ? null : (
              <TouchableOpacity
                style={[styles.playBtn, styles.coverPlayBtn]}
                onPress={cover.play}
                accessibilityRole="button"
                accessibilityLabel={`Play ${name}`}>
                <MaterialIcons name="play-arrow" size={26} color={colors.onPrimary} />
              </TouchableOpacity>
            )}
          </LinearGradient>
        );
      }}
    />
  );
});

export const AlbumsScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const { stories, playingNarrator, playFromAlbum, playInMood, activeAlbum, activeMood, setCurrentScreen } =
    useApp();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  // Opens on the side being played: a mood, else the languages.
  const [side, setSide] = useState<Side>(activeMood ? 'mood' : 'language');
  const [openAlbum, setOpenAlbum] = useState<StoryLanguage | null>(null);
  const [openMood, setOpenMood] = useState<Mood | null>(null);
  // Exact cell width, so a lone cover in the last row is as wide as the others.
  const { width: windowWidth } = useWindowDimensions();
  const coverWidth = Math.floor((windowWidth - spacing.md * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS);
  const coverHeight = Math.min(coverWidth, MAX_COVER_HEIGHT);

  // Language | Mood are two pages side by side: a swipe moves between them (paging). The switch's
  // highlight and label colours follow the pager's position on the native thread, so nothing in
  // React runs while the finger moves; `side` is set once the page has settled.
  const pagerRef = useRef<ScrollView>(null);
  const sideRef = useRef(side);
  const scrollX = useRef(new Animated.Value(side === 'mood' ? windowWidth : 0)).current;
  // No contentOffset prop: Android (new architecture) kept it as the pager's stored position and
  // put the pager back there on a later re-layout (search box, keyboard, a typed letter), with no
  // scroll event, so the grid showed Language under a Mood switch. The page is set by scrollTo
  // instead: on the first layout, and again after every re-layout.
  // Finger down, or the page still gliding: the page isn't set then, so it never fights a swipe.
  const draggingRef = useRef(false);
  const glidingRef = useRef(false);
  const keepPage = () => {
    if (draggingRef.current || glidingRef.current) return;
    pagerRef.current?.scrollTo({ x: pageOf(sideRef.current) * windowWidth, animated: false });
  };
  const [barWidth, setBarWidth] = useState(0);
  // The bar's 4 px padding on each side; the highlight is one half of what is left.
  const halfWidth = Math.max(0, (barWidth - 8) / 2);
  const pageWidth = Math.max(1, windowWidth);
  // Made once per size, not per render: new animated nodes on a redraw (the side settling)
  // re-attach on the native side and can skip a frame.
  const { highlightX, onHighlight, offHighlight } = useMemo(() => {
    const range = { inputRange: [0, pageWidth], extrapolate: 'clamp' as const };
    // How much each label sits on the highlight (1 = fully): its white text shows that much.
    const on: Record<Side, Animated.AnimatedInterpolation<number>> = {
      language: scrollX.interpolate({ ...range, outputRange: [1, 0] }),
      mood: scrollX.interpolate({ ...range, outputRange: [0, 1] }),
    };
    const off: Record<Side, Animated.AnimatedInterpolation<number>> = {
      language: scrollX.interpolate({ ...range, outputRange: [0, 1] }),
      mood: scrollX.interpolate({ ...range, outputRange: [1, 0] }),
    };
    return {
      highlightX: scrollX.interpolate({ ...range, outputRange: [0, halfWidth] }),
      onHighlight: on,
      offHighlight: off,
    };
  }, [scrollX, pageWidth, halfWidth]);
  const onPagerScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true }),
    [scrollX],
  );
  const settleSide = (next: Side) => {
    if (next === sideRef.current) return;
    sideRef.current = next;
    setSide(next);
  };
  const onPageSettled = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    glidingRef.current = false;
    settleSide(event.nativeEvent.contentOffset.x >= windowWidth / 2 ? 'mood' : 'language');
  };
  const showSide = (value: Side) => {
    settleSide(value);
    pagerRef.current?.scrollTo({ x: pageOf(value) * windowWidth, animated: true });
  };
  // Turned or resized: the pages change width, so the pager goes back to the same page.
  useEffect(() => {
    pagerRef.current?.scrollTo({ x: pageOf(sideRef.current) * windowWidth, animated: false });
  }, [windowWidth]);

  // As on Favorites: the header's search icon opens a box that filters the side shown by name.
  // The language name counts too, so "hindi" finds हिंदी.
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const normalizedQuery = normalize(query);
  // Each typed letter, and the search box opening or closing, re-lays out the page: the pager
  // stays on the side shown.
  useEffect(() => {
    keepPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedQuery, searchOpen]);

  const toggleSearch = () => {
    // Closing clears the filter, so every cover is back.
    if (searchOpen) setQuery('');
    setSearchOpen((open) => !open);
  };

  const listOpen = openAlbum !== null || openMood !== null;
  const closeList = () => {
    setOpenAlbum(null);
    setOpenMood(null);
  };

  // Hardware Back in an album or mood goes back to the grid. Added after useAndroidBack's
  // listener, so it runs first.
  useEffect(() => {
    if (Platform.OS !== 'android' || !listOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeList();
      return true;
    });
    return () => subscription.remove();
  }, [listOpen]);

  const storiesIn = (language: StoryLanguage) =>
    stories.filter((story) => storyLanguage(story) === language);
  const storiesOfMood = (mood: Category | null) =>
    mood ? stories.filter((story) => story.category === mood) : stories;

  // The play functions are new on every app-state redraw (a story playing redraws it often): read
  // through refs, so the covers below aren't rebuilt (and redrawn) for that, e.g. mid-swipe.
  const playFromAlbumRef = useRef(playFromAlbum);
  playFromAlbumRef.current = playFromAlbum;
  const playInMoodRef = useRef(playInMood);
  playInMoodRef.current = playInMood;

  // Built again only when what they show changes (not on a side switch), so the memoised grids
  // keep their covers.
  const languageCovers = useMemo<Cover[]>(
    () =>
      STORY_ALBUMS.filter(
        (album) =>
          !normalizedQuery ||
          normalize(album.label).includes(normalizedQuery) ||
          normalize(album.language).includes(normalizedQuery),
      ).map((album) => {
        const albumStories = stories.filter((story) => storyLanguage(story) === album.language);
        return {
          key: album.language,
          label: album.label,
          icon: album.icon,
          stories: albumStories,
          playing: activeAlbum === album.language,
          open: () => setOpenAlbum(album.language),
          play: () => playFromAlbumRef.current(album.language, albumStories[0]),
        };
      }),
    [stories, normalizedQuery, activeAlbum],
  );
  const moodCovers = useMemo<Cover[]>(
    () =>
      MOODS.filter((mood) => !normalizedQuery || normalize(mood.label).includes(normalizedQuery)).map(
        (mood) => {
          const moodStories = mood.mood ? stories.filter((story) => story.category === mood.mood) : stories;
          return {
            key: mood.key,
            label: mood.label,
            icon: mood.icon,
            stories: moodStories,
            // All stories: only while neither a mood nor an album is being played.
            playing: mood.mood ? activeMood === mood.mood : !activeMood && !activeAlbum,
            open: () => setOpenMood(mood),
            play: () => playInMoodRef.current(mood.mood, moodStories[0]),
          };
        },
      ),
    [stories, normalizedQuery, activeAlbum, activeMood],
  );

  if (openAlbum || openMood) {
    const listStories = openAlbum ? storiesIn(openAlbum) : storiesOfMood(openMood?.mood ?? null);
    return (
      <SafeAreaView style={styles.container}>
        <Header
          title={openAlbum ? albumLabel(openAlbum) : openMood?.label ?? ''}
          showBack
          onBack={closeList}
        />
        <FlatList
          data={listStories}
          keyExtractor={(story) => story.id}
          contentContainerStyle={[styles.list, { paddingBottom: bottomSpace }]}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.empty}>
              {/* Watermark (as on Home / Search / Favorites): a faded music library. */}
              <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
                <MaterialIcons name="library-music" size={88} color={colors.textMuted} />
              </View>
              <Text style={styles.emptyTitle}>No stories yet</Text>
              <Text style={styles.emptySub}>
                {openAlbum
                  ? 'Stories you create in this language show up here.'
                  : 'Stories you create in this mood show up here.'}
              </Text>
            </View>
          }
          renderItem={({ item: story }) => (
            <StoryCard
              story={story}
              narrator={playingNarrator}
              onPress={() =>
                openAlbum ? playFromAlbum(openAlbum, story) : playInMood(openMood?.mood ?? null, story)
              }
            />
          )}
        />
      </SafeAreaView>
    );
  }

  const kind = kindOf(side);
  const shownQuery = query.trim();

  return (
    <SafeAreaView style={styles.container}>
      <Header
        title="Albums"
        showBack
        onBack={() => setCurrentScreen('NowPlaying')}
        rightElement={
          <TouchableOpacity
            style={styles.headerIcon}
            onPress={toggleSearch}
            accessibilityRole="button"
            accessibilityState={{ expanded: searchOpen }}
            accessibilityLabel={searchOpen ? 'Close search' : `Search ${kind}`}>
            <MaterialIcons name={searchOpen ? 'close' : 'search'} size={26} color={colors.textDark} />
          </TouchableOpacity>
        }
      />
      {/* Language | Mood: which albums the grid shows. Playing from one keeps Next in it. */}
      <View
        style={styles.switchBar}
        accessibilityRole="tablist"
        onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}>
        {/* The filled half: slides with the pager, under the labels. */}
        <Animated.View
          pointerEvents="none"
          style={[styles.switchHighlight, { width: halfWidth, transform: [{ translateX: highlightX }] }]}
        />
        {SIDES.map(({ side: value, label }) => {
          const white = onHighlight[value];
          const dark = offHighlight[value];
          return (
            <Pressable
              key={value}
              style={styles.switchHalf}
              onPress={() => showSide(value)}
              accessibilityRole="tab"
              accessibilityState={{ selected: side === value }}
              accessibilityLabel={label}>
              {/* Dark off the highlight, white on it: the two cross-fade with the swipe. */}
              <Animated.Text style={[styles.switchText, { opacity: dark }]}>{label}</Animated.Text>
              <Animated.View pointerEvents="none" style={[styles.switchLabelLayer, { opacity: white }]}>
                <Text style={[styles.switchText, styles.switchTextSelected]}>{label}</Text>
              </Animated.View>
            </Pressable>
          );
        })}
      </View>
      {searchOpen && (
        <View style={styles.searchBox}>
          <MaterialIcons name="search" size={22} color={colors.textMuted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder={`Search ${kind} by name`}
            placeholderTextColor={colors.placeholder}
            selectionColor={colors.primary}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel={`Search ${kind} by name`}
          />
          {query !== '' && (
            <Pressable
              style={styles.clearButton}
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search">
              <MaterialIcons name="cancel" size={20} color={colors.textMuted} />
            </Pressable>
          )}
        </View>
      )}
      <Animated.ScrollView
        ref={pagerRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        // The first layout opens it on the side being played; every later one (search box,
        // keyboard, rotation) keeps it on the side shown.
        onLayout={keepPage}
        // No Android stretch at the two ends: a swipe past Language or Mood stays still.
        overScrollMode="never"
        onScroll={onPagerScroll}
        scrollEventThrottle={16}
        onScrollBeginDrag={() => {
          draggingRef.current = true;
        }}
        onScrollEndDrag={() => {
          draggingRef.current = false;
        }}
        onMomentumScrollBegin={() => {
          glidingRef.current = true;
        }}
        onMomentumScrollEnd={onPageSettled}
        keyboardShouldPersistTaps="handled"
        style={styles.pager}>
        <CoverGrid
          pageSide="language"
          covers={languageCovers}
          width={windowWidth}
          coverWidth={coverWidth}
          coverHeight={coverHeight}
          bottomSpace={bottomSpace}
          query={shownQuery}
        />
        <CoverGrid
          pageSide="mood"
          covers={moodCovers}
          width={windowWidth}
          coverWidth={coverWidth}
          coverHeight={coverHeight}
          bottomSpace={bottomSpace}
          query={shownQuery}
        />
      </Animated.ScrollView>
    </SafeAreaView>
  );
};

export default AlbumsScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  headerIcon: {
    width: 44,
    height: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  // Language | Mood: one rounded bar, the picked half filled (as Home's active pill).
  switchBar: {
    flexDirection: 'row' as const,
    // Narrower than the page, centred; the height stays the same.
    width: 240,
    alignSelf: 'center' as const,
    marginTop: spacing.sm,
    padding: 4,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.pillBg,
  },
  switchHalf: {
    flex: 1,
    minHeight: 32,
    borderRadius: 16,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  // Inside the bar's padding; its width (one half) is set from the bar's measured width.
  switchHighlight: {
    position: 'absolute' as const,
    top: 4,
    bottom: 4,
    left: 4,
    borderRadius: 16,
    backgroundColor: colors.primary,
  },
  switchText: { ...theme.typography.section, color: colors.textDark },
  switchTextSelected: { color: colors.onPrimary },
  // The white label, exactly over the dark one.
  switchLabelLayer: {
    position: 'absolute' as const,
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  // The two pages fill the rest of the screen.
  pager: { flex: 1 },
  // Same box as Favorites and the Search page.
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
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  list: { padding: spacing.md, flexGrow: 1 },
  cardEmpty: { opacity: 0.5 },
  // Two covers per row, GRID_GAP apart (the cover's size comes from the screen width).
  gridRow: { gap: GRID_GAP },
  cover: {
    borderRadius: borderRadius.card,
    marginBottom: GRID_GAP,
    overflow: 'hidden' as const,
  },
  coverPress: {
    flex: 1,
    padding: 14,
    justifyContent: 'space-between' as const,
  },
  coverTop: {
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    justifyContent: 'space-between' as const,
  },
  coverArt: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.cardBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  coverEmoji: { fontSize: 24 },
  // Room on the right for the play button.
  coverInfo: { paddingRight: 48 },
  coverTitle: { ...theme.typography.cardTitle, color: colors.textDark },
  coverMeta: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
  coverPlayBtn: {
    position: 'absolute' as const,
    right: 12,
    bottom: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  playingBadge: {
    ...theme.typography.badge,
    color: colors.primary,
    backgroundColor: colors.purpleLightBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden' as const,
  },
  playBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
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
});
