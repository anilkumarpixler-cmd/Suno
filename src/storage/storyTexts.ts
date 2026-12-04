import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAccountOwner } from '../services/deviceId';

/**
 * The full text of server stories, by server id. The list (GET /api/stories) carries no text, and
 * a story's text never changes, so each one is downloaded once (GET /api/stories/{id}) and kept.
 * One key per story: a single key holding every story would pass Android's ~2 MB entry limit.
 */
export type StoryText = { content: string; narratorId: string | null };

const PREFIX = '@suno_story_text';
const keyFor = (owner: string, id: number) => `${PREFIX}:${owner}:${id}`;

const logError = (operation: string, error: unknown) => {
  if (__DEV__) console.error(`Unable to ${operation} story texts`, error);
};

const parse = (value: string | null): StoryText | null => {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object') return null;
    const { content, narratorId } = parsed as Partial<StoryText>;
    if (typeof content !== 'string') return null;
    return { content, narratorId: typeof narratorId === 'string' ? narratorId : null };
  } catch {
    return null;
  }
};

/** The saved texts of `ids` (missing ones are left out). Signed out: none. */
export const getStoryTexts = async (ids: number[]): Promise<Map<number, StoryText>> => {
  const texts = new Map<number, StoryText>();
  const owner = getAccountOwner();
  if (!owner || ids.length === 0) return texts;
  try {
    const entries = await AsyncStorage.multiGet(ids.map((id) => keyFor(owner, id)));
    entries.forEach(([, value], index) => {
      const text = parse(value);
      if (text) texts.set(ids[index], text);
    });
  } catch (error) {
    logError('read', error);
  }
  return texts;
};

/** Saves one story's text for the account signed in now (signed out: not saved). */
export const saveStoryText = async (id: number, text: StoryText): Promise<void> => {
  const owner = getAccountOwner();
  if (!owner) return;
  try {
    await AsyncStorage.setItem(keyFor(owner, id), JSON.stringify(text));
  } catch (error) {
    logError('save', error);
  }
};
