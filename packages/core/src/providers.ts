/**
 * Katalog aller Musik-Anbieter, die MoinBeats kennt.
 * Jeder Anbieter sagt ehrlich, was technisch geht – manche Dienste
 * haben keine offene Schnittstelle, dann hilft nur der Desktop-Helfer.
 */

export const PROVIDER_IDS = [
  'spotify',
  'applemusic',
  'youtube',
  'soundcloud',
  'deezer',
  'tidal',
  'amazonmusic',
  'desktop',
  'local',
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

/** Wie die Musik abgespielt wird. */
export type PlaybackMode =
  /** Die MoinBeats-Webseite spielt selbst ab (Player-Fenster im Browser/OBS). */
  | 'web-player'
  /** Ein anderes Gerät spielt ab, MoinBeats steuert per Schnittstelle (z. B. Spotify Connect). */
  | 'remote'
  /** Ein Programm auf dem Stream-PC spielt ab, der Desktop-Helfer liest und steuert es. */
  | 'desktop';

export interface ProviderCapabilities {
  /** „Läuft gerade“ anzeigen (!song, Overlay). */
  readonly nowPlaying: boolean;
  /** Song-Wünsche per Suche (!sr Liedname). */
  readonly search: boolean;
  /** Song-Wünsche per Link (!sr https://…). */
  readonly links: boolean;
  /** Steuerung: überspringen, Pause, weiter. */
  readonly control: boolean;
  /** Lautstärke setzen. */
  readonly volume: boolean;
}

export interface ProviderInfo {
  readonly id: ProviderId;
  readonly name: string;
  readonly playback: PlaybackMode;
  readonly capabilities: ProviderCapabilities;
  /** Was man braucht (Konto, Schlüssel …), in einfachen Worten. */
  readonly needs: string;
  /** Ehrlicher Hinweis auf Grenzen. */
  readonly note: string;
}

const ALL: ProviderCapabilities = { nowPlaying: true, search: true, links: true, control: true, volume: true };

export const PROVIDERS: readonly ProviderInfo[] = [
  {
    id: 'spotify',
    name: 'Spotify',
    playback: 'remote',
    capabilities: ALL,
    needs: 'Spotify Premium und eine kostenlose Spotify-App im Developer Dashboard',
    note: 'Spielt in deiner Spotify-App weiter, MoinBeats hängt Wünsche an die Warteschlange.',
  },
  {
    id: 'applemusic',
    name: 'Apple Music',
    playback: 'web-player',
    capabilities: ALL,
    needs: 'Apple-Music-Abo und Apple-Developer-Konto (Team-ID, Key-ID, .p8-Schlüssel)',
    note: 'Spielt im MoinBeats-Player (Browser oder OBS-Quelle) mit deinem Abo ab.',
  },
  {
    id: 'youtube',
    name: 'YouTube / YouTube Music',
    playback: 'web-player',
    capabilities: ALL,
    needs: 'Für die Suche ein kostenloser YouTube-API-Schlüssel; Links gehen ohne',
    note: 'Spielt im MoinBeats-Player. Videos mit Einbettungssperre werden übersprungen.',
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    playback: 'web-player',
    capabilities: { ...ALL, search: false },
    needs: 'Nichts',
    note: 'Nur Wünsche per Link – SoundCloud vergibt keine neuen Such-Schlüssel mehr. Länge erst beim Abspielen bekannt.',
  },
  {
    id: 'deezer',
    name: 'Deezer',
    playback: 'web-player',
    capabilities: { ...ALL, control: false, volume: false },
    needs: 'Nichts für Suche und Links; für ganze Songs ein Deezer-Konto, im Player-Fenster angemeldet',
    note: 'Läuft im Deezer-Player im Player-Fenster. Ohne Anmeldung nur 30-Sekunden-Vorschau. Überspringen geht, Pause und Lautstärke nur im Deezer-Player selbst.',
  },
  {
    id: 'tidal',
    name: 'TIDAL',
    playback: 'web-player',
    capabilities: { ...ALL, control: false, volume: false },
    needs: 'Eine kostenlose App bei developer.tidal.com; für ganze Songs ein TIDAL-Abo, im Player-Fenster angemeldet',
    note: 'Läuft im TIDAL-Player im Player-Fenster (ohne Anmeldung 30-Sekunden-Vorschau). Überspringen geht, Pause und Lautstärke nur im TIDAL-Player selbst.',
  },
  {
    id: 'amazonmusic',
    name: 'Amazon Music',
    playback: 'desktop',
    capabilities: { nowPlaying: true, search: false, links: false, control: true, volume: false },
    needs: 'Amazon-Music-App auf dem Windows-PC und der MoinBeats-Desktop-Helfer',
    note: 'Amazon hat keine offene Schnittstelle: nur „Läuft gerade“ und Steuerung, keine Wünsche.',
  },
  {
    id: 'desktop',
    name: 'Jeder Player am PC',
    playback: 'desktop',
    capabilities: { nowPlaying: true, search: false, links: false, control: true, volume: false },
    needs: 'Windows-PC mit dem MoinBeats-Desktop-Helfer',
    note: 'Liest alles, was Windows als Medienwiedergabe kennt (Apple Music, Amazon, VLC, Browser …).',
  },
  {
    id: 'local',
    name: 'Eigene Musikdateien',
    playback: 'web-player',
    capabilities: ALL,
    needs: 'Nichts – MP3s einfach hochladen',
    note: 'Ideal für GEMA-freie Musik. Suche geht über Titel und Künstler deiner Dateien.',
  },
];

export function providerInfo(id: ProviderId): ProviderInfo {
  const found = PROVIDERS.find((p) => p.id === id);
  if (!found) throw new Error(`Unbekannter Anbieter: ${id}`);
  return found;
}

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}
