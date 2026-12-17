import Anthropic from '@anthropic-ai/sdk';
import { trackLabel } from '@moinbeats/core';
import { getJsonSetting, setJsonSetting, type Db } from './db.ts';
import type { QueueService } from './queue.ts';
import type { ProviderRegistry } from './providers/registry.ts';
import { ProviderError, type FetchFn } from './providers/types.ts';

/**
 * KI-DJ: aus einem Wunsch („spiel was Ruhiges“) macht eine KI eine kurze Songliste,
 * MoinBeats sucht die Songs bei den eingeschalteten Anbietern und stellt sie in die Warteschlange.
 */

export type DjProvider = 'claude' | 'openai';

export interface DjSettings {
  readonly provider: DjProvider;
  readonly apiKey: string;
  /** Nur „OpenAI-kompatibel“: z. B. https://api.openai.com/v1 oder http://ollama:11434/v1 */
  readonly baseUrl: string;
  readonly model: string;
  /** Songs pro Wunsch im Chat (!dj). */
  readonly chatSongs: number;
}

export interface DjSuggestion {
  readonly artist: string;
  readonly title: string;
}

export interface DjResult {
  readonly added: readonly string[];
  readonly failed: readonly string[];
}

const SETTINGS_KEY = 'dj.settings';
export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-5';
const DEFAULT_CHAT_SONGS = 3;
const MAX_SONGS = 10;
const MAX_PROMPT = 300;
const MAX_TOKENS = 2000;
const CONTEXT_SONGS = 15;

export const DEFAULT_DJ_SETTINGS: DjSettings = { provider: 'claude', apiKey: '', baseUrl: '', model: DEFAULT_CLAUDE_MODEL, chatSongs: DEFAULT_CHAT_SONGS };

const SYSTEM = [
  'Du bist der DJ eines Livestreams. Du schlägst echte, existierende Songs vor, die zum Wunsch passen.',
  'Antworte nur mit JSON in der Form {"songs":[{"artist":"…","title":"…"}]}, ohne weiteren Text.',
  'Nimm bekannte Studio-Versionen (keine Live-, Cover- oder Remix-Versionen, außer der Wunsch verlangt es).',
  'Wiederhole keine Songs, die gerade gespielt wurden oder in der Warteschlange stehen.',
].join(' ');

const SONGS_SCHEMA = {
  type: 'object',
  properties: {
    songs: {
      type: 'array',
      items: {
        type: 'object',
        properties: { artist: { type: 'string' }, title: { type: 'string' } },
        required: ['artist', 'title'],
        additionalProperties: false,
      },
    },
  },
  required: ['songs'],
  additionalProperties: false,
} as const;

/*
 * Erstes JSON-Objekt in einer Antwort (manche Modelle packen Text oder ``` drumherum).
 * Matches: "Hier: {"songs":[]} fertig" (Teil {"songs":[]})
 * Rejects: "keine Songs"
 * https://regex101.com/?regex=%5C%7B%5B%5Cs%5CS%5D*%5C%7D
 */
const JSON_OBJECT = /\{[\s\S]*\}/;

/**
 * Denk-Abschnitt eines Modells.
 * Matches: "<think>erst überlegen {x}</think>" · Rejects: "{\"songs\":[]}"
 * https://regex101.com/?regex=%3Cthink%3E%5B%5Cs%5CS%5D*%3F%3C%5C%2Fthink%3E&flags=g
 */
const THINK_BLOCK = /<think>[\s\S]*?<\/think>/g;

/** Songliste aus der KI-Antwort lesen; kaputte Einträge werden weggelassen. */
export function parseSuggestions(text: string, limit: number): DjSuggestion[] {
  const match = JSON_OBJECT.exec(text);
  if (!match) throw new ProviderError('Die KI hat keine Songliste geschickt.');
  let data: { songs?: unknown };
  try {
    data = JSON.parse(match[0]) as { songs?: unknown };
  } catch {
    throw new ProviderError('Die KI hat keine lesbare Songliste geschickt.');
  }
  const songs = Array.isArray(data.songs) ? data.songs : [];
  return songs
    .map((song: { artist?: unknown; title?: unknown }) => ({ artist: String(song?.artist ?? '').trim(), title: String(song?.title ?? '').trim() }))
    .filter((song) => song.title.length > 0)
    .slice(0, limit);
}

export class DjService {
  private readonly db: Db;
  private readonly queue: QueueService;
  private readonly providers: ProviderRegistry;
  private readonly fetchFn: FetchFn;

  constructor(db: Db, queue: QueueService, providers: ProviderRegistry, fetchFn: FetchFn = fetch) {
    this.db = db;
    this.queue = queue;
    this.providers = providers;
    this.fetchFn = fetchFn;
  }

  settings(): DjSettings {
    return { ...DEFAULT_DJ_SETTINGS, ...getJsonSetting<Partial<DjSettings>>(this.db, SETTINGS_KEY, {}) };
  }

  /** Für die Webseite: ohne Schlüssel. */
  publicSettings(): Omit<DjSettings, 'apiKey'> & { readonly hasKey: boolean } {
    const { apiKey, ...rest } = this.settings();
    return { ...rest, hasKey: apiKey.length > 0 };
  }

