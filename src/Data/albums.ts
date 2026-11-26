import { Story, StoryLanguage } from '../Types';

export type StoryAlbum = { language: StoryLanguage; label: string; icon: string };

/** One album per story language, in the order Albums shows them. The one list of story languages:
 * Create's language pills, the server-story check, Albums, Search and the widget all read it, so a
 * new language is added here (and to `StoryLanguage` in Types). */
export const STORY_ALBUMS: StoryAlbum[] = [
  { language: 'English', label: 'English', icon: '🇬🇧' },
  { language: 'Hindi', label: 'हिंदी', icon: '🇮🇳' },
  { language: 'Hinglish', label: 'Hinglish', icon: '🗣️' },
];

/** A language the app has an album for (a server value not in the list is not one). */
export const isStoryLanguage = (value: unknown): value is StoryLanguage =>
  STORY_ALBUMS.some((album) => album.language === value);

/** Built-in and older stories have no language: they are spoken (and grouped) as English. */
export const storyLanguage = (story: Story): StoryLanguage => story.language || 'English';

export const albumLabel = (language: StoryLanguage) =>
  STORY_ALBUMS.find((album) => album.language === language)?.label ?? language;
