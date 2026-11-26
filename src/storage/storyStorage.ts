import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAccountOwner } from '../services/deviceId';
import { Story } from '../Types';

// Every key below is kept per account (`@suno_stories:user-5`), so on a shared phone one
// user's favorites, deleted stories and cloned audio never show for another.
export const STORIES_STORAGE_KEY = '@suno_stories';
// Ids of deleted stories: server stories come from the server, not storage, and would
// otherwise come back on the next start (the server has no delete).
const DELETED_STORIES_STORAGE_KEY = '@suno_deleted_stories';
// Changes to server stories (favorite, progress, cloned audio), by id. Those stories aren't in
// the saved list, so their changes are kept here and applied on top of the server's list.
const STORY_CHANGES_STORAGE_KEY = '@suno_story_changes';

export type StoryChanges = Record<string, Partial<Story>>;

/** The account's own copy of a key. */
const keyFor = (base: string, owner: string) => `${base}:${owner}`;

const logStorageError = (operation: string, error: unknown) => {
  if (__DEV__) console.error(`Unable to ${operation} stories`, error);
};

// Writes read the saved value, change it and write it back. Run them one at a time, or two at
// once (progress saving while toggling favorite) would lose one of the changes.
let writeQueue: Promise<unknown> = Promise.resolve();
const queueWrite = <T>(write: () => Promise<T>): Promise<T> => {
  const result = writeQueue.then(write);
  writeQueue = result.catch(() => undefined);
  return result;
};

// Older builds kept one copy for the whole phone. It moves, once, to the account signed in when
// this build first runs (its data, or a mix nobody can split), so nobody loses their favorites.
const LEGACY_KEYS = [STORIES_STORAGE_KEY, STORY_CHANGES_STORAGE_KEY, DELETED_STORIES_STORAGE_KEY];
let legacyMigration: Promise<void> | null = null;

const migrateLegacy = (owner: string): Promise<void> => {
  legacyMigration ??= queueWrite(async () => {
    try {
      const present = (await AsyncStorage.multiGet(LEGACY_KEYS)).filter(
        (entry): entry is [string, string] => entry[1] !== null,
      );
      if (present.length === 0) return;
      const owned = await AsyncStorage.multiGet(present.map(([key]) => keyFor(key, owner)));
      // The account's own copy wins: it is newer than the phone-wide one.
      const toCopy = present.filter((_, index) => owned[index][1] === null);
      if (toCopy.length > 0) {
        await AsyncStorage.multiSet(toCopy.map(([key, value]) => [keyFor(key, owner), value]));
      }
      await AsyncStorage.multiRemove(present.map(([key]) => key));
    } catch (error) {
      logStorageError('move older', error);
      // Tried again on the next read or write.
      legacyMigration = null;
    }
  });
  return legacyMigration;
};

/** The signed-in account, its older phone-wide data moved in first. null: signed out. */
const accountForRead = async (): Promise<string | null> => {
  const owner = getAccountOwner();
  if (owner) await migrateLegacy(owner);
  return owner;
};

/**
 * Runs `write` for the account signed in at the call, also when it finishes after a log out
 * (cloned audio arriving late), so it never lands in the next account. Signed out: not saved.
 */
const queueAccountWrite = (write: (owner: string) => Promise<boolean>): Promise<boolean> => {
  const owner = getAccountOwner();
  if (!owner) return Promise.resolve(false);
  // Queued ahead of the write (never awaited inside it, which would wait on itself).
  void migrateLegacy(owner);
  return queueWrite(() => write(owner));
};

const readStoryChanges = async (owner: string): Promise<StoryChanges | null> => {
  try {
    const value = await AsyncStorage.getItem(keyFor(STORY_CHANGES_STORAGE_KEY, owner));
    const parsed: unknown = value ? JSON.parse(value) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as StoryChanges)
      : {};
  } catch (error) {
    logStorageError('read changes of', error);
    return null;
  }
};

export const getStoryChanges = async (): Promise<StoryChanges> => {
  const owner = await accountForRead();
  return owner ? (await readStoryChanges(owner)) || {} : {};
};

