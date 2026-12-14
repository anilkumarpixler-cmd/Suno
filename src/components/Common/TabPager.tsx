import React, {
  createContext,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, type GestureType } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  makeMutable,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const SLIDE_MS = 250;
const EASE = Easing.bezier(0.4, 0, 0.2, 1);
// A flick this fast (px/s) moves on a page even after a short drag.
const FLICK_VELOCITY = 500;
// Past the first or last tab (or a page not built yet) the pages only stretch a little (part of a
// page), then come back.
const EDGE_STRETCH = 0.12;
const EDGE_RESISTANCE = 0.3;

/**
 * Where the tab bar's pill is, in tabs (1.5 = halfway between Search and Voices). It moves with the
 * finger during a swipe and with the pages on a tap, so the bar and the pages always move together
 * (the bar is outside the pager, so this is shared here, not through context).
 */
export const tabBarPosition = makeMutable(0);

type TabState = {
  /** The tab shown, once the pager is at rest on it; false on the neighbours built next to it. */
  active: boolean;
  /** It was reached by a swipe (not a tab tap or Back). */
  bySwipe: boolean;
};

const TabStateContext = createContext<TabState>({ active: true, bySwipe: false });
/** The pager's swipe, for sideways scrollers inside a tab that must keep their own swipe. */
const TabSwipeContext = createContext<GestureType | null>(null);

export const useTabState = () => useContext(TabStateContext);
export const useTabActive = () => useContext(TabStateContext).active;

/**
 * For a horizontal ScrollView inside a tab: wrap it in `<GestureDetector gesture={...}>` and a
 * sideways swipe on it scrolls it instead of changing the tab.
 */
export const useBlockTabSwipe = () => {
  const pagerSwipe = useContext(TabSwipeContext);
  return useMemo(() => {
    const native = Gesture.Native();
    return pagerSwipe ? native.blocksExternalGesture(pagerSwipe) : native;
  }, [pagerSwipe]);
};

export type TabPage = { key: string; Page: React.ComponentType };

type TabPagerProps = {
  pages: TabPage[];
  /** The tab to show; a change slides to a neighbour, or jumps further away. */
  index: number;
  /** A swipe came to rest on another tab. */
  onSettle: (index: number) => void;
};

type PageSlotProps = {
  Page: React.ComponentType;
  left: number;
  width: number;
  active: boolean;
  bySwipe: boolean;
};

/** One page. Memo: the pager's own updates (where it rests, the page built next) don't redraw it. */
const PageSlot = memo(({ Page, left, width, active, bySwipe }: PageSlotProps) => {
  const state = useMemo(() => ({ active, bySwipe }), [active, bySwipe]);
  return (
    <View
      style={[styles.page, { left, width }]}
      // Screen readers only read the tab that is shown.
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!active}>
      <TabStateContext.Provider value={state}>
        <Page />
      </TabStateContext.Provider>
    </View>
  );
});

/**
 * The tab pages side by side: a sideways swipe drags them with the finger and, on release, they
 * settle on the nearest page (or the next one after a flick). Only the shown tab and its two
 * neighbours are built, so the next page is ready before the finger moves; a drag never goes onto
 * a page that isn't built yet (that showed as an empty flash on a quick second swipe).
 */
