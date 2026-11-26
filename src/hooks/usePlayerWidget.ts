import { useEffect, useRef } from 'react';
import { useApp } from '../Context/AppContext';
import { STORY_ALBUMS, storyLanguage } from '../Data/albums';
import { useAppTheme } from '../Theme/ThemeProvider';
import { registerPlayerControls } from '../player/playerControls';
import { setStoryProgress, store } from '../store';
import { loadAndroidWidget } from '../widget/androidWidget';
import { PLAYER_WIDGET_NAME, renderPlayerWidget } from '../widget/PlayerWidget';
import { PlayerWidgetData, saveWidgetData } from '../widget/widgetData';
import { takeOverWidgetPlayer, type WidgetHandover } from '../widget/widgetPlayer';

/**
 * Android Player widget: lets its buttons reach this app's player, and redraws it when something
 * it shows changes (story, play / pause, preparing, narrator, album, album counts), never on the
 * playback clock. An account change closes the player and reloads the stories, so the widget
 * follows to the new account's state by itself.
 */
export const usePlayerWidget = () => {
  const app = useApp();
  const appRef = useRef(app);
  appRef.current = app;
  // What the widget shows now, for the redraw when the app's screen closes.
  const shownRef = useRef<PlayerWidgetData | null>(null);
  // The story the widget played with Suno closed, until the app goes on with it.
  const handoverRef = useRef<WidgetHandover | null>(null);

  // The buttons: always the latest actions (the app's functions change on every render).
  useEffect(() => {
    const widgets = loadAndroidWidget();
    if (!widgets) return;
    // The widget's own player stops here: one player at a time, the app's from now on.
    handoverRef.current = takeOverWidgetPlayer();
    // No story loaded in the app: the widget's ▶ / ⏮ / ⏭ play the first one (of the album, else
    // of all stories), without opening Now Playing. True when it did.
    const playFirstIfIdle = () => {
      const current = appRef.current;
      if (current.activeStory) return false;
      const album = current.activeAlbum;
      const first = current.stories.find((story) => !album || storyLanguage(story) === album);
      if (first) current.continueFromWidget(first, album, true);
      return true;
    };
    registerPlayerControls({
      togglePlayPause: () => {
        if (!playFirstIfIdle()) void appRef.current.togglePlayPause();
      },
      next: () => {
        if (!playFirstIfIdle()) appRef.current.playNextStory(false);
      },
      previous: () => {
        if (!playFirstIfIdle()) appRef.current.playPreviousStory(false);
      },
      skip: (seconds) => appRef.current.skipTime(seconds),
      playAlbum: (language) => {
        const first = appRef.current.stories.find((story) => storyLanguage(story) === language);
        if (first) appRef.current.playFromAlbum(language, first);
      },
    });
    return () => {
      registerPlayerControls(null);
      // The app's screen closed: drawn with links (taps open Suno), never with controls that
      // nothing would act on, so no tap is lost.
      const shown = shownRef.current;
      if (!shown) return;
      const data: PlayerWidgetData = { ...shown, live: false, isPlaying: false, isPreparing: false };
      void saveWidgetData(data);
      void widgets
        .requestWidgetUpdate({
          widgetName: PLAYER_WIDGET_NAME,
          renderWidget: (info) => renderPlayerWidget(widgets, data, info.height, info.width),
        })
        .catch(() => undefined);
    };
  }, []);

  const { activeStory, playingNarrator, isPlaying, isPreparingAudio, activeAlbum, stories } = app;

  // Once the app's stories are in, the widget's story goes on from where the widget was.
  useEffect(() => {
    const handover = handoverRef.current;
    if (!handover || app.storiesStatus === 'loading') return;
    handoverRef.current = null;
    // Something else already plays (a deep link, a tap): that one stays.
    if (app.activeStory) return;
    const story = stories.find((item) => item.id === handover.story.id);
    if (!story) return;
    // The widget's position wins over any earlier progress of this story (resume reads the store).
    store.dispatch(setStoryProgress({ id: story.id, progress: handover.positionSec }));
    app.continueFromWidget({ ...story, progress: handover.positionSec }, handover.album, handover.playing);
  }, [app.storiesStatus, stories]);
  const albums = STORY_ALBUMS.map((album) => ({
    language: album.language,
    label: album.label,
    count: stories.filter((story) => storyLanguage(story) === album.language).length,
  }));
  const albumCounts = albums.map((album) => album.count).join(',');
  const narrator = playingNarrator?.name || 'System Voice';
  // The widget takes the app's Appearance and theme color (redrawn when they change).
  const { mode: appearance, accent } = useAppTheme();

  useEffect(() => {
    const widgets = loadAndroidWidget();
    if (!widgets) return;
    const data: PlayerWidgetData = {
      story: activeStory
        ? { id: activeStory.id, title: activeStory.title, narrator, emoji: activeStory.artwork || '📖' }
        : null,
      isPlaying,
      isPreparing: isPreparingAudio,
      activeAlbum,
      albums,
      live: true,
      theme: { appearance, accent },
    };
    shownRef.current = data;
    void saveWidgetData(data);
    // No widget on the home screen: nothing to redraw.
    void widgets
      .requestWidgetUpdate({
        widgetName: PLAYER_WIDGET_NAME,
        renderWidget: (info) => renderPlayerWidget(widgets, data, info.height, info.width),
      })
      .catch(() => undefined);
  }, [
    activeStory?.id,
    activeStory?.title,
    activeStory?.artwork,
    narrator,
    isPlaying,
    isPreparingAudio,
    activeAlbum,
    albumCounts,
    appearance,
    accent,
  ]);
};
