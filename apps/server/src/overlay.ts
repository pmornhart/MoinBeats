import {
  isProviderId,
  overlayHint,
  overlayNow,
  providerInfo,
  sanitizeOverlaySettings,
  type OverlayNow,
  type OverlaySettings,
  type QueueItem,
} from '@moinbeats/core';
import { getSetting, setSetting, type Db } from './db.ts';
import type { QueueService } from './queue.ts';
import type { PlayerHub } from './player.ts';
import type { DesktopHub } from './desktop.ts';
import type { ChatCommandService } from './chat/commands.ts';

const SETTINGS_KEY = 'overlay.settings';

export interface OverlaySnapshot {
  readonly settings: OverlaySettings;
  readonly now?: OverlayNow;
  readonly next: readonly QueueItem[];
  readonly hint: string;
  readonly requestsOpen: boolean;
  /** Serverzeit, damit das Overlay den Fortschritt weiterzählen kann. */
  readonly at: number;
}

/** Kurzer Name fürs Overlay: „YouTube / YouTube Music“ → „YouTube“. */
const providerLabel = (id: string): string => (isProviderId(id) ? (providerInfo(id).name.split(' / ')[0] ?? id) : id);

/** Daten für die OBS-Overlays: was läuft, was kommt, wie man sich etwas wünscht. */
export class OverlayService {
  private readonly db: Db;
  private readonly queue: QueueService;
  private readonly player: PlayerHub;
  private readonly desktop: DesktopHub;
  private readonly commands: ChatCommandService;

  constructor(db: Db, queue: QueueService, player: PlayerHub, desktop: DesktopHub, commands: ChatCommandService) {
    this.db = db;
    this.queue = queue;
    this.player = player;
    this.desktop = desktop;
    this.commands = commands;
  }

  settings(): OverlaySettings {
    const raw = getSetting(this.db, SETTINGS_KEY);
    return sanitizeOverlaySettings(raw ? JSON.parse(raw) : undefined);
  }

  save(input: unknown): OverlaySettings {
    const settings = sanitizeOverlaySettings(input);
    setSetting(this.db, SETTINGS_KEY, JSON.stringify(settings));
    return settings;
  }

  snapshot(now = Date.now()): OverlaySnapshot {
    const settings = this.settings();
    const chat = this.commands.settings();
    const pc = this.desktop.nowPlaying(now);
    const desktop = pc && {
      title: pc.title,
      artist: pc.artist,
      appName: pc.appName,
      durationMs: pc.durationMs,
      // Der Helfer meldet alle 2 s – bis zur nächsten Meldung weiterzählen.
      positionMs: pc.positionMs + Math.max(0, now - pc.seenAt),
    };
    const items = this.queue.list();
    return {
      settings,
      now: overlayNow(items.find((item) => item.status === 'playing'), this.player.state(), desktop, providerLabel),
      next: items.filter((item) => item.status === 'queued').slice(0, settings.queueCount),
      hint: overlayHint(settings, chat.prefix, chat.requestsOpen),
      requestsOpen: chat.requestsOpen,
      at: now,
    };
  }
}
