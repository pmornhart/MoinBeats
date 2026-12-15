import type { ProviderId } from './providers.ts';

/** Ein erkannter Musik-Link: Anbieter und dessen Song-/Video-ID. */
export interface ParsedLink {
  readonly provider: ProviderId;
  readonly id: string;
}

interface LinkRule {
  readonly provider: ProviderId;
  readonly pattern: RegExp;
}

/*
 * Spotify-Track-Link oder -URI.
 * Matches: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=x", "spotify:track:4uLU6hMCjMI75M1A2tKUQC",
 *          "https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC"
 * Rejects: "https://open.spotify.com/album/4uLU6hMCjMI75M1A2tKUQC"
 * https://regex101.com/r/Lr0mBz/1
 */
const SPOTIFY = /(?:open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/;

/*
 * Apple-Music-Song: entweder ?i=<id> an einem Album-Link oder /song/<name>/<id>.
 * Matches: "https://music.apple.com/de/album/x/1440857781?i=1440857796", "https://music.apple.com/us/song/x/1440857796"
 * Rejects: "https://music.apple.com/de/album/x/1440857781"
 * https://regex101.com/r/Q1g7cS/1
 */
const APPLE = /music\.apple\.com\/[a-z]{2}\/(?:album\/[^?#]+\?(?:[^#]*&)?i=|song\/[^/]+\/)(\d+)/;

/*
 * YouTube-Video (auch YouTube Music, Shorts und youtu.be).
 * Matches: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ",
 *          "https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=x", "https://youtube.com/shorts/dQw4w9WgXcQ"
 * Rejects: "https://www.youtube.com/channel/UC123"
 * https://regex101.com/r/3pQhVd/1
 */
const YOUTUBE = /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;

/*
 * SoundCloud-Track: Nutzer/Titel, ohne Sets und Nutzerseiten.
 * Matches: "https://soundcloud.com/artist/track-name", "https://soundcloud.com/artist/track-name?si=1"
 * Rejects: "https://soundcloud.com/artist", "https://soundcloud.com/artist/sets/mix"
 * https://regex101.com/r/kV2xFq/1
 */
const SOUNDCLOUD = /soundcloud\.com\/([A-Za-z0-9_-]+\/(?!sets\/)[A-Za-z0-9_-]+)(?:[/?#]|$)/;

/*
 * Deezer-Track (mit oder ohne Sprachpfad).
 * Matches: "https://www.deezer.com/de/track/3135556", "https://deezer.com/track/3135556"
 * Rejects: "https://www.deezer.com/de/album/302127"
 * https://regex101.com/r/Xc8Tq0/1
 */
const DEEZER = /deezer\.com\/(?:[a-z]{2}\/)?track\/(\d+)/;

/*
 * TIDAL-Track (auch listen.tidal.com und /browse/).
 * Matches: "https://tidal.com/browse/track/77646168", "https://listen.tidal.com/track/77646168"
 * Rejects: "https://tidal.com/browse/album/77646164"
 * https://regex101.com/r/Gm5vQe/1
 */
const TIDAL = /tidal\.com\/(?:browse\/)?track\/(\d+)/;

const RULES: readonly LinkRule[] = [
  { provider: 'spotify', pattern: SPOTIFY },
  { provider: 'applemusic', pattern: APPLE },
  { provider: 'youtube', pattern: YOUTUBE },
  { provider: 'soundcloud', pattern: SOUNDCLOUD },
  { provider: 'deezer', pattern: DEEZER },
  { provider: 'tidal', pattern: TIDAL },
];

/** Erkennt, zu welchem Anbieter ein Link gehört. Gibt undefined zurück, wenn es kein Song-Link ist. */
export function parseMusicLink(text: string): ParsedLink | undefined {
  const value = text.trim();
  return RULES.map((rule) => {
    const match = rule.pattern.exec(value);
    return match?.[1] ? { provider: rule.provider, id: match[1] } : undefined;
  }).find((hit) => hit !== undefined);
}
