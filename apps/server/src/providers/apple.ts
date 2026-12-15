import { createPrivateKey, sign } from 'node:crypto';
import type { Track } from '@moinbeats/core';
import { ProviderError, type FetchFn, type ProviderAdapter, type ProviderSettings } from './types.ts';

export const APPLE_API = 'https://api.music.apple.com/v1';
const MS_PER_SECOND = 1000;
const SECONDS_PER_DAY = 86_400;
/** Apple erlaubt bis zu 6 Monate; 30 Tage reichen und begrenzen den Schaden, falls ein Token wegkommt. */
const TOKEN_DAYS = 30;
/** Neues Token, wenn das alte in weniger als einem Tag abläuft. */
const RENEW_BEFORE_S = SECONDS_PER_DAY;
const SEARCH_RESULTS = 5;
const ARTWORK_SIZE = '300';
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const DEFAULT_STOREFRONT = 'de';

/*
 * Team-ID und Key-ID von Apple: 10 Großbuchstaben/Ziffern.
 * Matches: "ABCDE12345"
 * Rejects: "abc", "ABCDE123456"
 * https://regex101.com/?regex=%5E%5BA-Z0-9%5D%7B10%7D%24
 */
const APPLE_ID = /^[A-Z0-9]{10}$/;

/*
 * Storefront = zweistelliger Ländercode.
 * Matches: "de", "us"
 * Rejects: "deu", "DE1"
 * https://regex101.com/?regex=%5E%5Ba-z%5D%7B2%7D%24
 */
const STOREFRONT = /^[a-z]{2}$/;

interface SongResource {
  readonly id: string;
  readonly attributes?: {
    readonly name?: string;
    readonly artistName?: string;
    readonly durationInMillis?: number;
    readonly url?: string;
    readonly contentRating?: string;
    readonly artwork?: { readonly url?: string };
    readonly playParams?: { readonly id?: string };
  };
}

export const toAppleTrack = (song: SongResource): Track => ({
  provider: 'applemusic',
  trackId: song.id,
  title: song.attributes?.name ?? song.id,
  artist: song.attributes?.artistName ?? '',
  durationMs: song.attributes?.durationInMillis ?? 0,
  url: song.attributes?.url,
  image: song.attributes?.artwork?.url?.replace('{w}', ARTWORK_SIZE).replace('{h}', ARTWORK_SIZE),
  explicit: song.attributes?.contentRating === 'explicit',
});

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Developer-Token (JWT, ES256) aus Team-ID, Key-ID und dem .p8-Schlüssel. */
export function makeDeveloperToken(teamId: string, keyId: string, privateKey: string, nowS = Math.floor(Date.now() / MS_PER_SECOND)): string {
  const header = b64({ alg: 'ES256', kid: keyId });
  const payload = b64({ iss: teamId, iat: nowS, exp: nowS + TOKEN_DAYS * SECONDS_PER_DAY });
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), { key: createPrivateKey(privateKey), dsaEncoding: 'ieee-p1363' });
  return `${header}.${payload}.${signature.toString('base64url')}`;
}

/** Prüft die Eingaben, bevor gespeichert wird. Gibt eine deutsche Fehlermeldung zurück. */
export function validateApple(values: Readonly<Record<string, string>>): string | undefined {
  if (values.teamId && !APPLE_ID.test(values.teamId)) return 'Die Team-ID hat 10 Zeichen (Großbuchstaben und Ziffern).';
  if (values.keyId && !APPLE_ID.test(values.keyId)) return 'Die Key-ID hat 10 Zeichen (Großbuchstaben und Ziffern).';
  if (values.storefront && !STOREFRONT.test(values.storefront)) return 'Das Land bitte als zwei Kleinbuchstaben angeben, z. B. „de“.';
  if (values.privateKey) {
    try {
      const key = createPrivateKey(values.privateKey);
      if (key.asymmetricKeyType !== 'ec') return 'Das ist kein Apple-Music-Schlüssel (.p8 mit EC-Schlüssel erwartet).';
    } catch {
      return 'Der Schlüssel lässt sich nicht lesen – bitte den ganzen Inhalt der .p8-Datei einfügen (mit BEGIN/END-Zeilen).';
    }
  }
  return undefined;
}

