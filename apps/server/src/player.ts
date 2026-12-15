import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { getSetting, setSetting, type Db } from './db.ts';

export type PlayerCommand =
  | { readonly type: 'pause' }
  | { readonly type: 'play' }
  | { readonly type: 'volume'; readonly value: number }
  | { readonly type: 'reload' };

export interface PlayerState {
  readonly paused: boolean;
  /** 0–100 */
  readonly volume: number;
  readonly positionMs: number;
  /** Zeitpunkt der letzten Meldung vom Player (0 = nie). */
  readonly seenAt: number;
}

const KEY_SETTING = 'player.key';
const KEY_BYTES = 18;
export const MAX_VOLUME = 100;
const DEFAULT_VOLUME = 70;
/** Player gilt als verbunden, wenn er sich in den letzten 15 Sekunden gemeldet hat. */
export const PLAYER_ONLINE_MS = 15_000;

/** Verbindet Dashboard, Chat und das Player-Fenster: Befehle hin, Zustand zurück. */
export class PlayerHub extends EventEmitter {
  private readonly db: Db;
  private current: PlayerState = { paused: false, volume: DEFAULT_VOLUME, positionMs: 0, seenAt: 0 };

  constructor(db: Db) {
    super();
    this.db = db;
    if (!getSetting(db, KEY_SETTING)) this.renewKey();
  }

  /** Geheimer Schlüssel für Player- und Overlay-Links (OBS kann sich nicht anmelden). */
  key(): string {
    return getSetting(this.db, KEY_SETTING) ?? this.renewKey();
  }

  renewKey(): string {
    const key = randomBytes(KEY_BYTES).toString('base64url');
    setSetting(this.db, KEY_SETTING, key);
    this.emit('command', { type: 'reload' } satisfies PlayerCommand);
    return key;
  }

  state(): PlayerState & { readonly online: boolean } {
    return { ...this.current, online: Date.now() - this.current.seenAt < PLAYER_ONLINE_MS };
  }

  report(update: Partial<Omit<PlayerState, 'seenAt'>>): void {
    this.current = { ...this.current, ...update, seenAt: Date.now() };
    this.emit('state', this.state());
  }

  /** Zustand von außen setzen (z. B. Spotify), ohne dass das Player-Fenster als verbunden gilt. */
  update(update: Partial<Omit<PlayerState, 'seenAt'>>): void {
    const clean = Object.fromEntries(Object.entries(update).filter(([, value]) => value !== undefined));
    this.current = { ...this.current, ...clean };
    this.emit('state', this.state());
  }

  command(command: PlayerCommand): void {
    if (command.type === 'volume') this.current = { ...this.current, volume: clampVolume(command.value) };
    if (command.type === 'pause' || command.type === 'play') this.current = { ...this.current, paused: command.type === 'pause' };
    this.emit('command', command.type === 'volume' ? { type: 'volume', value: clampVolume(command.value) } : command);
    this.emit('state', this.state());
  }
}

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_VOLUME, Math.max(0, Math.round(value)));
}
