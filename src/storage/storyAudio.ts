import { Directory, File, Paths } from 'expo-file-system';
import Storage from 'expo-sqlite/kv-store';

/**
 * Finished narrator stories saved on the phone: a replay plays the local file (no server call,
 * no Backblaze download, works offline). Only the whole story file is kept (HLS parts are
 * temporary). One kv-store entry per story file; the audio itself is in documents/stories.
 */

const KEY_PREFIX = 'story-audio:';
/** Stories played longest ago are removed past this (about 50 stories of 20 min at 64 kbps). */
const CACHE_LIMIT_BYTES = 300 * 1024 * 1024;
/** Below this much free space on the phone the story is streamed only, not saved. */
const MIN_FREE_BYTES = 200 * 1024 * 1024;

type StoryAudioEntry = {
  storyId: string;
  voiceId: string;
  language: string;
  file: string;
  size: number;
  duration: number;
  savedAt: number;
  lastPlayedAt: number;
};

export type LocalStoryAudio = { uri: string; duration: number };

const MB = 1024 * 1024;
const formatMb = (bytes: number) => `${(bytes / MB).toFixed(1)} MB`;

/** Where each story plays from, in the dev console. */
export const logStoryPlay = (message: string) => {
  if (__DEV__) console.info(`[StoryPlay] ${message}`);
};

const logCache = (message: string) => {
  if (__DEV__) console.info(`[StoryCache] ${message}`);
};

