import { createHash, randomBytes } from 'node:crypto';
import type { Track } from '@moinbeats/core';
import { getJsonSetting, setJsonSetting, type Db } from '../db.ts';
import { ProviderError, type FetchFn, type ProviderAdapter, type ProviderSettings } from './types.ts';

export const SPOTIFY_ACCOUNTS = 'https://accounts.spotify.com';
export const SPOTIFY_API = 'https://api.spotify.com/v1';
export const SPOTIFY_SCOPES = ['user-read-currently-playing', 'user-read-playback-state', 'user-modify-playback-state'];
const TOKENS_KEY = 'spotify.tokens';
const MS_PER_SECOND = 1000;
const REFRESH_EARLY_MS = 60_000;
const SEARCH_RESULTS = 5;
const VERIFIER_BYTES = 48;
const STATE_BYTES = 16;
const STATE_TTL_MS = 600_000;
const HTTP_NO_CONTENT = 204;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY = 429;
/** Spotify liefert Cover groß → mittel → klein; das mittlere (300 px) reicht. */
const MEDIUM_IMAGE = 1;

export interface SpotifyTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: number;
  readonly userName: string;
  readonly premium: boolean;
}

export interface RawTrack {
  readonly id: string;
  readonly name: string;
  readonly type?: string;
  readonly artists?: ReadonlyArray<{ readonly name: string }>;
  readonly album?: { readonly images?: ReadonlyArray<{ readonly url: string; readonly width?: number }> };
  readonly external_urls?: { readonly spotify?: string };
  readonly duration_ms?: number;
  readonly explicit?: boolean;
}

export interface SpotifyPlayback {
  readonly isPlaying: boolean;
  readonly progressMs: number;
  readonly track?: Track;
  readonly volume?: number;
}

export const toSpotifyTrack = (raw: RawTrack): Track => ({
  provider: 'spotify',
  trackId: raw.id,
  title: raw.name,
  artist: (raw.artists ?? []).map((artist) => artist.name).join(', '),
  durationMs: raw.duration_ms ?? 0,
  url: raw.external_urls?.spotify ?? `https://open.spotify.com/track/${raw.id}`,
  image: raw.album?.images?.[MEDIUM_IMAGE]?.url ?? raw.album?.images?.[0]?.url,
  explicit: raw.explicit === true,
});

/** Spotify-Fehlercodes in verständliche Sätze übersetzen. */
export function explainSpotify(status: number): ProviderError {
  const texts: Readonly<Record<number, string>> = {
    [HTTP_FORBIDDEN]: 'Das geht nur mit Spotify Premium.',
    [HTTP_NOT_FOUND]: 'Spotify läuft gerade auf keinem Gerät – öffne Spotify und starte kurz einen Song.',
    [HTTP_TOO_MANY]: 'Spotify bremst gerade – gleich nochmal versuchen.',
  };
  return new ProviderError(texts[status] ?? `Spotify antwortet mit Fehler ${status}.`);
}

const base64url = (buffer: Buffer): string => buffer.toString('base64url');

interface PendingLogin {
  readonly verifier: string;
  readonly expires: number;
}

/** Spotify-Konto des Streamers: Anmeldung (PKCE), Token-Erneuerung und Aufrufe der Web API. */
export class SpotifyClient {
  private readonly db: Db;
  private readonly fetchFn: FetchFn;
  private readonly settings: () => ProviderSettings;
  private readonly pending = new Map<string, PendingLogin>();

  constructor(db: Db, settings: () => ProviderSettings, fetchFn: FetchFn = fetch) {
    this.db = db;
    this.settings = settings;
    this.fetchFn = fetchFn;
  }

  tokens(): SpotifyTokens | undefined {
    return getJsonSetting<SpotifyTokens | undefined>(this.db, TOKENS_KEY, undefined);
  }

  connected(): boolean {
    return this.tokens() !== undefined;
  }

  disconnect(): void {
    setJsonSetting(this.db, TOKENS_KEY, null);
  }

  private creds(): { clientId: string; clientSecret: string } {
    const { clientId = '', clientSecret = '' } = this.settings().values;
    if (!clientId || !clientSecret) throw new ProviderError('Bitte zuerst Client-ID und Client-Secret der Spotify-App eintragen.');
    return { clientId, clientSecret };
  }

