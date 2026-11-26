import { useEffect } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useApp } from '@/Context/AppContext';
import { storyLanguage } from '@/Data/albums';
import type { StoryLanguage } from '@/Types';

/**
 * Deep link from the home screen widget when Suno wasn't running:
 * sunostories://play?story=<id> plays that story, ?album=<language> plays that album.
 * Waits for the story list (a cold start loads it first); a story or album that is gone (deleted,
 * another account) just opens Home.
 */
export default function PlayFromWidgetScreen() {
  const { story: storyId, album } = useLocalSearchParams<{ story?: string; album?: string }>();
  const { stories, storiesStatus, playStory, playFromAlbum, setCurrentScreen } = useApp();
  const loading = storiesStatus === 'loading';

  useEffect(() => {
    if (loading) return;
    if (album) {
      const language = album as StoryLanguage;
      const first = stories.find((story) => storyLanguage(story) === language);
      if (first) playFromAlbum(language, first);
      else setCurrentScreen('Home');
      return;
    }
    const story = stories.find((item) => item.id === storyId);
    if (story) playStory(story, true);
    else setCurrentScreen('Home');
    // Once the list is in: a later refresh must not start it again.
  }, [loading, storyId, album]);

  return null;
}
