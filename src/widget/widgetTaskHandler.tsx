import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { stopDeviceMediaSession } from '../../modules/suno-media-session';
import { playerControls, type PlayerControls } from '../player/playerControls';
import type { StoryLanguage } from '../Types';
import { loadAndroidWidget } from './androidWidget';
import { PLAYER_WIDGET_NAME, renderPlayerWidget, WIDGET_ACTIONS } from './PlayerWidget';
import { readWidgetData, saveWidgetData } from './widgetData';
import { isWidgetPlayerActive, isWidgetPlayerOpening, openWidgetPlayer } from './widgetPlayer';

const SKIP_SECONDS = 10;

/** One widget button on a player (the app's, or the widget's own). */
const runClick = (
  controls: PlayerControls,
  clickAction: string | undefined,
  clickActionData: Record<string, unknown> | undefined,
) => {
  switch (clickAction) {
    case WIDGET_ACTIONS.toggle:
      controls.togglePlayPause();
      return;
    case WIDGET_ACTIONS.previous:
      controls.previous();
      return;
    case WIDGET_ACTIONS.next:
      controls.next();
      return;
    case WIDGET_ACTIONS.back:
      controls.skip(-SKIP_SECONDS);
      return;
    case WIDGET_ACTIONS.forward:
      controls.skip(SKIP_SECONDS);
      return;
    case WIDGET_ACTIONS.album: {
      const language = clickActionData?.language as StoryLanguage | undefined;
      if (language) controls.playAlbum(language);
      return;
    }
    default:
      return;
  }
};

/**
 * Android runs this in the background when the widget is added, resized, refreshed or tapped.
 * Player buttons are mostly handled natively first (android/.../widget/Player.java: straight to
 * the story card's session); they get here when there is no story card. With Suno's screen up
 * they reach the app's player; without it, the widget's own player (widgetPlayer), which plays
 * the story in the background, so Suno never opens. Taps on links (OPEN_APP) never get here.
 */
export async function widgetTaskHandler({
  widgetInfo,
  widgetAction,
  clickAction,
  clickActionData,
  renderWidget,
}: WidgetTaskHandlerProps) {
  if (widgetInfo.widgetName !== PLAYER_WIDGET_NAME || widgetAction === 'WIDGET_DELETED') return;
  const widgets = loadAndroidWidget();
  if (!widgets) return;

  if (widgetAction === 'WIDGET_CLICK') {
    // A player already on: the tap goes to it.
    const running = playerControls() ?? (isWidgetPlayerActive() ? await openWidgetPlayer() : null);
    if (running) {
      runClick(running, clickAction, clickActionData);
      return;
    }
    // ± 10 s with nothing playing has nothing to move: no story is started for it.
    if (clickAction === WIDGET_ACTIONS.back || clickAction === WIDGET_ACTIONS.forward) return;
    // Another tap while the widget's player is still opening: the first tap stands (a second ▶
    // would cancel the story the first one starts). Checked before the stale ⏸ below: the
    // preparing dots drawn for the first tap count as "playing" there.
    if (isWidgetPlayerOpening()) return;
    // A ⏸ still drawn from a player that is gone (Suno's process ended while it played): the tap
    // meant pause, so the widget only shows the story paused; no story starts.
    if (clickAction === WIDGET_ACTIONS.toggle && clickActionData?.shownPlaying === true) {
      const data = { ...(await readWidgetData()), live: false, isPlaying: false, isPreparing: false };
      await saveWidgetData(data);
      renderWidget(renderPlayerWidget(widgets, data, widgetInfo.height, widgetInfo.width));
      return;
    }

    // Started before any wait, so a quick second tap sees it opening.
    const opening = openWidgetPlayer();
    // Opening takes a few seconds (account, stories, narrator): the widget shows it at once.
    const saved = await readWidgetData();
    renderWidget(
      renderPlayerWidget(widgets, { ...saved, isPreparing: true, live: true }, widgetInfo.height, widgetInfo.width),
    );

    const controls = (await opening) ?? playerControls();
    if (controls) {
      // The widget's player, or Suno's screen if it came up meanwhile (it then plays the tap).
      runClick(controls, clickAction, clickActionData);
      return;
    }
    // Nothing can play (signed out, server not reachable): the "Starting story…" card the tap
    // started goes, and the widget shows the story paused.
    stopDeviceMediaSession();
    const data = { ...saved, live: false, isPlaying: false, isPreparing: false };
    await saveWidgetData(data);
    renderWidget(renderPlayerWidget(widgets, data, widgetInfo.height, widgetInfo.width));
    return;
  }

  // Added, resized or the 30-minute refresh: the last saved state. Not live unless a player runs.
  const saved = await readWidgetData();
  const data =
    playerControls() || isWidgetPlayerActive()
      ? saved
      : { ...saved, live: false, isPlaying: false, isPreparing: false };
  renderWidget(renderPlayerWidget(widgets, data, widgetInfo.height, widgetInfo.width));
}