/** Apple Music: Developer-Token bauen und die Katalog-API fragen. */
export class AppleMusicClient {
  private readonly settings: () => ProviderSettings;
  private readonly fetchFn: FetchFn;
  private cached: { token: string; expS: number; source: string } | undefined;

  constructor(settings: () => ProviderSettings, fetchFn: FetchFn = fetch) {
    this.settings = settings;
    this.fetchFn = fetchFn;
  }

  configured(): boolean {
    const { teamId, keyId, privateKey } = this.settings().values;
    return Boolean(teamId && keyId && privateKey);
  }

  storefront(): string {
    return this.settings().values.storefront || DEFAULT_STOREFRONT;
  }

  developerToken(nowS = Math.floor(Date.now() / MS_PER_SECOND)): string {
    const { teamId = '', keyId = '', privateKey = '' } = this.settings().values;
    if (!teamId || !keyId || !privateKey) throw new ProviderError('Für Apple Music fehlen Team-ID, Key-ID oder der .p8-Schlüssel.');
    const source = `${teamId}|${keyId}|${privateKey}`;
    if (this.cached && this.cached.source === source && this.cached.expS - RENEW_BEFORE_S > nowS) return this.cached.token;
    const token = makeDeveloperToken(teamId, keyId, privateKey, nowS);
    this.cached = { token, expS: nowS + TOKEN_DAYS * SECONDS_PER_DAY, source };
    return token;
  }

  private async get<T>(path: string): Promise<T> {
    const response = await this.fetchFn(`${APPLE_API}${path}`, { headers: { authorization: `Bearer ${this.developerToken()}` } });
    if (response.status === HTTP_UNAUTHORIZED || response.status === HTTP_FORBIDDEN) {
      throw new ProviderError('Apple lehnt den Schlüssel ab – stimmen Team-ID, Key-ID und .p8-Datei (mit MusicKit-Berechtigung)?');
    }
    if (response.status === HTTP_NOT_FOUND) throw new ProviderError('Song bei Apple Music nicht gefunden.');
    if (!response.ok) throw new ProviderError(`Apple Music antwortet mit Fehler ${response.status}.`);
    return (await response.json()) as T;
  }

  async song(id: string): Promise<Track> {
    const data = await this.get<{ data?: SongResource[] }>(`/catalog/${this.storefront()}/songs/${encodeURIComponent(id)}`);
    const [song] = data.data ?? [];
    if (!song) throw new ProviderError('Song bei Apple Music nicht gefunden.');
    return toAppleTrack(song);
  }

  async search(query: string): Promise<Track[]> {
    const params = new URLSearchParams({ term: query, types: 'songs', limit: String(SEARCH_RESULTS) });
    const data = await this.get<{ results?: { songs?: { data?: SongResource[] } } }>(`/catalog/${this.storefront()}/search?${params}`);
    return (data.results?.songs?.data ?? []).map(toAppleTrack);
  }
}

export function appleAdapter(client: AppleMusicClient): ProviderAdapter {
  return {
    id: 'applemusic',
    fields: [
      { key: 'teamId', label: 'Team-ID', secret: false, help: 'Steht oben rechts unter developer.apple.com/account („Membership details“).' },
      {
        key: 'keyId',
        label: 'Key-ID',
        secret: false,
        help: 'Unter „Certificates, Identifiers & Profiles“ → „Keys“ einen Schlüssel mit „Media Services (MusicKit)“ anlegen – dort steht die Key-ID.',
      },
      {
        key: 'privateKey',
        label: 'Privater Schlüssel (.p8)',
        secret: true,
        multiline: true,
        help: 'Die .p8-Datei kann man nur einmal herunterladen. Öffne sie mit dem Editor und füge den ganzen Inhalt hier ein.',
      },
      { key: 'storefront', label: 'Land des Katalogs', secret: false, optional: true, help: 'Zwei Buchstaben, Standard „de“.' },
    ],
    validate: validateApple,
    canSearch: () => client.configured(),
    resolve: async (trackId) => client.song(trackId),
    search: async (query) => client.search(query),
  };
}