const readStories = async (owner: string): Promise<Story[] | null> => {
  try {
    const value = await AsyncStorage.getItem(keyFor(STORIES_STORAGE_KEY, owner));
    if (!value) return [];

    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as Story[]) : [];
  } catch (error) {
    logStorageError('read', error);
    return null;
  }
};

export const getStories = async (): Promise<Story[]> => {
  const owner = await accountForRead();
  return owner ? (await readStories(owner)) || [] : [];
};

const readDeletedIds = async (owner: string): Promise<string[]> => {
  try {
    const value = await AsyncStorage.getItem(keyFor(DELETED_STORIES_STORAGE_KEY, owner));
    const parsed: unknown = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch (error) {
    logStorageError('read deleted', error);
    return [];
  }
};

export const saveStory = (story: Story): Promise<boolean> => queueAccountWrite(async (owner) => {
  try {
    const stories = await readStories(owner);
    if (!stories) return false;

    const storyToSave = {
      ...story,
      id: story.id || `s_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    };
    await AsyncStorage.setItem(
      keyFor(STORIES_STORAGE_KEY, owner),
      JSON.stringify([storyToSave, ...stories]),
    );
    return true;
  } catch (error) {
    logStorageError('save', error);
    return false;
  }
});

export const getStoryById = async (id: string): Promise<Story | null> => {
  const stories = await getStories();
  return stories.find((story) => story.id === id) || null;
};

export const updateStory = (id: string, updates: Partial<Story>): Promise<boolean> =>
  queueAccountWrite(async (owner) => {
    try {
      const stories = await readStories(owner);
      if (!stories) return false;

      if (stories.some((story) => story.id === id)) {
        const updatedStories = stories.map((story) => (
          story.id === id ? { ...story, ...updates, id } : story
        ));
        await AsyncStorage.setItem(keyFor(STORIES_STORAGE_KEY, owner), JSON.stringify(updatedStories));
        return true;
      }

      // A late write (progress, cloned audio) for a deleted story must not leave an entry behind.
      if ((await readDeletedIds(owner)).includes(id)) return false;

      // Built-in story: keep the change on its own.
      const changes = await readStoryChanges(owner);
      if (!changes) return false;
      await AsyncStorage.setItem(
        keyFor(STORY_CHANGES_STORAGE_KEY, owner),
        JSON.stringify({ ...changes, [id]: { ...changes[id], ...updates } }),
      );
      return true;
    } catch (error) {
      logStorageError('update', error);
      return false;
    }
  });

export const deleteStory = (id: string): Promise<boolean> => queueAccountWrite(async (owner) => {
  try {
    const stories = await readStories(owner);
    if (!stories) return false;

    await AsyncStorage.setItem(
      keyFor(STORIES_STORAGE_KEY, owner),
      JSON.stringify(stories.filter((story) => story.id !== id)),
    );
    // A built-in story's saved favorite / progress / audio goes with it.
    const changes = await readStoryChanges(owner);
    if (changes && changes[id]) {
      const rest = { ...changes };
      delete rest[id];
      await AsyncStorage.setItem(keyFor(STORY_CHANGES_STORAGE_KEY, owner), JSON.stringify(rest));
    }
    return true;
  } catch (error) {
    logStorageError('delete', error);
    return false;
  }
});

export const getDeletedStoryIds = async (): Promise<string[]> => {
  const owner = await accountForRead();
  return owner ? readDeletedIds(owner) : [];
};

export const markStoryDeleted = (id: string): Promise<boolean> => queueAccountWrite(async (owner) => {
  try {
    const ids = await readDeletedIds(owner);
    if (ids.includes(id)) return true;
    await AsyncStorage.setItem(
      keyFor(DELETED_STORIES_STORAGE_KEY, owner),
      JSON.stringify([...ids, id]),
    );
    return true;
  } catch (error) {
    logStorageError('mark deleted', error);
    return false;
  }
});

/** The signed-in account's saved stories and changes (its deleted ids stay). */
export const clearStories = async (): Promise<boolean> => {
  try {
    const owner = await accountForRead();
    if (!owner) return false;
    await AsyncStorage.multiRemove([
      keyFor(STORIES_STORAGE_KEY, owner),
      keyFor(STORY_CHANGES_STORAGE_KEY, owner),
    ]);
    return true;
  } catch (error) {
    logStorageError('clear', error);
    return false;
  }
};
