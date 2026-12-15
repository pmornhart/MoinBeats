import { randomBytes } from 'node:crypto';
import { CHAT_ROLES, parseChatCommand, type ChatRole } from '@moinbeats/core';
import { getSetting, setSetting, type Db } from './db.ts';
import { sameText } from './auth.ts';
import type { ChatHub } from './chat/hub.ts';
import type { OverlayService } from './overlay.ts';

const SETTINGS_KEY = 'link.settings';
const TOKEN_BYTES = 24;
const MAX_USER = 50;
const MAX_TEXT = 500;
const NEXT_SONGS = 3;

interface LinkSettings {
  readonly enabled: boolean;
  readonly token: string;
}

export class LinkInputError extends Error {}

const isRole = (value: unknown): value is ChatRole => (CHAT_ROLES as readonly unknown[]).includes(value);

/**
 * Anbindung an Moin_Julia (oder einen anderen Bot): Der Bot liest den Chat selbst und schickt
 * Musik-Befehle mit einem geheimen Schlüssel hierher; MoinBeats antwortet mit dem Text für den Chat.
 */
export class LinkService {
  private readonly db: Db;
  private readonly hub: ChatHub;
  private readonly overlay: OverlayService;
  private readonly version: string;

  constructor(db: Db, hub: ChatHub, overlay: OverlayService, version: string) {
    this.db = db;
    this.hub = hub;
    this.overlay = overlay;
    this.version = version;
  }

  settings(): LinkSettings {
    const raw = getSetting(this.db, SETTINGS_KEY);
    const parsed = (raw ? JSON.parse(raw) : {}) as Partial<LinkSettings>;
    return { enabled: parsed.enabled === true, token: typeof parsed.token === 'string' ? parsed.token : '' };
  }

  private save(settings: LinkSettings): LinkSettings {
    setSetting(this.db, SETTINGS_KEY, JSON.stringify(settings));
    return settings;
  }

  setEnabled(enabled: boolean): LinkSettings {
    const current = this.settings();
    return this.save({ enabled, token: current.token || newToken() });
  }

  renew(): LinkSettings {
    return this.save({ ...this.settings(), token: newToken() });
  }

  /** Prüft den Header „Authorization: Bearer <Schlüssel>“. */
  authorized(header: string | undefined): boolean {
    const { enabled, token } = this.settings();
    if (!enabled || !token || !header) return false;
    return sameText(header, `Bearer ${token}`);
  }

  status(): Record<string, unknown> {
    const chat = this.hub.commands.settings();
    const snapshot = this.overlay.snapshot();
    return {
      version: this.version,
      prefix: chat.prefix,
      requestsOpen: chat.requestsOpen,
      /** Alle Befehlsnamen (mit eigenen Zusatznamen), die MoinBeats beantwortet. */
      commands: this.hub.commands.commandNames(),
      now: snapshot.now ?? null,
      next: snapshot.next.slice(0, NEXT_SONGS).map((item) => ({ title: item.title, artist: item.artist, requestedBy: item.requestedBy?.name ?? null })),
    };
  }

  async chat(input: Record<string, unknown>): Promise<{ handled: boolean; reply: string | null }> {
    const platform = input.platform;
    const user = typeof input.user === 'string' ? input.user.trim().slice(0, MAX_USER) : '';
    const text = typeof input.text === 'string' ? input.text.trim().slice(0, MAX_TEXT) : '';
    if (platform !== 'twitch' && platform !== 'kick') throw new LinkInputError('platform muss „twitch“ oder „kick“ sein.');
    if (!user || !text) throw new LinkInputError('user und text fehlen.');
    const role = isRole(input.role) ? input.role : 'viewer';
    const handled = parseChatCommand(text, this.hub.commands.settings()) !== undefined;
    if (!handled) return { handled: false, reply: null };
    const reply = await this.hub.external({ platform, user, role, text });
    return { handled: true, reply: reply ?? null };
  }
}

function newToken(): string {
  return `mb_${randomBytes(TOKEN_BYTES).toString('base64url')}`;
}
