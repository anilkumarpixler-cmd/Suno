import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAccountOwner } from '../services/deviceId';

// Device only, like recent searches: the stories this account played, newest first, kept per
// account (`@suno_recent_plays:user-5`), so on a shared phone nobody sees another's list.
const RECENT_PLAYS_STORAGE_KEY = '@suno_recent_plays';
const MAX_RECENT_PLAYS = 30;

export type RecentPlay = { storyId: string; playedAt: number };

const keyFor = (owner: string) => `${RECENT_PLAYS_STORAGE_KEY}:${owner}`;

// The last known list per account, in memory: the Recent page shows it on its first frame
// (no empty state blinking while storage is read). Kept up to date by every read and write.
const memory = new Map<string, RecentPlay[]>();

/** The signed-in account's list as last read or written, right away; undefined before the first
 * read (or signed out). */
export const peekRecentPlays = (): RecentPlay[] | undefined => {
  const owner = getAccountOwner();
  return owner ? memory.get(owner) : undefined;
};

const logStorageError = (operation: string, error: unknown) => {
  if (__DEV__) console.error(`Unable to ${operation} recently played`, error);
};

// Writes run one after another: a save reading the list while a remove (or another save) still
// writes would put removed stories back.
let writeChain: Promise<unknown> = Promise.resolve();
const queueWrite = <T>(task: () => Promise<T>): Promise<T> => {
  const run = writeChain.then(task, task);
  writeChain = run.catch(() => undefined);
  return run;
};

const readPlays = async (owner: string): Promise<RecentPlay[]> => {
  try {
    const value = await AsyncStorage.getItem(keyFor(owner));
    const parsed: unknown = value ? JSON.parse(value) : [];
    const plays = Array.isArray(parsed)
      ? parsed.filter(
          (item): item is RecentPlay =>
            Boolean(item) && typeof item.storyId === 'string' && typeof item.playedAt === 'number',
        )
      : [];
    memory.set(owner, plays);
    return plays;
  } catch (error) {
    logStorageError('read', error);
    return [];
  }
};

const writePlays = async (owner: string, plays: RecentPlay[]) => {
  memory.set(owner, plays);
  try {
    await AsyncStorage.setItem(keyFor(owner), JSON.stringify(plays));
  } catch (error) {
    logStorageError('save', error);
  }
};

/** The signed-in account's recently played stories, newest first; signed out: none. */
export const getRecentPlays = async (): Promise<RecentPlay[]> => {
  const owner = getAccountOwner();
  // In line with the writes: a read can never put an older list into memory after a newer write.
  return owner ? queueWrite(() => readPlays(owner)) : [];
};

/** A story started playing: to the top (played again: moved, not listed twice). The account at the
 * call: a save that finishes after a switch never lands in the next account's list. */
export const addRecentPlay = (storyId: string): Promise<RecentPlay[]> => {
  const owner = getAccountOwner();
  if (!owner) return Promise.resolve([]);
  return queueWrite(async () => {
    const plays = await readPlays(owner);
    const next = [{ storyId, playedAt: Date.now() }, ...plays.filter((play) => play.storyId !== storyId)].slice(
      0,
      MAX_RECENT_PLAYS,
    );
    await writePlays(owner, next);
    return next;
  });
};

/** ✕, a swipe, or the selected ones: only these go. Returns the list after it. */
export const removeRecentPlays = (storyIds: string[]): Promise<RecentPlay[]> => {
  const owner = getAccountOwner();
  if (!owner) return Promise.resolve([]);
  const gone = new Set(storyIds);
  return queueWrite(async () => {
    const next = (await readPlays(owner)).filter((play) => !gone.has(play.storyId));
    await writePlays(owner, next);
    return next;
  });
};

/** Clear all: only the signed-in account's list. */
export const clearRecentPlays = (): Promise<void> => {
  const owner = getAccountOwner();
  if (!owner) return Promise.resolve();
  memory.set(owner, []);
  return queueWrite(async () => {
    memory.set(owner, []);
    try {
      await AsyncStorage.removeItem(keyFor(owner));
    } catch (error) {
      logStorageError('clear', error);
    }
  });
};