/** FNV-1a of the story text plus its length: an edited story never plays its old audio. */
const hashText = (text: string) => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(36)}${text.length.toString(36)}`;
};

/** One file per story, narrator, language and text (another voice is another file). */
export const storyAudioKey = (storyId: string, voiceId: string, language: string, text: string) =>
  `${storyId}|${voiceId}|${language}|${hashText(text.trim())}`;

const fileNameFor = (key: string) => `${key.replace(/[^A-Za-z0-9_-]/g, '_')}.m4a`;

const storiesFolder = () => new Directory(Paths.document, 'stories');

const readEntry = async (key: string): Promise<StoryAudioEntry | null> => {
  try {
    const value = await Storage.getItemAsync(KEY_PREFIX + key);
    return value ? (JSON.parse(value) as StoryAudioEntry) : null;
  } catch {
    return null;
  }
};

const writeEntry = (key: string, entry: StoryAudioEntry) =>
  Storage.setItemAsync(KEY_PREFIX + key, JSON.stringify(entry));

const deleteFile = (name: string) => {
  try {
    const file = new File(storiesFolder(), name);
    if (file.exists) file.delete();
  } catch {
    // Already gone.
  }
};

const removeEntry = async (key: string, entry: StoryAudioEntry | null) => {
  if (entry) deleteFile(entry.file);
  await Storage.removeItemAsync(KEY_PREFIX + key).catch(() => false);
};

const readAllEntries = async (): Promise<[string, StoryAudioEntry][]> => {
  const keys = (await Storage.getAllKeysAsync()).filter((key) => key.startsWith(KEY_PREFIX));
  const entries = await Promise.all(
    keys.map(async (full) => {
      const key = full.slice(KEY_PREFIX.length);
      return [key, await readEntry(key)] as const;
    }),
  );
  return entries.filter((item): item is [string, StoryAudioEntry] => item[1] !== null);
};

// The story playing (or paused) now: cleanup never removes its file.
let playingKey = '';
export const setPlayingStoryAudio = (key: string) => {
  playingKey = key;
};

/** The saved file of this story, or null (not saved, or the file is gone). */
export const getLocalStory = async (key: string): Promise<LocalStoryAudio | null> => {
  const entry = await readEntry(key);
  if (!entry) return null;
  const file = new File(storiesFolder(), entry.file);
  if (!file.exists || file.size === 0) {
    logCache(`file missing, entry removed: ${entry.file}`);
    await removeEntry(key, entry);
    return null;
  }
  void writeEntry(key, { ...entry, lastPlayedAt: Date.now() }).catch(() => undefined);
  return { uri: file.uri, duration: entry.duration };
};

/** Whether this story is saved on the phone. Only looks: unlike getLocalStory, it does not count
 * as a play, so checking the next story never keeps it in the cache longer. */
export const hasLocalStory = async (key: string): Promise<boolean> => {
  try {
    const entry = await readEntry(key);
    if (!entry) return false;
    const file = new File(storiesFolder(), entry.file);
    return file.exists && file.size > 0;
  } catch {
    return false;
  }
};

/** A saved file that did not play: removed, so the next play streams and saves it again. */
export const dropStoryAudio = async (key: string) => {
  const entry = await readEntry(key);
  logCache(`broken file removed: ${entry?.file ?? key}`);
  await removeEntry(key, entry);
};

/** Removes the stories played longest ago until the cache is under its limit. */
const trimCache = async () => {
  const entries = await readAllEntries();
  let total = entries.reduce((sum, [, entry]) => sum + entry.size, 0);
  if (total <= CACHE_LIMIT_BYTES) return total;
  const oldestFirst = [...entries].sort((a, b) => a[1].lastPlayedAt - b[1].lastPlayedAt);
  for (const [key, entry] of oldestFirst) {
    if (total <= CACHE_LIMIT_BYTES) break;
    if (key === playingKey) continue;
    await removeEntry(key, entry);
    total -= entry.size;
    logCache(`limit reached, removed oldest: ${entry.file} (${formatMb(entry.size)})`);
  }
  return total;
};

const saving = new Set<string>();

const freeSpace = () => {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
};

/** Downloads the finished story once (in the background) so the next play is local. */
export const saveStoryAudio = async (
  key: string,
  meta: { storyId: string; voiceId: string; language: string; title: string },
  url: string,
  duration: number,
) => {
  if (saving.has(key)) return;
  saving.add(key);
  const name = fileNameFor(key);
  const tmpName = `${name}.tmp`;
  try {
    const existing = await readEntry(key);
    if (existing && new File(storiesFolder(), existing.file).exists) return;

    if (freeSpace() < MIN_FREE_BYTES) {
      logCache(`phone almost full, not saved: "${meta.title}" (stream only)`);
      return;
    }

    const folder = storiesFolder();
    if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
    deleteFile(tmpName);

    // A whole file first under .tmp: a cut download is never played as the story.
    logCache(`downloading "${meta.title}" from B2 (via server link)`);
    // `purpose=cache`: the server log tells this download apart from a play.
    const cacheUrl = `${url}${url.includes('?') ? '&' : '?'}purpose=cache`;
    const downloaded = await File.downloadFileAsync(cacheUrl, new File(folder, tmpName), {
      idempotent: true,
    });
    const size = downloaded.size;
    if (!size) throw new Error('empty download');
    deleteFile(name);
    downloaded.moveSync(new File(folder, name));

    const now = Date.now();
    await writeEntry(key, {
      storyId: meta.storyId,
      voiceId: meta.voiceId,
      language: meta.language,
      file: name,
      size,
      duration,
      savedAt: now,
      lastPlayedAt: now,
    });
    const total = await trimCache();
    logCache(`saved "${meta.title}" ${formatMb(size)} (cache ${formatMb(total)} / ${formatMb(CACHE_LIMIT_BYTES)})`);
  } catch (error) {
    deleteFile(tmpName);
    logCache(`save failed "${meta.title}": ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    saving.delete(key);
  }
};

/** A deleted story's files (every narrator and language). */
export const deleteStoryAudio = async (storyId: string) => {
  try {
    const entries = await readAllEntries();
    for (const [key, entry] of entries) {
      if (entry.storyId !== storyId) continue;
      await removeEntry(key, entry);
      logCache(`story deleted, removed: ${entry.file}`);
    }
  } catch {
    // Nothing saved for this story.
  }
};
