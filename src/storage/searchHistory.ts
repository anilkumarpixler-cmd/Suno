import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAccountOwner } from '../services/deviceId';

// Device only: recent searches never go to the server. Kept per account
// (`@suno_search_history:user-5`), so on a shared phone one user's searches never show for another.
export const SEARCH_HISTORY_STORAGE_KEY = '@suno_search_history';
const MAX_SEARCH_HISTORY = 10;

/** The account's own copy of the history. */
const keyFor = (owner: string) => `${SEARCH_HISTORY_STORAGE_KEY}:${owner}`;

/** Case and extra spaces don't matter: "  AARAV " finds "Aarav Goes to the Moon". */
export const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

// What may stand before a word: space and punctuation (also Hindi's । and ॥, and quotes).
const WORD_BOUNDARY = /[\s.,!?;:'"`()[\]{}<>\-–—…।॥“”‘’/\\|*_~+=&]/;

/** Where `word` starts a word in `text` (both normalized), or -1. "ravi" is found in "Ravi",
 * "ravi's" and "(ravi", but not inside "gravity"; "aar" still finds "Aarav". */
export const wordStartIndex = (text: string, word: string) => {
  if (!word) return -1;
  let at = text.indexOf(word);
  while (at !== -1) {
    if (at === 0 || WORD_BOUNDARY.test(text[at - 1])) return at;
    at = text.indexOf(word, at + 1);
  }
  return -1;
};

const logStorageError = (operation: string, error: unknown) => {
  if (__DEV__) console.error(`Unable to ${operation} search history`, error);
};

// History writes run one after another: a save that reads the list while a clear (or another
// save) is still writing would put the old searches back.
let writeChain: Promise<unknown> = Promise.resolve();
const queueWrite = <T>(task: () => Promise<T>): Promise<T> => {
  const run = writeChain.then(task, task);
  writeChain = run.catch(() => undefined);
  return run;
};

// Older builds kept one list for the whole phone. It moves, once, to the account signed in when
// this build first uses it, so nobody loses their recent searches.
let legacyMove: Promise<void> | null = null;
const moveLegacy = (owner: string): Promise<void> => {
  legacyMove ??= queueWrite(async () => {
    try {
      const legacy = await AsyncStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
      if (legacy === null) return;
      // The account's own list wins: it is newer than the phone-wide one.
      if ((await AsyncStorage.getItem(keyFor(owner))) === null) {
        await AsyncStorage.setItem(keyFor(owner), legacy);
      }
      await AsyncStorage.removeItem(SEARCH_HISTORY_STORAGE_KEY);
    } catch (error) {
      logStorageError('move older', error);
      // Tried again on the next read or write.
      legacyMove = null;
    }
  });
  return legacyMove;
};

const readHistory = async (owner: string): Promise<string[]> => {
  try {
    const value = await AsyncStorage.getItem(keyFor(owner));
    const parsed: unknown = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch (error) {
    logStorageError('read', error);
    return [];
  }
};

/** The signed-in account's recent searches, newest first; signed out: none. */
export const getSearchHistory = async (): Promise<string[]> => {
  const owner = getAccountOwner();
  if (!owner) return [];
  await moveLegacy(owner);
  return readHistory(owner);
};

// Bumped by "Clear all": a save asked for before it must not write the old list back.
let clearCount = 0;

/** Newest first; searching "MOON " again moves "moon" to the top instead of adding it twice. */
export const addSearchHistory = (query: string): Promise<string[]> => {
  // The account at the call: a save that finishes after a log out never lands in the next one.
  const owner = getAccountOwner();
  if (!owner) return Promise.resolve([]);
  const askedAt = clearCount;
  // Queued ahead of the save (never awaited inside it, which would wait on itself).
  void moveLegacy(owner);
  return queueWrite(() => saveSearch(owner, query, askedAt));
};

const saveSearch = async (owner: string, query: string, askedAt: number): Promise<string[]> => {
  const text = query.trim().replace(/\s+/g, ' ');
  const history = await readHistory(owner);
  if (!text || askedAt !== clearCount) return history;

  const key = normalize(text);
  const next = [text, ...history.filter((item) => normalize(item) !== key)].slice(
    0,
    MAX_SEARCH_HISTORY,
  );
  try {
    await AsyncStorage.setItem(keyFor(owner), JSON.stringify(next));
  } catch (error) {
    logStorageError('save', error);
  }
  return next;
};

/** The ✕ on one recent search: only that one goes (the signed-in account's list). Returns the
 * list after it. Queued with saves and clears, so a save finishing meanwhile can't bring it back. */
export const removeSearchHistory = (query: string): Promise<string[]> => {
  const owner = getAccountOwner();
  if (!owner) return Promise.resolve([]);
  void moveLegacy(owner);
  return queueWrite(async () => {
    const key = normalize(query);
    const next = (await readHistory(owner)).filter((item) => normalize(item) !== key);
    try {
      await AsyncStorage.setItem(keyFor(owner), JSON.stringify(next));
    } catch (error) {
      logStorageError('save', error);
    }
    return next;
  });
};

/** "Clear all": only the signed-in account's searches. */
export const clearSearchHistory = (): Promise<boolean> => {
  const owner = getAccountOwner();
  clearCount += 1;
  if (!owner) return Promise.resolve(false);
  // The older phone-wide list moves first, so it can't come back after the clear.
  void moveLegacy(owner);
  return queueWrite(async () => {
    try {
      await AsyncStorage.removeItem(keyFor(owner));
      return true;
    } catch (error) {
      logStorageError('clear', error);
      return false;
    }
  });
};

/** Changes on every "Clear all": a save's result from before it is stale for the screen. */
export const searchHistoryClearCount = () => clearCount;
