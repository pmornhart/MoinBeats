import type { ProviderId } from './providers.ts';

/** Ein Song, wie MoinBeats ihn kennt – egal von welchem Anbieter. */
export interface Track {
  readonly provider: ProviderId;
  /** ID beim Anbieter (bei eigenen Dateien die Datei-ID). */
  readonly trackId: string;
  readonly title: string;
  readonly artist: string;
  /** Länge in Millisekunden, 0 = unbekannt. */
  readonly durationMs: number;
  readonly url?: string;
  readonly image?: string;
  readonly explicit?: boolean;
}

export type RequestSource = 'twitch' | 'kick' | 'web' | 'dj';

export interface Requester {
  readonly name: string;
  readonly source: RequestSource;
}

export type QueueStatus = 'queued' | 'playing' | 'played' | 'skipped' | 'removed';

export interface QueueItem extends Track {
  readonly id: number;
  readonly position: number;
  readonly status: QueueStatus;
  readonly requestedBy?: Requester;
  readonly addedAt: number;
}

export interface QueueRules {
  /** Höchstens so viele offene Wünsche pro Person (0 = egal). */
  readonly maxPerUser: number;
  /** Höchstlänge eines Songs in Minuten (0 = egal). */
  readonly maxMinutes: number;
  /** Höchstzahl offener Wünsche insgesamt (0 = egal). */
  readonly maxQueue: number;
  readonly noDuplicates: boolean;
  readonly blockExplicit: boolean;
  /** Gesperrte Wörter (Titel oder Künstler) und gesperrte Song-IDs. */
  readonly blocked: readonly string[];
}

const DEFAULT_MAX_PER_USER = 3;
const DEFAULT_MAX_MINUTES = 10;
const DEFAULT_MAX_QUEUE = 50;

export const DEFAULT_RULES: QueueRules = {
  maxPerUser: DEFAULT_MAX_PER_USER,
  maxMinutes: DEFAULT_MAX_MINUTES,
  maxQueue: DEFAULT_MAX_QUEUE,
  noDuplicates: true,
  blockExplicit: false,
  blocked: [],
};

const MS_PER_MINUTE = 60_000;

const isOpen = (item: QueueItem): boolean => item.status === 'queued' || item.status === 'playing';

const sameTrack = (a: Track, b: Track): boolean => a.provider === b.provider && a.trackId === b.trackId;

/** Gesperrt, wenn ein gesperrter Eintrag im Titel/Künstler steckt oder genau der Song-ID entspricht. */
export function blockedBy(track: Track, blocked: readonly string[]): string | undefined {
  const haystack = `${track.title} ${track.artist}`.toLowerCase();
  return blocked
    .map((entry) => entry.trim().toLowerCase())
    .find((entry) => entry.length > 0 && (haystack.includes(entry) || entry === track.trackId.toLowerCase()));
}

/**
 * Prüft einen Wunsch gegen die Regeln. Gibt eine deutsche Begründung zurück oder undefined, wenn alles passt.
 * Mods und der Streamer dürfen Limits pro Person und Warteschlangen-Größe überspringen.
 */
export function checkRequest(
  queue: readonly QueueItem[],
  track: Track,
  requester: Requester,
  rules: QueueRules,
  privileged = false,
): string | undefined {
  const open = queue.filter(isOpen);
  if (blockedBy(track, rules.blocked)) return 'Dieser Song ist gesperrt.';
  if (rules.blockExplicit && track.explicit) return 'Songs mit anstößigem Text sind ausgeschaltet.';
  if (rules.maxMinutes > 0 && track.durationMs > rules.maxMinutes * MS_PER_MINUTE) {
    return `Der Song ist länger als ${rules.maxMinutes} Minuten.`;
  }
  if (rules.noDuplicates && open.some((item) => sameTrack(item, track))) return 'Der Song ist schon in der Warteschlange.';
  if (privileged) return undefined;
  if (rules.maxQueue > 0 && open.length >= rules.maxQueue) return 'Die Warteschlange ist voll.';
  const mine = open.filter((item) => item.requestedBy?.name.toLowerCase() === requester.name.toLowerCase()).length;
  if (rules.maxPerUser > 0 && mine >= rules.maxPerUser) return `Du hast schon ${mine} Wünsche offen.`;
  return undefined;
}

/** „Titel – Künstler“ für Chat und Overlay. */
export function trackLabel(track: Pick<Track, 'title' | 'artist'>): string {
  return track.artist ? `${track.title} – ${track.artist}` : track.title;
}

const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;
const PAD = 2;

/** 215000 → „3:35“. */
export function formatDuration(ms: number): string {
  if (!ms || ms < 0) return '–';
  const total = Math.round(ms / MS_PER_SECOND);
  const minutes = Math.floor(total / SECONDS_PER_MINUTE);
  const seconds = String(total % SECONDS_PER_MINUTE).padStart(PAD, '0');
  return `${minutes}:${seconds}`;
}