export const TabPager = ({ pages, index, onSettle }: TabPagerProps) => {
  const reduceMotion = useReducedMotion();
  const count = pages.length;
  const { width: windowWidth } = useWindowDimensions();
  const [width, setWidth] = useState(windowWidth);
  const widthSV = useSharedValue(windowWidth);
  // Position in pages (1.5 = halfway between the second and third tab).
  const position = useSharedValue(index);
  // The page the pager is resting on; differs from `index` only while it moves there.
  const [shown, setShown] = useState(index);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const indexRef = useRef(index);
  indexRef.current = index;
  const onSettleRef = useRef(onSettle);
  onSettleRef.current = onSettle;
  // How the pager got to the page it rests on.
  const bySwipeRef = useRef(false);

  // Stable for the gesture: the swipe came to rest on `target`.
  const settle = useRef((target: number) => {
    if (target !== shownRef.current) bySwipeRef.current = true;
    setShown(target);
    if (target !== indexRef.current) onSettleRef.current(target);
  }).current;
  // A tab tap / Back move has arrived.
  const arrive = useRef((target: number) => {
    if (target === indexRef.current) setShown(target);
  }).current;

  // A tab tap or Back: slide to a neighbour, jump further away. Also runs after a swipe's own
  // settle (already there: nothing moves), and turns a slide around when a second tap goes back.
  // The pill starts on the tab shown (no fly-in when coming back from another page).
  useLayoutEffect(() => {
    cancelAnimation(tabBarPosition);
    tabBarPosition.value = index;
  }, []);

  useEffect(() => {
    if (index !== shownRef.current) bySwipeRef.current = false;
    // The pill always glides, also when the pages jump to a far tab (Home → Profile).
    tabBarPosition.value = withTiming(index, {
      duration: reduceMotion ? 0 : SLIDE_MS,
      easing: EASE,
    });
    const slide = Math.abs(index - shownRef.current) <= 1 && !reduceMotion;
    position.value = withTiming(
      index,
      { duration: slide ? SLIDE_MS : 0, easing: EASE },
      (done) => {
        if (done) scheduleOnRN(arrive, index);
      },
    );
  }, [index]);

  // Built: the shown tab and its neighbours, and (while it moves there) the new tab and its own.
  const isBuilt = (page: number) => Math.abs(page - index) <= 1 || Math.abs(page - shown) <= 1;
  let builtMask = 0;
  for (let page = 0; page < count; page += 1) if (isBuilt(page)) builtMask |= 1 << page;
  // The same, for the drag: set once the pages are in (after the commit), so a drag only goes
  // onto pages already drawn.
  const builtSV = useSharedValue(builtMask);
  useEffect(() => {
    builtSV.value = builtMask;
  }, [builtMask]);

  // Where the drag started and how far it may go (shared: each gesture callback is its own worklet).
  const startPos = useSharedValue(0);
  const lowSV = useSharedValue(0);
  const highSV = useSharedValue(0);

  const swipe = useMemo(() => {
    return Gesture.Pan()
      // Sideways only: a vertical move scrolls the page instead.
      .activeOffsetX([-20, 20])
      .failOffsetY([-12, 12])
      .onStart(() => {
        cancelAnimation(position);
        cancelAnimation(tabBarPosition);
        startPos.value = position.value;
        const base = Math.min(count - 1, Math.max(0, Math.round(position.value)));
        const built = (page: number) =>
          page >= 0 && page < count && ((builtSV.value >> page) & 1) === 1;
        lowSV.value = built(base - 1) ? base - 1 : base;
        highSV.value = built(base + 1) ? base + 1 : base;
      })
      .onUpdate((event) => {
        const raw = startPos.value - event.translationX / widthSV.value;
        const low = lowSV.value;
        const high = highSV.value;
        if (raw < low) position.value = low - Math.min(EDGE_STRETCH, (low - raw) * EDGE_RESISTANCE);
        else if (raw > high) {
          position.value = high + Math.min(EDGE_STRETCH, (raw - high) * EDGE_RESISTANCE);
        } else position.value = raw;
        tabBarPosition.value = position.value;
      })
      .onEnd((event) => {
        const pos = position.value;
        let target = Math.round(pos);
        if (event.velocityX < -FLICK_VELOCITY) target = Math.floor(pos) + 1;
        else if (event.velocityX > FLICK_VELOCITY) target = Math.ceil(pos) - 1;
        target = Math.min(highSV.value, Math.max(lowSV.value, target));
        tabBarPosition.value = withTiming(target, { duration: SLIDE_MS, easing: EASE });
        position.value = withTiming(target, { duration: SLIDE_MS, easing: EASE }, (done) => {
          if (done) scheduleOnRN(settle, target);
        });
      });
  }, [count]);

  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -position.value * widthSV.value }],
  }));
  const rowSize = useMemo(() => ({ width: width * count }), [width, count]);

  return (
    <TabSwipeContext.Provider value={swipe}>
      <GestureDetector gesture={swipe}>
        <View
          style={styles.root}
          onLayout={(event) => {
            const next = event.nativeEvent.layout.width;
            if (next <= 0) return;
            widthSV.value = next;
            setWidth(next);
          }}>
          <Animated.View style={[styles.row, rowSize, rowStyle]}>
            {pages.map(({ key, Page }, page) => {
              if (!isBuilt(page)) return null;
              // Active once the pager has come to rest on it.
              const active = page === index && page === shown;
              return (
                <PageSlot
                  key={key}
                  Page={Page}
                  left={page * width}
                  width={width}
                  active={active}
                  bySwipe={active && bySwipeRef.current}
                />
              );
            })}
          </Animated.View>
        </View>
      </GestureDetector>
    </TabSwipeContext.Provider>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  row: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  page: { position: 'absolute', top: 0, bottom: 0 },
});
