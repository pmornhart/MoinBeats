import type { Track } from '@moinbeats/core';
import { ProviderError, type FetchFn, type ProviderAdapter, type ProviderSettings } from './types.ts';
import { parseIsoDuration } from './youtube.ts';

/**
 * Anbieter, die im Player-Fenster als eingebetteter Player laufen: Deezer, TIDAL, SoundCloud.
 */

const MS_PER_SECOND = 1000;
const SEARCH_RESULTS = 5;
const HTTP_NOT_FOUND = 404;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;

const getJson = async <T>(fetchFn: FetchFn, url: string, name: string, init: RequestInit = {}): Promise<T> => {
  const response = await fetchFn(url, init);
  if (response.status === HTTP_NOT_FOUND) throw new ProviderError(`Song bei ${name} nicht gefunden.`);
  if (response.status === HTTP_UNAUTHORIZED || response.status === HTTP_FORBIDDEN) throw new ProviderError(`${name} lehnt die Zugangsdaten ab.`);
  if (!response.ok) throw new ProviderError(`${name} antwortet mit Fehler ${response.status}.`);
  return (await response.json()) as T;
};

// ---------- Deezer (öffentliche API, kein Schlüssel) ----------

interface DeezerTrack {
  readonly id: number;
  readonly title?: string;
  readonly duration?: number;
  readonly link?: string;
  readonly explicit_lyrics?: boolean;
  readonly readable?: boolean;
  readonly artist?: { readonly name?: string };
  readonly album?: { readonly cover_medium?: string };
  readonly error?: { readonly message?: string };
}

const DEEZER_API = 'https://api.deezer.com';

const deezerTrack = (raw: DeezerTrack): Track => ({
  provider: 'deezer',
  trackId: String(raw.id),
  title: raw.title ?? String(raw.id),
  artist: raw.artist?.name ?? '',
  durationMs: (raw.duration ?? 0) * MS_PER_SECOND,
  url: raw.link ?? `https://www.deezer.com/track/${raw.id}`,
  image: raw.album?.cover_medium,
  explicit: raw.explicit_lyrics === true,
});

export function deezerAdapter(fetchFn: FetchFn = fetch): ProviderAdapter {
  return {
    id: 'deezer',
    fields: [],
    async resolve(trackId) {
      const raw = await getJson<DeezerTrack>(fetchFn, `${DEEZER_API}/track/${encodeURIComponent(trackId)}`, 'Deezer');
      // Deezer antwortet bei unbekannten IDs mit 200 und einem error-Feld.
      if (raw.error || !raw.id) throw new ProviderError('Song bei Deezer nicht gefunden.');
      if (raw.readable === false) throw new ProviderError('Dieser Song ist bei Deezer in deinem Land nicht abspielbar.');
      return deezerTrack(raw);
    },
    async search(query) {
      const params = new URLSearchParams({ q: query, limit: String(SEARCH_RESULTS) });
      const data = await getJson<{ data?: DeezerTrack[] }>(fetchFn, `${DEEZER_API}/search/track?${params}`, 'Deezer');
      return (data.data ?? []).filter((raw) => raw.readable !== false).map(deezerTrack);
    },
  };
}

// ---------- SoundCloud (oEmbed, kein Schlüssel) ----------

/*
 * oEmbed-Titel von SoundCloud: „Titel by Künstler“.
 * Matches: "Flickermood by Forss"
 * Rejects: "Flickermood"
 * https://regex101.com/?regex=%5E%28.%2B%29+by+%28.%2B%29%24
 */
const SC_TITLE = /^(.+) by (.+)$/;

export function soundcloudAdapter(fetchFn: FetchFn = fetch): ProviderAdapter {
  return {
    id: 'soundcloud',
    fields: [],
    async resolve(trackId) {
      const url = `https://soundcloud.com/${trackId}`;
      const params = new URLSearchParams({ format: 'json', url });
      const data = await getJson<{ title?: string; author_name?: string; thumbnail_url?: string }>(
        fetchFn,
        `https://soundcloud.com/oembed?${params}`,
        'SoundCloud',
      );
      const match = SC_TITLE.exec(data.title ?? '');
      return {
        provider: 'soundcloud',
        trackId,
        title: match?.[1] ?? data.title ?? trackId,
        artist: match?.[2] ?? data.author_name ?? '',
        durationMs: 0,
        url,
        image: data.thumbnail_url,
      };
    },
  };
}

