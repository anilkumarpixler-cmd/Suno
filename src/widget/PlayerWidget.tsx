import React from 'react';
import type { WidgetRepresentation } from 'react-native-android-widget';
import { STORY_ALBUMS } from '../Data/albums';
import { buildPalette, THEME_ACCENTS, type ColorScheme, type ThemeAccent } from '../Theme/Index';
import type { StoryLanguage } from '../Types';
import type { AndroidWidgetModule } from './androidWidget';
import type { PlayerWidgetData } from './widgetData';

/** The widget's name in app.json (react-native-android-widget plugin) and the native receiver. */
export const PLAYER_WIDGET_NAME = 'Player';

/** Click actions the background task handles (widgetTaskHandler). */
export const WIDGET_ACTIONS = {
  toggle: 'TOGGLE',
  previous: 'PREV',
  next: 'NEXT',
  // ± 10 s: no longer drawn (the widget has ⏮ ▶/⏸ ⏭ only); still handled for a widget drawn
  // before this, until its next redraw.
  back: 'BACK10',
  forward: 'FWD10',
  album: 'ALBUM',
} as const;

// Player sizes (dp / sp): large on a tall widget (the player gets the room, not the albums), full
// from 4×3, compact on a lower widget (4×2) so the albums still fit under the player.
// head: the title row's height. bigArt: the story icon on the left at most (it never makes the
// player taller than its title row + controls: head + gap + play).
const SIZES = {
  large: { padding: 12, head: 56, bigArt: 112, title: 18, line: 3, appIcon: 32, gap: 12, play: 68, playIcon: 36, side: 52, sideIcon: 30, divider: 10 },
  full: { padding: 10, head: 44, bigArt: 92, title: 16, line: 2, appIcon: 28, gap: 6, play: 52, playIcon: 28, side: 44, sideIcon: 26, divider: 8 },
  compact: { padding: 8, head: 36, bigArt: 76, title: 15, line: 0, appIcon: 24, gap: 4, play: 44, playIcon: 24, side: 36, sideIcon: 22, divider: 6 },
} as const;
// The card's sides: border, horizontal padding, and the gap right of the story icon.
const CARD_SIDES = 2 + 14 * 2 + 12;
const MIN_ART = 48;
type Sizes = (typeof SIZES)[keyof typeof SIZES];
// Below this height the player is compact.
const COMPACT_BELOW_HEIGHT = 190;

/** Everything above the album tiles: border, padding, the player (title row and controls, with the
 * story icon beside them) and the divider block, plus 4 dp so a rounding never clips the tiles. */
const aboveTilesHeight = (size: Sizes) =>
  2 + size.padding * 2 + size.head + size.gap + size.play + size.divider * 2 + 1 + 4;

// Album tiles stay small: at most MAX_TILE_HEIGHT. Height left over goes to the player (its
// controls are centered in it), so the albums sit at the bottom with no empty band under them.
const MIN_TILE_HEIGHT = 28;
const MAX_TILE_HEIGHT = 64;
// Below this height (about 147 dp) there is no room for the albums: player only.
const ALBUMS_MIN_HEIGHT = aboveTilesHeight(SIZES.compact) + MIN_TILE_HEIGHT;

/** The largest player that still leaves the albums their full (small) tiles. */
const sizeFor = (heightDp: number): Sizes => {
  if (heightDp >= aboveTilesHeight(SIZES.large) + MAX_TILE_HEIGHT) return SIZES.large;
  return heightDp < COMPACT_BELOW_HEIGHT ? SIZES.compact : SIZES.full;
};
// From this tile height the tile stacks flag, name and count; below it, one line each.
const TALL_TILE_MIN_HEIGHT = 60;

/** The album's flag, as on the Albums page (STORY_ALBUMS). */
const albumIcon = (language: StoryLanguage) =>
  STORY_ALBUMS.find((album) => album.language === language)?.icon ?? '📚';

const APP_ICON = require('../../assets/images/widget-app-icon.png');

/** The widget library's color format (Theme/Index colors are all #RRGGBB). */
type Hex = `#${string}`;

