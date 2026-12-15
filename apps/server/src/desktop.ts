import { EventEmitter } from 'node:events';

/**
 * Desktop-Helfer (Windows): meldet, was ein Player am PC gerade spielt (über die
 * Windows-Mediensteuerung), und holt sich Befehle ab (Play, Pause, Weiter, Zurück).
 */

export const DESKTOP_COMMANDS = ['play', 'pause', 'toggle', 'next', 'previous'] as const;
export type DesktopCommand = (typeof DESKTOP_COMMANDS)[number];

export interface DesktopState {
  /** Name der Wiedergabe-App, z. B. „AppleInc.AppleMusicWin_…!App“. */
  readonly app: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly playing: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly seenAt: number;
}

/** Gilt als verbunden, wenn sich der Helfer in dieser Zeit gemeldet hat. */
export const DESKTOP_ONLINE_MS = 10_000;
const MAX_TEXT = 200;
const MAX_PENDING = 10;
const MAX_MS = 24 * 60 * 60 * 1000;

/** Lesbare Namen für bekannte Apps (Teil der App-Kennung → Name). */
const APP_NAMES: ReadonlyArray<readonly [string, string]> = [
  ['applemusic', 'Apple Music'],
  ['itunes', 'iTunes'],
  ['amazon', 'Amazon Music'],
  ['spotify', 'Spotify'],
  ['tidal', 'TIDAL'],
  ['deezer', 'Deezer'],
  ['vlc', 'VLC'],
  ['chrome', 'Chrome'],
  ['msedge', 'Edge'],
  ['firefox', 'Firefox'],
  ['zunemusic', 'Windows Media Player'],
  ['foobar', 'foobar2000'],
];

export function appName(app: string): string {
  const lower = app.toLowerCase();
  return APP_NAMES.find(([part]) => lower.includes(part))?.[1] ?? (app.split('!')[0]?.split('.').at(-1) || 'Player am PC');
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : '');
const ms = (value: unknown): number => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(MAX_MS, Math.max(0, Math.round(number))) : 0;
};

export class DesktopHub extends EventEmitter {
  private current: DesktopState | undefined;
  private pending: DesktopCommand[] = [];

  /** Meldung vom Helfer annehmen; gibt die wartenden Befehle zurück (und leert sie). */
  report(input: Record<string, unknown>, now = Date.now()): DesktopCommand[] {
    const next: DesktopState = {
      app: text(input.app),
      title: text(input.title),
      artist: text(input.artist),
      album: text(input.album),
      playing: input.playing === true,
      positionMs: ms(input.positionMs),
      durationMs: ms(input.durationMs),
      seenAt: now,
    };
    const changed = !this.current || this.current.title !== next.title || this.current.artist !== next.artist || this.current.playing !== next.playing;
    this.current = next;
    if (changed) this.emit('change', this.state(now));
    const commands = this.pending;
    this.pending = [];
    return commands;
  }

  command(command: DesktopCommand): void {
    this.pending = [...this.pending, command].slice(-MAX_PENDING);
  }

  online(now = Date.now()): boolean {
    return this.current !== undefined && now - this.current.seenAt < DESKTOP_ONLINE_MS;
  }

  state(now = Date.now()): (DesktopState & { readonly online: boolean; readonly appName: string }) | undefined {
    if (!this.current) return undefined;
    return { ...this.current, online: this.online(now), appName: appName(this.current.app) };
  }

  /** Läuft am PC gerade etwas mit Titel? */
  nowPlaying(now = Date.now()): (DesktopState & { readonly appName: string }) | undefined {
    const state = this.state(now);
    return state?.online && state.playing && state.title ? state : undefined;
  }
}

export const isDesktopCommand = (value: unknown): value is DesktopCommand => (DESKTOP_COMMANDS as readonly unknown[]).includes(value);