// ---------- TIDAL (offizielle API, Client-ID + Secret) ----------

const TIDAL_AUTH = 'https://auth.tidal.com/v1/oauth2/token';
const TIDAL_API = 'https://openapi.tidal.com/v2';
const TIDAL_ACCEPT = 'application/vnd.api+json';
const TOKEN_MARGIN_MS = 60_000;
const DEFAULT_COUNTRY = 'DE';

interface TidalResource {
  readonly id: string;
  readonly type: string;
  readonly attributes?: { readonly title?: string; readonly name?: string; readonly duration?: string; readonly explicit?: boolean };
  readonly relationships?: { readonly artists?: { readonly data?: ReadonlyArray<{ readonly id: string }> } };
}

export function tidalAdapter(fetchFn: FetchFn = fetch): ProviderAdapter {
  let cached: { token: string; until: number; source: string } | undefined;

  const token = async (settings: ProviderSettings): Promise<string> => {
    const { clientId = '', clientSecret = '' } = settings.values;
    if (!clientId || !clientSecret) throw new ProviderError('Für TIDAL fehlen Client-ID und Client-Secret.');
    const source = `${clientId}:${clientSecret}`;
    if (cached && cached.source === source && cached.until > Date.now()) return cached.token;
    const data = await getJson<{ access_token: string; expires_in?: number }>(fetchFn, TIDAL_AUTH, 'TIDAL', {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
      headers: { authorization: `Basic ${Buffer.from(source).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
    });
    cached = { token: data.access_token, until: Date.now() + (data.expires_in ?? 0) * MS_PER_SECOND - TOKEN_MARGIN_MS, source };
    return data.access_token;
  };

  const country = (settings: ProviderSettings): string => (settings.values.country || DEFAULT_COUNTRY).toUpperCase();

  const api = async <T>(path: string, settings: ProviderSettings): Promise<T> =>
    getJson<T>(fetchFn, `${TIDAL_API}${path}`, 'TIDAL', { headers: { authorization: `Bearer ${await token(settings)}`, accept: TIDAL_ACCEPT } });

  const track = async (trackId: string, settings: ProviderSettings): Promise<Track> => {
    const params = new URLSearchParams({ countryCode: country(settings), include: 'artists' });
    const data = await api<{ data?: TidalResource; included?: TidalResource[] }>(`/tracks/${encodeURIComponent(trackId)}?${params}`, settings);
    if (!data.data) throw new ProviderError('Song bei TIDAL nicht gefunden.');
    const artistIds = new Set((data.data.relationships?.artists?.data ?? []).map((artist) => artist.id));
    const artists = (data.included ?? []).filter((item) => item.type === 'artists' && artistIds.has(item.id));
    return {
      provider: 'tidal',
      trackId: data.data.id,
      title: data.data.attributes?.title ?? trackId,
      artist: artists.map((artist) => artist.attributes?.name ?? '').filter(Boolean).join(', '),
      durationMs: parseIsoDuration(data.data.attributes?.duration),
      url: `https://tidal.com/browse/track/${data.data.id}`,
      explicit: data.data.attributes?.explicit === true,
    };
  };

  return {
    id: 'tidal',
    fields: [
      { key: 'clientId', label: 'Client-ID', secret: false, help: 'Kostenlos auf developer.tidal.com eine App anlegen („Dashboard“ → „Create app“).' },
      { key: 'clientSecret', label: 'Client-Secret', secret: true, help: 'Steht in derselben App.' },
      { key: 'country', label: 'Land', secret: false, optional: true, help: 'Zwei Buchstaben, Standard „DE“.' },
    ],
    canSearch: (settings) => Boolean(settings.values.clientId && settings.values.clientSecret),
    resolve: track,
    async search(query, settings) {
      const params = new URLSearchParams({ countryCode: country(settings), include: 'tracks' });
      const data = await api<{ included?: TidalResource[] }>(`/searchResults/${encodeURIComponent(query)}?${params}`, settings);
      const first = (data.included ?? []).find((item) => item.type === 'tracks');
      // Für Künstler und Länge den Song einzeln nachladen.
      return first ? [await track(first.id, settings)] : [];
    },
  };
}
