import { CreateStoryInput, Story, Voice } from '../Types';
import { isStoryLanguage } from '../Data/albums';
import { StoryText, getStoryTexts, saveStoryText } from '../storage/storyTexts';
import { readRecordingBase64 } from '../storage/voiceAudio';
import { API_BASE_URL } from './apiConfig';
import { getActiveUserId, getFreshAccessToken, refreshTokens } from './authSession';
import { withDeviceId } from './deviceId';
import { categoryArtwork, estimateDuration, mapStoryTypeToCategory } from './storySpeech';

type VoiceDto = {
  id: string;
  name: string;
  languages?: string[];
  status?: Voice['status'];
  state?: Voice['state'];
  state_error?: string | null;
  isDefault?: boolean;
  is_default?: boolean;
  avatar?: string;
  audioUri?: string;
  audio_url?: string;
};

const GPU_NOT_CONNECTED = 'GPU not connected';
const SERVER_NOT_CONNECTED = 'Server not connected';

/** The phone could not reach the PC server (not a GPU or story error). */
export const isServerNotConnected = (message: string) => message === SERVER_NOT_CONNECTED;

/** The server is reachable but the GPU gives no audio: the story goes on in System Voice. */
export const VOICE_NOT_RESPONDING = 'Cloned voice is not responding';

// The start of a narrator story waits on the GPU for its first part (seconds when it works). A GPU
// that hangs would keep the story on "Preparing" for good: past this it plays in System Voice.
const STORY_START_TIMEOUT_MS = 45_000;

/** A server message as one short line for the user: no URLs or setup hints. */
const shortError = (message: string) => {
  if (/gpu|colab|kaggle|tunnel|notebook|cuda/i.test(message)) return GPU_NOT_CONNECTED;
  return message.replace(/\s*\(?https?:\/\/\S+\)?/gi, '').trim() || SERVER_NOT_CONNECTED;
};

const toVoice = (item: VoiceDto): Voice => ({
  id: item.id,
  name: item.name,
  languages: item.languages || ['English'],
  status: item.status || 'Ready',
  state: item.state,
  stateError: item.state_error ? shortError(item.state_error) : undefined,
  isDefault: item.isDefault ?? item.is_default ?? false,
  avatar: item.avatar || '👤',
  audioUri: item.audioUri || item.audio_url,
});

const SOMETHING_WENT_WRONG = 'Something went wrong. Please try again.';

const readError = async (response: Response) => {
  let data: { detail?: unknown; message?: unknown };
  try {
    data = await response.json();
  } catch {
    // Not JSON: a tunnel's own error page, so the PC server isn't there.
    return SERVER_NOT_CONNECTED;
  }
  if (typeof data?.detail === 'string') return shortError(data.detail);
  // FastAPI 422: a list of field errors; the first one's message is the reason.
  if (Array.isArray(data?.detail)) {
    const first: unknown = data.detail[0];
    const msg = first && typeof first === 'object' ? (first as { msg?: unknown }).msg : undefined;
    if (typeof msg === 'string' && msg.trim()) return shortError(msg);
  }
  if (typeof data?.message === 'string' && data.message.trim()) return shortError(data.message);
  // The server answered, so it is reachable: never "Server not connected" here.
  return SOMETHING_WENT_WRONG;
};

/** `timeout`: no answer by then, the request is dropped with its own message. `userId`: the
 * account the request is made as (default: the active one at the call). An expired login is
 * refreshed once and the request sent again. */