type Palette = {
  /** The card's soft gradient: light, the app's Home header colors (gradients.hero); dark, teal. */
  gradientFrom: Hex;
  gradientTo: Hex;
  /** Album tiles and the story circle on the gradient: a white (dark mode: light) glassy card. */
  surface: Hex;
  border: Hex;
  text: Hex;
  muted: Hex;
  dim: Hex;
  accent: Hex;
  /** Icons and text on the accent color (▶, the active album). */
  onAccent: Hex;
};

const hex = (color: string) => color as Hex;

// The widget's dark mode background: dark teal (top left → bottom right), with a teal border.
const DARK_GRADIENT = ['#134048', '#0B262B'] as const;
const DARK_BORDER = '#235B63';

// WCAG contrast of two #RRGGBB colors.
const luminance = (hex: string) => {
  const channel = (index: number) => {
    const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
};
const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

/** The app's colors for this Appearance and theme color (Theme/Index, as the app builds them). */
const paletteFor = (scheme: ColorScheme, accent: ThemeAccent): Palette => {
  const { colors, gradients } = buildPalette(scheme, accent);
  const light = scheme === 'light';
  return {
    // Light: the app's Home header gradient. Dark: a dark teal gradient (every theme color).
    gradientFrom: hex(light ? gradients.hero[0] : DARK_GRADIENT[0]),
    gradientTo: hex(light ? gradients.hero[1] : DARK_GRADIENT[1]),
    surface: hex(light ? `${colors.cardBg}D9` : '#FFFFFF14'),
    border: hex(light ? colors.borderLight : DARK_BORDER),
    text: hex(colors.textDark),
    // Light: the text color at 70 %, so the narrator line stays readable on the pastel gradient
    // (the theme's muted gray is under 4:1 there).
    muted: hex(light ? `${colors.textDark}B3` : colors.textMuted),
    dim: hex(`${colors.textMuted}66`),
    accent: hex(colors.primary),
    // White, unless the app's dark background reads better on a bright (dark mode) accent.
    onAccent: hex(
      contrast(colors.onPrimary, colors.primary) >= contrast(colors.background, colors.primary)
        ? colors.onPrimary
        : colors.background,
    ),
  };
};

// Material icon shapes (24×24), drawn as SVG so they stay sharp at any size.
const ICON_PATHS = {
  previous: 'M6 6h2v12H6zm3.5 6l8.5 6V6z',
  play: 'M8 5v14l11-7z',
  pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
  preparing:
    'M6 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
  next: 'M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z',
} as const;

const svg = (path: string, color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="${path}"/></svg>`;

type Click = { clickAction: string; clickActionData?: Record<string, unknown> };

const openApp: Click = { clickAction: 'OPEN_APP' };

/**
 * The Player widget: the loaded story's big icon on the left; on its right the title and ⏮ ▶/⏸ ⏭;
 * the albums (story languages) below. The buttons play in the background and never open Suno:
 * the app's player while it runs, else the widget's own (widgetPlayer.ts). Only the story (icon,
 * title) and the app icon open Suno. `widgets`: the loaded library, so this file never imports it
 * where it can't run.
 */
export const renderPlayerWidget = (
  widgets: AndroidWidgetModule,
  data: PlayerWidgetData,
  heightDp: number,
  widthDp: number,
): WidgetRepresentation => {
  const { FlexWidget, TextWidget, SvgWidget, ImageWidget } = widgets;
  const { story } = data;
  const size = sizeFor(heightDp);
  // The story icon: as big as the size allows, while ⏮ ▶ ⏭ still fit on its right.
  const controlsWidth = size.side * 2 + size.play + 24;
  const art = Math.max(MIN_ART, Math.min(size.bigArt, Math.floor(widthDp - CARD_SIDES - controlsWidth)));
  const artFont = Math.round(art * 0.5);
  const showAlbums = heightDp >= ALBUMS_MIN_HEIGHT;
  const tileHeight = Math.max(
    MIN_TILE_HEIGHT,
    Math.min(MAX_TILE_HEIGHT, heightDp - aboveTilesHeight(size)),
  );
  const tallTiles = tileHeight >= TALL_TILE_MIN_HEIGHT;

  // A control: always in the background (Suno running or not).
  const control = (action: string, data?: Record<string, unknown>): Click => ({
    clickAction: action,
    clickActionData: data,
  });

  // Always in the background, never opens Suno. No story yet: it plays the first story (of the
  // album, else of all stories).
  // shownPlaying: the button showed ⏸. Tapped with no player behind it (Suno's process ended while
  // it played), it only redraws the widget paused, never starts a story (widgetTaskHandler).
  const playClick: Click = control(WIDGET_ACTIONS.toggle, {
    ...(story ? { story: story.id } : {}),
    shownPlaying: data.isPlaying || data.isPreparing,
  });
  const playIcon = data.isPreparing ? ICON_PATHS.preparing : data.isPlaying ? ICON_PATHS.pause : ICON_PATHS.play;

  const card = (colors: Palette) => {
    // ⏮ / ⏭ work with no story too (they start the first one).
    const sideButton = (path: string, action: string, label: string) => (
      <FlexWidget
        {...control(action)}
        accessibilityLabel={label}
        style={{ width: size.side, height: size.side, alignItems: 'center', justifyContent: 'center' }}>
        <SvgWidget svg={svg(path, colors.text)} style={{ width: size.sideIcon, height: size.sideIcon }} />
      </FlexWidget>
    );

    return (
      <FlexWidget
        style={{
          height: 'match_parent',
          width: 'match_parent',
          flexDirection: 'column',
          paddingHorizontal: 14,
          paddingVertical: size.padding,
          borderRadius: 22,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundGradient: { from: colors.gradientFrom, to: colors.gradientTo, orientation: 'TL_BR' },
        }}>
        {/* The player: the story's big icon on the left (opens Suno); on its right the title row
            and the controls. Takes the height the albums don't use. */}
        <FlexWidget style={{ width: 'match_parent', flex: 1, flexDirection: 'row', alignItems: 'center' }}>
          <FlexWidget
            {...openApp}
            accessibilityLabel={story ? `${story.title}, open Suno` : 'Open Suno'}
            style={{
              width: art,
              height: art,
              borderRadius: Math.round(art * 0.24),
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.surface,
              marginRight: 12,
            }}>
            <TextWidget text={story?.emoji || '📖'} style={{ fontSize: artFont }} />
          </FlexWidget>

          <FlexWidget style={{ flex: 1, height: 'match_parent', flexDirection: 'column' }}>
            {/* Title and narrator (open Suno), and the app icon top right. */}
            <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center' }}>
              <FlexWidget
                {...openApp}
                accessibilityLabel={story ? `${story.title}, open Suno` : 'Open Suno'}
                style={{ flex: 1, flexDirection: 'column' }}>
                <TextWidget
                  text={story?.title ?? 'No story yet'}
                  maxLines={1}
                  truncate="END"
                  style={{ fontSize: size.title, fontWeight: '700', color: colors.text }}
                />
                <TextWidget
                  text={
                    story
                      ? data.isPreparing
                        ? `Preparing ${story.narrator}…`
                        : story.narrator
                      : 'Tap ▶ to play a story'
                  }
                  maxLines={1}
                  truncate="END"
                  style={{ fontSize: 12, color: colors.muted, marginTop: size.line }}
                />
              </FlexWidget>
              <ImageWidget
                {...openApp}
                accessibilityLabel="Open Suno"
                image={APP_ICON}
                imageWidth={size.appIcon}
                imageHeight={size.appIcon}
                radius={8}
                style={{ marginLeft: 10 }}
              />
            </FlexWidget>

            {/* ⏮ ▶/⏸ ⏭ — under the title, centered in the height left. */}
            <FlexWidget
              style={{
                width: 'match_parent',
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-around',
                marginTop: size.gap,
              }}>
              {sideButton(ICON_PATHS.previous, WIDGET_ACTIONS.previous, 'Previous story')}
              <FlexWidget
                {...playClick}
                accessibilityLabel={
                  data.isPreparing
                      ? 'Preparing, tap to cancel'
                      : data.isPlaying
                        ? 'Pause'
                        : 'Play'
                }
                style={{
                  width: size.play,
                  height: size.play,
                  borderRadius: size.play / 2,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.accent,
                }}>
                <SvgWidget
                  svg={svg(playIcon, colors.onAccent)}
                  style={{ width: size.playIcon, height: size.playIcon }}
                />
              </FlexWidget>
              {sideButton(ICON_PATHS.next, WIDGET_ACTIONS.next, 'Next story')}
            </FlexWidget>
          </FlexWidget>
        </FlexWidget>

        {/* Albums: one tile per story language (its flag, name and story count); a tap plays it
            (like its ▶ on the Albums page). */}
        {showAlbums ? (
          <FlexWidget style={{ width: 'match_parent', flexDirection: 'column', marginTop: size.divider }}>
            <FlexWidget style={{ width: 'match_parent', height: 1, backgroundColor: colors.border }} />
            <FlexWidget
              style={{
                width: 'match_parent',
                flexDirection: 'row',
                flexGap: 8,
                marginTop: size.divider,
              }}>
              {data.albums.map((album) => {
                const empty = album.count === 0;
                const active = data.activeAlbum === album.language && !!story;
                const click: Click | Record<string, never> = empty
                  ? {}
                  : control(WIDGET_ACTIONS.album, { language: album.language });
                // Text color on the tile; the count reads at full contrast too (name bold, count not).
                const tileText = active ? colors.onAccent : empty ? colors.dim : colors.text;
                const name = (
                  <TextWidget
                    text={album.label}
                    maxLines={1}
                    truncate="END"
                    style={{ fontSize: 12, fontWeight: '700', color: tileText }}
                  />
                );
                const count = (
                  <TextWidget
                    text={String(album.count)}
                    style={{ fontSize: 12, fontWeight: '400', color: tileText }}
                  />
                );
                return (
                  <FlexWidget
                    key={album.language}
                    {...click}
                    accessibilityLabel={`${album.label} album, ${album.count} ${album.count === 1 ? 'story' : 'stories'}`}
                    style={{
                      flex: 1,
                      height: tileHeight,
                      borderRadius: 16,
                      flexDirection: tallTiles ? 'column' : 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingHorizontal: 4,
                      backgroundColor: active ? colors.accent : colors.surface,
                    }}>
                    {/* Arrays, not fragments: the widget library can't draw a fragment. */}
                    {tallTiles
                      ? [
                          <TextWidget
                            key="icon"
                            text={albumIcon(album.language)}
                            style={{ fontSize: 20 }}
                          />,
                          <FlexWidget key="name" style={{ marginTop: 2 }}>
                            {name}
                          </FlexWidget>,
                          <FlexWidget key="count">{count}</FlexWidget>,
                        ]
                      : // A low widget: the same tile on one line (flag, name, count).
                        [
                          <TextWidget
                            key="icon"
                            text={albumIcon(album.language)}
                            style={{ fontSize: 14, marginRight: 4 }}
                          />,
                          <FlexWidget key="name">{name}</FlexWidget>,
                          <FlexWidget key="count" style={{ marginLeft: 4 }}>
                            {count}
                          </FlexWidget>,
                        ]}
                  </FlexWidget>
                );
              })}
            </FlexWidget>
          </FlexWidget>
        ) : null}
      </FlexWidget>
    );
  };

  // The app's theme color and Appearance (older saved data: purple, following the phone).
  const saved = data.theme;
  const accent: ThemeAccent = saved && THEME_ACCENTS.includes(saved.accent) ? saved.accent : 'purple';
  const appearance = saved?.appearance ?? 'system';
  if (appearance === 'light' || appearance === 'dark') return card(paletteFor(appearance, accent));
  return { light: card(paletteFor('light', accent)), dark: card(paletteFor('dark', accent)) };
};
