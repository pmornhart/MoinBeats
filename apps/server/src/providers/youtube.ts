import type { Track } from '@moinbeats/core';
import { ProviderError, type FetchFn, type ProviderAdapter, type ProviderSettings } from './types.ts';

const API = 'https://www.googleapis.com/youtube/v3';
const OEMBED = 'https://www.youtube.com/oembed';
const SEARCH_RESULTS = 5;
const MUSIC_CATEGORY = '10';
const HTTP_NOT_FOUND = 404;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

interface VideoItem {
  readonly id: string;
  readonly snippet?: { readonly title?: string; readonly channelTitle?: string; readonly thumbnails?: { readonly medium?: { readonly url?: string } } };
  readonly contentDetails?: { readonly duration?: string; readonly contentRating?: { readonly ytRating?: string } };
  readonly status?: { readonly embeddable?: boolean };
}

/*
 * ISO-8601-Dauer von YouTube.
 * Matches: "PT3M33S", "PT1H2M", "PT45S"
 * Rejects: "3:33", "P1D"
 * https://regex101.com/?regex=%5EPT%28%3F%3A%28%5Cd%2B%29H%29%3F%28%3F%3A%28%5Cd%2B%29M%29%3F%28%3F%3A%28%5Cd%2B%29S%29%3F%24
 */
const ISO_DURATION = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/;

export function parseIsoDuration(value: string | undefined): number {
  const match = ISO_DURATION.exec(value ?? '');
  if (!match) return 0;
  const [hours, minutes, seconds] = [match[1], match[2], match[3]].map((part) => Number(part ?? 0));
  return ((hours ?? 0) * MINUTES_PER_HOUR * SECONDS_PER_MINUTE + (minutes ?? 0) * SECONDS_PER_MINUTE + (seconds ?? 0)) * MS_PER_SECOND;
}

/*
 * Zusätze in Video-Titeln, die nicht zum Songnamen gehören.
 * Matches: " (Official Video)", " [Official Music Video]", " (Lyrics)", " (Official Audio)", " | Official Video"
 * Rejects: " (Remix)", " (feat. X)"
 * https://regex101.com/?regex=%5Cs*%28%3F%3A%5B%28%5B%5D%5B%5E%29%5C%5D%5D*%28%3F%3Aofficial%7Cvideo%7Clyrics%3F%7Caudio%7Cvisuali%5Bsz%5Der%7Chd%7C4k%7Cmv%29%5B%5E%29%5C%5D%5D*%5B%29%5C%5D%5D%7C%5C%7C.*%24%29&flags=gi
 */
const TITLE_NOISE = /\s*(?:[([][^)\]]*(?:official|video|lyrics?|audio|visuali[sz]er|hd|4k|mv)[^)\]]*[)\]]|\|.*$)/gi;

/*
 * Kanal-Zusätze wie bei automatisch erzeugten Musik-Kanälen.
 * Matches: "Rick Astley - Topic", "RickAstleyVEVO"
 * Rejects: "Rick Astley"
 * https://regex101.com/?regex=%28%3F%3A%5Cs*-%5Cs*Topic%7CVEVO%29%24&flags=i
 */
const CHANNEL_NOISE = /(?:\s*-\s*Topic|VEVO)$/i;

/*
 * Trenner „Künstler - Titel“ (Bindestrich, Halbgeviert- oder Geviertstrich).
 * Matches: "Rick Astley - Never Gonna Give You Up", "A – B"
 * Rejects: "Never-Gonna"
 * https://regex101.com/?regex=%5Cs%2B%5B-%E2%80%93%E2%80%94%5D%5Cs%2B
 */
const ARTIST_SEPARATOR = /\s+[-–—]\s+/;

/** „Rick Astley - Never Gonna Give You Up (Official Video)“ → Titel und Künstler. */
export function splitVideoTitle(rawTitle: string, channel: string): { title: string; artist: string } {
  const cleaned = rawTitle.replace(TITLE_NOISE, '').trim();
  const parts = cleaned.split(ARTIST_SEPARATOR);
  const [first, ...rest] = parts;
  if (first && rest.length > 0) return { artist: first.trim(), title: rest.join(' - ').trim() };
  return { title: cleaned || rawTitle, artist: channel.replace(CHANNEL_NOISE, '').trim() };
}

const watchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`;

const toTrack = (item: VideoItem): Track => {
  const { title, artist } = splitVideoTitle(item.snippet?.title ?? item.id, item.snippet?.channelTitle ?? '');
  return {
    provider: 'youtube',
    trackId: item.id,
    title,
    artist,
    durationMs: parseIsoDuration(item.contentDetails?.duration),
    url: watchUrl(item.id),
    image: item.snippet?.thumbnails?.medium?.url,
    explicit: item.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted',
  };
};

const keyOf = (settings: ProviderSettings): string => settings.values.apiKey?.trim() ?? '';

export function youtubeAdapter(fetchFn: FetchFn = fetch): ProviderAdapter {
  const getJson = async <T>(url: string): Promise<T> => {
    const response = await fetchFn(url, { headers: { accept: 'application/json' } });
    if (response.status === HTTP_FORBIDDEN || response.status === HTTP_UNAUTHORIZED) {
      throw new ProviderError('YouTube lehnt den API-Schlüssel ab (falsch, gesperrt oder Tageslimit erreicht).');
    }
    if (response.status === HTTP_NOT_FOUND) throw new ProviderError('Video nicht gefunden.');
    if (!response.ok) throw new ProviderError(`YouTube antwortet mit Fehler ${response.status}.`);
    return (await response.json()) as T;
  };

  const videos = async (ids: readonly string[], key: string): Promise<VideoItem[]> => {
    const params = new URLSearchParams({ part: 'snippet,contentDetails,status', id: ids.join(','), key });
    const data = await getJson<{ items?: VideoItem[] }>(`${API}/videos?${params}`);
    return data.items ?? [];
  };

  return {
    id: 'youtube',
    fields: [
      {
        key: 'apiKey',
        label: 'YouTube-API-Schlüssel',
        secret: true,
        optional: true,
        help: 'Kostenlos in der Google Cloud Console („YouTube Data API v3“ aktivieren, dann Anmeldedaten → API-Schlüssel). Ohne Schlüssel gehen nur Links, ohne Suche und ohne Längenprüfung.',
      },
    ],
    canSearch: (settings) => keyOf(settings).length > 0,

    async resolve(trackId, settings) {
      const key = keyOf(settings);
      if (key) {
        const [item] = await videos([trackId], key);
        if (!item) throw new ProviderError('Video nicht gefunden.');
        if (item.status?.embeddable === false) throw new ProviderError('Dieses Video darf nicht eingebettet abgespielt werden.');
        return toTrack(item);
      }
      const params = new URLSearchParams({ url: watchUrl(trackId), format: 'json' });
      const data = await getJson<{ title?: string; author_name?: string; thumbnail_url?: string }>(`${OEMBED}?${params}`);
      return toTrack({ id: trackId, snippet: { title: data.title, channelTitle: data.author_name, thumbnails: { medium: { url: data.thumbnail_url } } } });
    },

    async search(query, settings) {
      const key = keyOf(settings);
      if (!key) throw new ProviderError('Für die YouTube-Suche fehlt der API-Schlüssel.');
      const params = new URLSearchParams({
        part: 'snippet',
        type: 'video',
        videoEmbeddable: 'true',
        videoCategoryId: MUSIC_CATEGORY,
        maxResults: String(SEARCH_RESULTS),
        q: query,
        key,
      });
      const found = await getJson<{ items?: Array<{ id?: { videoId?: string } }> }>(`${API}/search?${params}`);
      const ids = (found.items ?? []).flatMap((item) => (item.id?.videoId ? [item.id.videoId] : []));
      if (ids.length === 0) return [];
      const details = await videos(ids, key);
      // Reihenfolge der Suche beibehalten
      return ids.flatMap((id) => details.filter((item) => item.id === id && item.status?.embeddable !== false)).map(toTrack);
    },
  };
}