const apiFetch = async (
  path: string,
  init?: RequestInit,
  timeout?: { ms: number; message: string },
  userId: number | null = getActiveUserId(),
) => {
  const send = async () => {
    // Refreshed first when expired (e.g. right after switching account): no 401 and second send.
    // Before the timer, so a refresh doesn't use up the request's time.
    const token = await getFreshAccessToken(userId);
    const controller = timeout ? new AbortController() : null;
    const timer = controller && timeout ? setTimeout(() => controller.abort(), timeout.ms) : null;
    try {
      const response = await fetch(`${API_BASE_URL}${path}`, {
        ...init,
        headers: await withDeviceId({
          ...(init?.headers as Record<string, string> | undefined),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        }),
        signal: controller?.signal,
      });
      return { response, token };
    } catch {
      throw new Error(controller?.signal.aborted && timeout ? timeout.message : SERVER_NOT_CONNECTED);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  const first = await send();
  if (first.response.status !== 401 || userId === null) return first.response;
  if (!(await refreshTokens(userId, first.token))) return first.response;
  return (await send()).response;
};

export const fetchVoices = async (): Promise<Voice[]> => {
  const response = await apiFetch('/v1/voices');
  if (!response.ok) throw new Error(await readError(response));
  const data: unknown = await response.json();
  return Array.isArray(data) ? data.map((item) => toVoice(item as VoiceDto)) : [];
};

export const uploadVoice = async (
  name: string,
  languages: string[],
  audioUri: string,
): Promise<Voice> => {
  // The account at the tap: reading the file and the health check take a moment, and a switch
  // meanwhile must not save this recording for the other account.
  const owner = getActiveUserId();
  const { base64, filename } = await readRecordingBase64(audioUri);

  // Offline, or a tunnel answering with its own error page: the server isn't there.
  const health = await apiFetch('/health');
  if (!health.ok) throw new Error(SERVER_NOT_CONNECTED);

  // apiFetch turns only a lost connection into "Server not connected"; the server's own message,
  // e.g. "… failed: …", reaches the toast.
  const response = await apiFetch(
    '/v1/voices/json',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        languages,
        audio_base64: base64,
        filename,
      }),
    },
    undefined,
    owner,
  );
  if (!response.ok) throw new Error(await readError(response));
  return toVoice((await response.json()) as VoiceDto);
};

export const setDefaultVoiceOnServer = async (voiceId: string): Promise<Voice> => {
  const response = await apiFetch(`/v1/voices/${voiceId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ is_default: true }),
  });
  if (!response.ok) throw new Error(await readError(response));
  return toVoice((await response.json()) as VoiceDto);
};

export const deleteVoiceOnServer = async (voiceId: string): Promise<void> => {
  const response = await apiFetch(`/v1/voices/${voiceId}`, { method: 'DELETE' });
  if (!response.ok) throw new Error(await readError(response));
};

export type SupportRequestType = 'problem' | 'contact' | 'feedback' | 'rating' | 'feature' | 'story_request';

export type SupportRequestInput = {
  type: SupportRequestType;
  /** The form's answers by field key. */
  fields: Record<string, string>;
  /** Rate App only: 1–5. */
  rating?: number;
  appVersion: string;
  platform: string;
  osVersion: string;
  /** Report a Problem only. */
  theme?: 'dark' | 'light';
};

/** Help & Support → Send: saved on the server. Returns its number (shown as "#12"). Throws
 * "Server not connected" when the server can't be reached. */
export const sendSupportRequest = async (input: SupportRequestInput): Promise<number> => {
  const response = await apiFetch('/v1/support', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: input.type,
      fields: input.fields,
      rating: input.rating,
      app_version: input.appVersion,
      platform: input.platform,
      os_version: input.osVersion,
      theme: input.theme,
    }),
  });
  if (!response.ok) throw new Error(await readError(response));
  const data = (await response.json()) as { id: number };
  return data.id;
};

type StoryDto = {
  id: number;
  child_name: string;
  age: number | null;
  language: string;
  title: string;
  content: string;
  story_type: string | null;
  narrator_id: string | null;
  status: string;
  audio_url: string | null;
  duration_seconds: number | null;
  created_at: string;
};

/** Server ids get a prefix, so they never match a built-in (`s1`) or older local (`s_…`) story id. */
export const SERVER_STORY_PREFIX = 'srv_';

const toStory = (item: StoryDto): Story => {
  // The server keeps no icon: it follows the story type, so saved stories get it on every load.
  const category = mapStoryTypeToCategory(item.story_type ?? '');
  return {
    id: `${SERVER_STORY_PREFIX}${item.id}`,
    title: item.title,
    description: item.content.slice(0, 80),
    category,
    duration: item.duration_seconds ?? estimateDuration(item.content),
    narratorId: item.narrator_id ?? '',
    artwork: categoryArtwork(category),
    progress: 0,
    isFavorite: false,
    script: item.content,
    // One of the albums' languages (src/Data/albums.ts), else English like older stories.
    language: isStoryLanguage(item.language) ? item.language : 'English',
    childName: item.child_name || undefined,
    age: item.age ?? undefined,
  };
};

/** A row of GET /api/stories: no text (that comes from GET /api/stories/{id}). */
type StoryListDto = Pick<StoryDto, 'id' | 'title' | 'age' | 'language' | 'story_type' | 'created_at'>;

// Stories per page: one more page is asked for when the list is scrolled to its end.
export const STORY_PAGE_SIZE = 5;
// Texts not saved yet (first start, new stories) are fetched this many at a time.
const STORY_TEXT_FETCHES_AT_ONCE = 4;

// The server runs with redirect_slashes=False: the trailing slash is required.
const fetchStoryList = async (offset: number): Promise<StoryListDto[]> => {
  const response = await apiFetch(`/api/stories/?limit=${STORY_PAGE_SIZE}&offset=${offset}`);
  if (!response.ok) throw new Error(await readError(response));
  const data: unknown = await response.json();
  return Array.isArray(data) ? (data as StoryListDto[]) : [];
};

/** One story's full text, saved for next time. null: no longer on the server. */
const fetchStoryText = async (id: number): Promise<StoryText | null> => {
  const response = await apiFetch(`/api/stories/${id}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(await readError(response));
  const item = (await response.json()) as StoryDto;
  const text: StoryText = { content: item.content, narratorId: item.narrator_id };
  await saveStoryText(id, text);
  return text;
};

export type StoriesPage = {
  stories: Story[];
  /** Rows the server sent: the next page starts at `offset + count`. */
  count: number;
  /** A full page came back, so there may be more after it. */
  hasMore: boolean;
};

/**
 * One page of server stories (newest first) with their text: the list page, then the text of
 * each story on it not saved on the phone yet (a story's text never changes, so it is downloaded
 * only once).
 */
export const fetchStoriesPage = async (offset: number): Promise<StoriesPage> => {
  const list = await fetchStoryList(offset);
  const ids = list.map((item) => item.id);
  const texts = await getStoryTexts(ids);
  const missing = ids.filter((id) => !texts.has(id));
  // A few at a time: a first start with hundreds of stories doesn't flood the server.
  for (let start = 0; start < missing.length; start += STORY_TEXT_FETCHES_AT_ONCE) {
    const batch = missing.slice(start, start + STORY_TEXT_FETCHES_AT_ONCE);
    const fetched = await Promise.all(batch.map(fetchStoryText));
    fetched.forEach((text, index) => {
      if (text) texts.set(batch[index], text);
    });
  }
  const stories = list.flatMap((item) => {
    const text = texts.get(item.id);
    if (!text) return [];
    return [toStory({ ...item, content: text.content, narrator_id: text.narratorId } as StoryDto)];
  });
  return { stories, count: list.length, hasMore: list.length === STORY_PAGE_SIZE };
};

export const createStoryOnServer = async (input: CreateStoryInput): Promise<Story> => {
  const response = await apiFetch('/api/stories/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      child_name: input.childName,
      age: input.age ?? null,
      language: input.language,
      title: input.title,
      content: input.script,
      story_type: input.storyType,
      narrator_id: input.narratorId || null,
    }),
  });
  if (!response.ok) throw new Error(await readError(response));
  const created = (await response.json()) as StoryDto;
  // Saved now, so the next list refresh doesn't download the text again.
  await saveStoryText(created.id, { content: created.content, narratorId: created.narrator_id });
  return toStory(created);
};