  /** Adresse zur Spotify-Anmeldung (Authorization Code mit PKCE). */
  authorizeUrl(redirectUri: string, now = Date.now()): string {
    const { clientId } = this.creds();
    const verifier = base64url(randomBytes(VERIFIER_BYTES));
    const state = base64url(randomBytes(STATE_BYTES));
    [...this.pending.entries()].filter(([, entry]) => entry.expires < now).forEach(([key]) => this.pending.delete(key));
    this.pending.set(state, { verifier, expires: now + STATE_TTL_MS });
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: SPOTIFY_SCOPES.join(' '),
      state,
      code_challenge_method: 'S256',
      code_challenge: base64url(createHash('sha256').update(verifier).digest()),
    });
    return `${SPOTIFY_ACCOUNTS}/authorize?${params}`;
  }

  private async tokenRequest(body: URLSearchParams): Promise<{ access_token: string; refresh_token?: string; expires_in?: number }> {
    const { clientId, clientSecret } = this.creds();
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const response = await this.fetchFn(`${SPOTIFY_ACCOUNTS}/api/token`, {
      method: 'POST',
      body,
      headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
    });
    if (response.status === HTTP_BAD_REQUEST || response.status === HTTP_UNAUTHORIZED) {
      throw new ProviderError('Spotify hat die Anmeldung abgelehnt – stimmen Client-ID, Secret und Redirect-URI?');
    }
    if (!response.ok) throw new ProviderError(`Spotify-Anmeldung fehlgeschlagen (Fehler ${response.status}).`);
    return (await response.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  }

  /** Rückkehr von Spotify: Code gegen Tokens tauschen und Konto merken. */
  async finishLogin(state: string, code: string, redirectUri: string, now = Date.now()): Promise<SpotifyTokens> {
    const login = this.pending.get(state);
    this.pending.delete(state);
    if (!login || login.expires < now) throw new ProviderError('Die Anmeldung ist abgelaufen – bitte nochmal auf „Mit Spotify verbinden“ klicken.');
    const data = await this.tokenRequest(
      new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: login.verifier }),
    );
    const me = await this.fetchFn(`${SPOTIFY_API}/me`, { headers: { authorization: `Bearer ${data.access_token}` } });
    if (me.status === HTTP_FORBIDDEN) {
      throw new ProviderError('Spotify lässt dieses Konto noch nicht zu: im Developer Dashboard unter „User Management“ deine Spotify-E-Mail eintragen.');
    }
    if (!me.ok) throw explainSpotify(me.status);
    const profile = (await me.json()) as { display_name?: string; id?: string; product?: string };
    const tokens: SpotifyTokens = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? '',
      expiresAt: now + (data.expires_in ?? 0) * MS_PER_SECOND,
      userName: profile.display_name ?? profile.id ?? 'Spotify',
      premium: profile.product === 'premium',
    };
    setJsonSetting(this.db, TOKENS_KEY, tokens);
    return tokens;
  }

  private async freshTokens(force = false): Promise<SpotifyTokens> {
    const tokens = this.tokens();
    if (!tokens) throw new ProviderError('Spotify ist nicht verbunden.');
    if (!force && tokens.expiresAt - REFRESH_EARLY_MS > Date.now()) return tokens;
    if (!tokens.refreshToken) throw new ProviderError('Spotify-Anmeldung abgelaufen – bitte neu verbinden.');
    const data = await this.tokenRequest(new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken }));
    const next: SpotifyTokens = {
      ...tokens,
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? tokens.refreshToken,
      expiresAt: Date.now() + (data.expires_in ?? 0) * MS_PER_SECOND,
    };
    setJsonSetting(this.db, TOKENS_KEY, next);
    return next;
  }

  /** Aufruf der Web API; bei 401 einmal das Token erneuern. */
  async call(path: string, init: RequestInit = {}): Promise<Response> {
    const go = async (tokens: SpotifyTokens): Promise<Response> =>
      this.fetchFn(`${SPOTIFY_API}${path}`, {
        ...init,
        headers: { authorization: `Bearer ${tokens.accessToken}`, 'content-type': 'application/json', ...init.headers },
      });
    const first = await go(await this.freshTokens());
    return first.status === HTTP_UNAUTHORIZED ? go(await this.freshTokens(true)) : first;
  }

  private async command(path: string, method: string, body?: unknown): Promise<void> {
    const response = await this.call(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!response.ok) throw explainSpotify(response.status);
  }

  async track(id: string): Promise<Track> {
    const response = await this.call(`/tracks/${encodeURIComponent(id)}?market=from_token`);
    if (response.status === HTTP_NOT_FOUND || response.status === HTTP_BAD_REQUEST) throw new ProviderError('Song bei Spotify nicht gefunden.');
    if (!response.ok) throw explainSpotify(response.status);
    return toSpotifyTrack((await response.json()) as RawTrack);
  }

  async search(query: string): Promise<Track[]> {
    const params = new URLSearchParams({ q: query, type: 'track', limit: String(SEARCH_RESULTS), market: 'from_token' });
    const response = await this.call(`/search?${params}`);
    if (!response.ok) throw explainSpotify(response.status);
    const data = (await response.json()) as { tracks?: { items?: RawTrack[] } };
    return (data.tracks?.items ?? []).map(toSpotifyTrack);
  }

  async playback(): Promise<SpotifyPlayback | undefined> {
    const response = await this.call('/me/player');
    if (response.status === HTTP_NO_CONTENT) return undefined;
    if (!response.ok) throw explainSpotify(response.status);
    const data = (await response.json()) as { is_playing?: boolean; progress_ms?: number; item?: RawTrack | null; device?: { volume_percent?: number } };
    const isTrack = data.item && (!data.item.type || data.item.type === 'track');
    return {
      isPlaying: data.is_playing === true,
      progressMs: data.progress_ms ?? 0,
      track: isTrack && data.item ? toSpotifyTrack(data.item) : undefined,
      volume: data.device?.volume_percent,
    };
  }

  playTrack = (trackId: string): Promise<void> => this.command('/me/player/play', 'PUT', { uris: [`spotify:track:${trackId}`] });
  resume = (): Promise<void> => this.command('/me/player/play', 'PUT');
  pause = (): Promise<void> => this.command('/me/player/pause', 'PUT');
  setVolume = (percent: number): Promise<void> => this.command(`/me/player/volume?volume_percent=${percent}`, 'PUT');
}

export function spotifyAdapter(client: SpotifyClient): ProviderAdapter {
  return {
    id: 'spotify',
    fields: [
      { key: 'clientId', label: 'Client-ID', secret: false, help: 'Aus deiner App im Spotify Developer Dashboard (developer.spotify.com/dashboard).' },
      { key: 'clientSecret', label: 'Client-Secret', secret: true, help: 'Steht in derselben App unter „View client secret“.' },
    ],
    canSearch: () => client.connected(),
    resolve: async (trackId) => client.track(trackId),
    search: async (query) => client.search(query),
  };
}
