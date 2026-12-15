import type { QueueItem } from './queue.ts';

/** Overlays für OBS (Browser-Quelle): „Läuft gerade“, Warteschlange, Wunsch-Hinweis. */
export const OVERLAY_KINDS = ['laeuft', 'warteschlange', 'hinweis'] as const;
export type OverlayKind = (typeof OVERLAY_KINDS)[number];

export const OVERLAY_THEMES = ['dunkel', 'hell', 'glas', 'neon'] as const;
export type OverlayTheme = (typeof OVERLAY_THEMES)[number];

export const OVERLAY_THEME_LABELS: Readonly<Record<OverlayTheme, string>> = {
  dunkel: 'Dunkel',
  hell: 'Hell',
  glas: 'Glas (durchscheinend)',
  neon: 'Neon',
};

export interface OverlaySettings {
  readonly theme: OverlayTheme;
  /** Akzentfarbe als #rrggbb. */
  readonly accent: string;
  readonly showCover: boolean;
  readonly showRequester: boolean;
  readonly showProgress: boolean;
  /** „Läuft gerade“ ausblenden, wenn nichts läuft oder pausiert ist. */
  readonly hideWhenIdle: boolean;
  /** So viele nächste Songs zeigt das Warteschlangen-Overlay. */
  readonly queueCount: number;
  /** Text des Wunsch-Hinweises; {prefix} wird durch das Befehls-Zeichen ersetzt. */
  readonly hintText: string;
  readonly closedText: string;
}

export const DEFAULT_OVERLAY_SETTINGS: OverlaySettings = {
  theme: 'dunkel',
  accent: '#ff4fa3',
  showCover: true,
  showRequester: true,
  showProgress: true,
  hideWhenIdle: true,
  queueCount: 5,
  hintText: '🎵 Wünsch dir einen Song: {prefix}sr <Songname oder Link>',
  closedText: '🔒 Song-Wünsche sind gerade geschlossen',
};

export const MAX_OVERLAY_QUEUE = 15;
const MAX_HINT_LENGTH = 160;

/*
 * Farbe als #rrggbb.
 * Matches: "#ff4fa3"
 * Rejects: "red", "#fff", "#12345g"
 * https://regex101.com/?regex=%5E%23%5B0-9a-fA-F%5D%7B6%7D%24
 */
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const isTheme = (value: unknown): value is OverlayTheme => (OVERLAY_THEMES as readonly unknown[]).includes(value);
const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
const shortText = (value: unknown, fallback: string): string => {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, MAX_HINT_LENGTH);
  return trimmed || fallback;
};

export function sanitizeOverlaySettings(input: unknown): OverlaySettings {
  const raw = (input ?? {}) as Partial<Record<keyof OverlaySettings, unknown>>;
  const d = DEFAULT_OVERLAY_SETTINGS;
  const count = Math.round(Number(raw.queueCount));
  return {
    theme: isTheme(raw.theme) ? raw.theme : d.theme,
    accent: typeof raw.accent === 'string' && HEX_COLOR.test(raw.accent) ? raw.accent.toLowerCase() : d.accent,
    showCover: flag(raw.showCover, d.showCover),
    showRequester: flag(raw.showRequester, d.showRequester),
    showProgress: flag(raw.showProgress, d.showProgress),
    hideWhenIdle: flag(raw.hideWhenIdle, d.hideWhenIdle),
    queueCount: Number.isFinite(count) ? Math.min(MAX_OVERLAY_QUEUE, Math.max(1, count)) : d.queueCount,
    hintText: shortText(raw.hintText, d.hintText),
    closedText: shortText(raw.closedText, d.closedText),
  };
}

/** Was das „Läuft gerade“-Overlay zeigt – aus der Warteschlange oder vom Player am PC. */
export interface OverlayNow {
  readonly title: string;
  readonly artist: string;
  readonly image?: string;
  readonly requestedBy?: string;
  /** Anbieter-ID oder „desktop“. */
  readonly source: string;
  /** Anzeigename der Quelle, z. B. „Spotify“ oder „Apple Music“. */
  readonly sourceLabel: string;
  readonly durationMs: number;
  readonly positionMs: number;
  readonly paused: boolean;
}

export interface DesktopNow {
  readonly title: string;
  readonly artist: string;
  readonly appName: string;
  readonly positionMs: number;
  readonly durationMs: number;
}

/**
 * Entscheidet, was gerade läuft: zuerst der laufende Song aus der Warteschlange,
 * sonst das, was der Helfer vom PC meldet (Apple-Music-App, Amazon Music …).
 */
export function overlayNow(
  current: QueueItem | undefined,
  player: { readonly paused: boolean; readonly positionMs: number },
  desktop: DesktopNow | undefined,
  label: (provider: string) => string,
): OverlayNow | undefined {
  if (current) {
    return {
      title: current.title,
      artist: current.artist,
      image: current.image,
      requestedBy: current.requestedBy?.name,
      source: current.provider,
      sourceLabel: label(current.provider),
      durationMs: current.durationMs,
      positionMs: player.positionMs,
      paused: player.paused,
    };
  }
  if (!desktop) return undefined;
  return {
    title: desktop.title,
    artist: desktop.artist,
    source: 'desktop',
    sourceLabel: desktop.appName,
    durationMs: desktop.durationMs,
    positionMs: desktop.positionMs,
    paused: false,
  };
}

/** Hinweis-Text mit eingesetztem Befehls-Zeichen. */
export function overlayHint(settings: OverlaySettings, prefix: string, open: boolean): string {
  return (open ? settings.hintText : settings.closedText).replaceAll('{prefix}', prefix);
}