export type StoryItem = {
  text: string;
  language: string;
  voiceId: string;
};

/**
 * A story start: `ready` is the saved file (instant). `streaming` is being read on the GPU one
 * chunk at a time and plays from `playlistUrl` (HLS): one growing playlist the player follows by
 * itself, closed once the story is read. The whole file will be at `audioUrl`. `pending` is the
 * same read without a playlist (its whole file once `waitStoryAudio` reports ready). `cancelled`
 * means the play was stopped before the server started it.
 */
export type StoryRead =
  | { kind: 'ready'; key: string; audioUrl: string }
  | {
      kind: 'streaming';
      key: string;
      audioUrl: string;
      playlistUrl: string;
      /** Words in each chunk, to estimate the length of the chunks not read yet. */
      chunkWords: number[];
      /** The chunk the read starts at (0, or later when resuming). */
      startChunk: number;
      /** Where the server continues the story (ms): the resume point, or with `resumeReset` the
       * first part not read yet (the resume point was past it). */
      startMs: number;
      resumeReset: boolean;
    }
  | { kind: 'pending'; key: string; audioUrl: string }
  | { kind: 'cancelled' };

export type StoryAudioStatus = { status: 'ready' | 'pending' } | { status: 'failed'; detail: string };

/** Story in an enrolled narrator's voice. `playId` lets `cancelStoryPlay` stop its reading;
 * `resumeMs` (a story heard halfway) makes the server read on from there first. */