  /** Leerer Schlüssel behält den alten. */
  save(input: Partial<Record<keyof DjSettings, unknown>> & { readonly clearKey?: unknown }): void {
    const old = this.settings();
    const provider: DjProvider = input.provider === 'openai' ? 'openai' : 'claude';
    const key = typeof input.apiKey === 'string' && input.apiKey.trim() ? input.apiKey.trim() : old.apiKey;
    const model = typeof input.model === 'string' && input.model.trim() ? input.model.trim() : provider === 'claude' ? DEFAULT_CLAUDE_MODEL : old.model;
    const songs = Number(input.chatSongs);
    setJsonSetting(this.db, SETTINGS_KEY, {
      provider,
      apiKey: input.clearKey === true ? '' : key,
      baseUrl: typeof input.baseUrl === 'string' ? input.baseUrl.trim().replace(/\/+$/, '') : old.baseUrl,
      model,
      chatSongs: Number.isInteger(songs) && songs >= 1 ? Math.min(songs, MAX_SONGS) : old.chatSongs,
    });
  }

  /** Wunsch → Songs in die Warteschlange. */
  async play(prompt: string, count: number, requestedBy: string): Promise<DjResult> {
    const wish = prompt.trim().slice(0, MAX_PROMPT);
    if (!wish) throw new ProviderError('Bitte sag dem DJ, was er spielen soll.');
    const limit = Math.min(MAX_SONGS, Math.max(1, Math.round(count)));
    const suggestions = await this.suggest(wish, limit);
    const added: string[] = [];
    const failed: string[] = [];
    for (const song of suggestions) {
      const label = song.artist ? `${song.title} – ${song.artist}` : song.title;
      const found = await this.providers.resolveText(`${song.artist} ${song.title}`.trim());
      const result = found.track ? this.queue.add(found.track, { name: requestedBy, source: 'dj' }, true) : undefined;
      if (result?.ok) added.push(trackLabel(result.item));
      else failed.push(`${label} (${result && !result.ok ? result.error : (found.error ?? 'nicht gefunden')})`);
    }
    return { added, failed };
  }

  async suggest(wish: string, limit: number): Promise<DjSuggestion[]> {
    const settings = this.settings();
    const recent = [...this.queue.list(), ...this.queue.history(CONTEXT_SONGS)].slice(0, CONTEXT_SONGS).map(trackLabel);
    const user = `Wunsch: ${wish}\nAnzahl Songs: ${limit}\n${recent.length > 0 ? `Gerade gespielt oder in der Warteschlange: ${recent.join('; ')}` : ''}`;
    const text = settings.provider === 'claude' ? await this.askClaude(settings, user) : await this.askOpenAi(settings, user);
    const songs = parseSuggestions(text, limit);
    if (songs.length === 0) throw new ProviderError('Der DJ hat keine Songs gefunden. Versuch es mit einem anderen Wunsch.');
    return songs;
  }

  private async askClaude(settings: DjSettings, user: string): Promise<string> {
    if (!settings.apiKey) throw new ProviderError('Für den KI-DJ fehlt der Claude-API-Schlüssel (console.anthropic.com).');
    const client = new Anthropic({ apiKey: settings.apiKey, fetch: this.fetchFn, maxRetries: 1 });
    try {
      const response = await client.beta.messages.create({
        model: settings.model || DEFAULT_CLAUDE_MODEL,
        max_tokens: MAX_TOKENS,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SONGS_SCHEMA } },
        system: SYSTEM,
        messages: [{ role: 'user', content: user }],
      });
      if (response.stop_reason === 'refusal') throw new ProviderError('Claude möchte zu diesem Wunsch keine Songs vorschlagen.');
      return response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (err instanceof Anthropic.AuthenticationError) throw new ProviderError('Claude lehnt den API-Schlüssel ab.');
      if (err instanceof Anthropic.RateLimitError) throw new ProviderError('Claude ist gerade ausgelastet – gleich nochmal versuchen.');
      if (err instanceof Anthropic.APIError) throw new ProviderError(`Claude meldet einen Fehler (${err.status ?? 'ohne Status'}).`);
      throw new ProviderError('Claude ist nicht erreichbar.');
    }
  }

  /** OpenAI-kompatibel: OpenAI, Gemini, Groq, OpenRouter, NVIDIA, Ollama, LM Studio … */
  private async askOpenAi(settings: DjSettings, user: string): Promise<string> {
    if (!settings.baseUrl) throw new ProviderError('Für den KI-DJ fehlt die Adresse des KI-Dienstes.');
    if (!settings.model) throw new ProviderError('Für den KI-DJ fehlt der Modellname.');
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (settings.apiKey) headers.authorization = `Bearer ${settings.apiKey}`;
    let response: Response;
    try {
      response = await this.fetchFn(`${settings.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: settings.model,
          messages: [
            { role: 'system', content: SYSTEM },
            { role: 'user', content: user },
          ],
        }),
      });
    } catch {
      throw new ProviderError(`Der KI-Dienst unter ${settings.baseUrl} ist nicht erreichbar.`);
    }
    const HTTP_UNAUTHORIZED = 401;
    const HTTP_FORBIDDEN = 403;
    const HTTP_RATE_LIMIT = 429;
    if (response.status === HTTP_UNAUTHORIZED || response.status === HTTP_FORBIDDEN) throw new ProviderError('Der KI-Dienst lehnt den Schlüssel ab.');
    if (response.status === HTTP_RATE_LIMIT) throw new ProviderError('Der KI-Dienst ist gerade ausgelastet (Limit erreicht).');
    if (!response.ok) throw new ProviderError(`Der KI-Dienst meldet Fehler ${response.status}.`);
    const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    // Denk-Modelle (z. B. bei NVIDIA) schreiben ihre Überlegungen in <think>…</think> – die gehören nicht zur Songliste
    return (data.choices?.[0]?.message?.content ?? '').replace(THINK_BLOCK, '');
  }
}