export const readStory = async (
  text: string,
  language: string,
  voiceId: string,
  playId: string,
  resumeMs = 0,
): Promise<StoryRead> => {
  const response = await apiFetch(
    '/v1/tts/stream',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        language,
        voice_id: voiceId,
        play_id: playId,
        resume_ms: Math.max(0, Math.round(resumeMs)),
      }),
    },
    { ms: STORY_START_TIMEOUT_MS, message: VOICE_NOT_RESPONDING },
  );
  if (!response.ok) throw new Error(await readError(response));
  const data = await response.json();
  if (data.cancelled) return { kind: 'cancelled' };
  const key = String(data.story_key || '');
  if (data.cached && typeof data.audio_url === 'string') {
    return { kind: 'ready', key, audioUrl: data.audio_url };
  }
  const chunkCount = Number(data.chunk_count) || 0;
  if (
    data.streaming &&
    typeof data.final_audio_url === 'string' &&
    typeof data.playlist_url === 'string' &&
    chunkCount > 0
  ) {
    const words: unknown[] = Array.isArray(data.chunk_words) ? data.chunk_words : [];
    return {
      kind: 'streaming',
      key,
      audioUrl: data.final_audio_url,
      playlistUrl: data.playlist_url,
      chunkWords: Array.from({ length: chunkCount }, (_, index) =>
        Math.max(1, Number(words[index]) || 1),
      ),
      startChunk: Math.max(0, Number(data.start_chunk) || 0),
      startMs: Math.max(0, Number(data.start_ms) || 0),
      resumeReset: Boolean(data.resume_reset),
    };
  }
  if (data.streaming && typeof data.final_audio_url === 'string') {
    return { kind: 'pending', key, audioUrl: data.final_audio_url };
  }
  throw new Error('Story has no text to read.');
};

/** Waits (up to 25 s, server side) for the story's whole file. */
export const waitStoryAudio = (key: string) => waitStoryFile(`/v1/tts/stream/${key}/final/wait`);

/** A story being read: `made*` is the part that can be played (chunks from 0 without a gap). */
export type StoryStreamStatus = {
  status: 'ready' | 'generating' | 'failed' | 'stopped';
  madeChunks: number;
  madeMs: number;
  detail: string;
};

const STREAM_STATUSES: StoryStreamStatus['status'][] = ['ready', 'generating', 'failed', 'stopped'];

export const getStoryStatus = async (key: string): Promise<StoryStreamStatus> => {
  const response = await apiFetch(`/v1/tts/stream/${key}/status`);
  if (!response.ok) throw new Error(await readError(response));
  const data = await response.json();
  return {
    status: STREAM_STATUSES.find((status) => status === data.status) ?? 'generating',
    madeChunks: Math.max(0, Number(data.made_chunks) || 0),
    madeMs: Math.max(0, Number(data.made_ms) || 0),
    detail: shortError(String(data.detail || 'Story could not be read')),
  };
};

/** The listener paused at `positionMs`: the server reads only a few chunks past it. Best effort. */
export const pauseStoryStream = (key: string, positionMs: number) => {
  void apiFetch(
    `/v1/tts/stream/${key}/pause?position_ms=${Math.max(0, Math.round(positionMs))}`,
    { method: 'POST' },
  ).catch(() => undefined);
};

/** Playing again after a pause: the server reads on (also a stream stopped meanwhile). Best effort. */
export const resumeStoryStream = (key: string) => {
  void apiFetch(`/v1/tts/stream/${key}/resume`, { method: 'POST' }).catch(() => undefined);
};

/** Where the listener is, so a later play of this story continues there. Best effort. */
export const saveStoryProgress = (key: string, positionMs: number) => {
  void apiFetch(`/v1/tts/stream/${key}/progress`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ position_ms: Math.max(0, Math.round(positionMs)) }),
  }).catch(() => undefined);
};

const waitStoryFile = async (path: string): Promise<StoryAudioStatus> => {
  const response = await apiFetch(`${path}?timeout=25`);
  if (!response.ok) throw new Error(await readError(response));
  const data = await response.json();
  if (data.status === 'failed') {
    return { status: 'failed', detail: shortError(String(data.detail || 'Story could not be read')) };
  }
  return { status: data.status === 'ready' ? 'ready' : 'pending' };
};

/** Stops reading a story nobody listens to any more. Best effort, never throws. */
export const cancelStoryPlay = (playId: string) => {
  void apiFetch(`/v1/tts/stream/play/${encodeURIComponent(playId)}`, {
    method: 'DELETE',
  }).catch(() => undefined);
};

/** Background start of a story's reading, so it is ready sooner. Best effort, never throws. */
export const prefetchStory = (item: StoryItem) => {
  void apiFetch('/v1/tts/stream/prefetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: item.text, language: item.language, voice_id: item.voiceId }),
  }).catch(() => undefined);
};
