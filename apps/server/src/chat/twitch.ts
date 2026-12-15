import type { ChatRole } from '@moinbeats/core';
import type { Db } from '../db.ts';
import { ProviderError, type FetchFn } from '../providers/types.ts';
import { PlatformAccount } from './oauth.ts';
import type { ChatMessage } from './commands.ts';

/**
 * Twitch-Chat: Lesen über EventSub per WebSocket (braucht keine öffentliche Adresse),
 * Schreiben über die Helix-API. Angemeldet wird der Account, der im Chat antwortet
 * (eigener Bot-Account oder der Streamer selbst).
 */

const TWITCH_ID = 'https://id.twitch.tv/oauth2';
const TWITCH_API = 'https://api.twitch.tv/helix';
const EVENTSUB_URL = 'wss://eventsub.wss.twitch.tv/ws?keepalive_timeout_seconds=30';
const KEEPALIVE_MS = 30_000;
const KEEPALIVE_GRACE_MS = 10_000;
const RETRY_BASE_MS = 2000;
const RETRY_MAX_MS = 60_000;
const HTTP_CONFLICT = 409;
const HTTP_FORBIDDEN = 403;
const MS_PER_SECOND = 1000;

export type ChatState = 'aus' | 'verbinde' | 'verbunden' | 'fehler';

interface TwitchBadge {
  readonly set_id: string;
}

interface TwitchChatEvent {
  readonly broadcaster_user_id: string;
  readonly chatter_user_id: string;
  readonly chatter_user_name: string;
  readonly message?: { readonly text?: string };
  readonly badges?: readonly TwitchBadge[];
}

interface Envelope {
  readonly metadata: { readonly message_type: string };
  readonly payload: {
    readonly session?: { readonly id: string; readonly keepalive_timeout_seconds?: number | null; readonly reconnect_url?: string | null };
    readonly subscription?: { readonly type: string; readonly status?: string };
    readonly event?: TwitchChatEvent;
  };
}

const ROLE_BY_BADGE: ReadonlyArray<readonly [string, ChatRole]> = [
  ['broadcaster', 'broadcaster'],
  ['moderator', 'mod'],
  ['lead_moderator', 'mod'],
  ['vip', 'vip'],
  ['subscriber', 'sub'],
  ['founder', 'sub'],
];

/** Höchste Rolle aus den Twitch-Abzeichen. */
export function twitchRole(badges: readonly TwitchBadge[]): ChatRole {
  const ids = new Set(badges.map((badge) => badge.set_id));
  return ROLE_BY_BADGE.find(([badge]) => ids.has(badge))?.[1] ?? 'viewer';
}

export class TwitchChat extends PlatformAccount {
  state: ChatState = 'aus';
  error = '';
  private ws: WebSocket | undefined;
  private keepalive: NodeJS.Timeout | undefined;
  private retry: NodeJS.Timeout | undefined;
  private attempt = 0;
  private keepaliveMs = KEEPALIVE_MS;
  private broadcasterId = '';
  private stopped = true;
  private readonly onMessage: (message: ChatMessage) => void;

  constructor(db: Db, onMessage: (message: ChatMessage) => void, fetchFn: FetchFn = fetch) {
    super(db, 'chat.twitch', { name: 'Twitch', authorize: `${TWITCH_ID}/authorize`, token: `${TWITCH_ID}/token`, scopes: ['user:read:chat', 'user:write:chat', 'user:bot'], pkce: false }, fetchFn);
    this.onMessage = onMessage;
  }

  protected override extraHeaders(): Record<string, string> {
    return { 'client-id': this.config().clientId };
  }

  /** Nutzer zu einem Token (nach der Anmeldung). */
  async whoAmI(access: string): Promise<{ userId: string; login: string }> {
    const response = await this.fetchFn(`${TWITCH_API}/users`, { headers: { 'client-id': this.config().clientId, authorization: `Bearer ${access}` } });
    if (!response.ok) throw new ProviderError(`Twitch antwortet mit Fehler ${response.status}.`);
    const { data } = (await response.json()) as { data: Array<{ id: string; login: string }> };
    const me = data[0];
    if (!me) throw new ProviderError('Twitch hat keinen Account geschickt.');
    return { userId: me.id, login: me.login };
  }

  start(): void {
    this.stop();
    const config = this.config();
    if (!config.tokens || !config.channel) return;
    this.stopped = false;
    this.attempt = 0;
    this.open(EVENTSUB_URL);
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.keepalive);
    clearTimeout(this.retry);
    const old = this.ws;
    this.ws = undefined;
    old?.close();
    this.state = 'aus';
  }

  async send(text: string): Promise<void> {
    const config = this.config();
    if (!config.tokens || !this.broadcasterId) return;
    const response = await this.call(`${TWITCH_API}/chat/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ broadcaster_id: this.broadcasterId, sender_id: config.tokens.userId, message: text }),
    });
    if (!response.ok) throw new ProviderError(`Twitch nimmt die Nachricht nicht an (Fehler ${response.status}).`);
  }

  private open(url: string): void {
    if (this.stopped) return;
    this.state = 'verbinde';
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.addEventListener('message', (event) => void this.onFrame(ws, String(event.data)));
    ws.addEventListener('close', () => {
      if (this.ws === ws) this.again('Verbindung zu Twitch getrennt.');
    });
  }

  private async onFrame(ws: WebSocket, raw: string): Promise<void> {
    if (this.ws !== ws) return;
    let message: Envelope;
    try {
      message = JSON.parse(raw) as Envelope;
    } catch {
      return;
    }
    this.armKeepalive();
    const type = message.metadata.message_type;
    if (type === 'session_welcome' && message.payload.session) {
      const session = message.payload.session;
      if (session.keepalive_timeout_seconds) this.keepaliveMs = session.keepalive_timeout_seconds * MS_PER_SECOND;
      await this.subscribe(session.id);
      return;
    }
    if (type === 'session_reconnect' && message.payload.session?.reconnect_url) {
      const old = this.ws;
      this.open(message.payload.session.reconnect_url);
      old?.close();
      return;
    }
    if (type === 'revocation') {
      this.fail(`Twitch hat das Chat-Abo beendet (${message.payload.subscription?.status ?? 'unbekannt'}) – bitte neu verbinden.`);
      return;
    }
    const event = message.payload.event;
    if (type !== 'notification' || message.payload.subscription?.type !== 'channel.chat.message' || !event) return;
    if (event.chatter_user_id === this.config().tokens?.userId) return;
    this.onMessage({ platform: 'twitch', user: event.chatter_user_name, role: twitchRole(event.badges ?? []), text: event.message?.text ?? '' });
  }

  private async subscribe(sessionId: string): Promise<void> {
    try {
      const config = this.config();
      const users = await this.call(`${TWITCH_API}/users?login=${encodeURIComponent(config.channel)}`);
      const { data } = (await users.json()) as { data?: Array<{ id: string }> };
      const channel = data?.[0];
      if (!channel) throw new ProviderError(`Den Twitch-Kanal „${config.channel}“ gibt es nicht.`);
      this.broadcasterId = channel.id;
      const response = await this.call(`${TWITCH_API}/eventsub/subscriptions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'channel.chat.message',
          version: '1',
          condition: { broadcaster_user_id: channel.id, user_id: config.tokens?.userId ?? '' },
          transport: { method: 'websocket', session_id: sessionId },
        }),
      });
      if (response.status === HTTP_FORBIDDEN) {
        throw new ProviderError('Twitch lässt den Bot nicht in den Chat. Mach den Bot-Account in deinem Kanal zum Mod (/mod botname) oder melde dich mit deinem eigenen Konto an.');
      }
      if (!response.ok && response.status !== HTTP_CONFLICT) throw new ProviderError(`Twitch-Chat-Abo fehlgeschlagen (Fehler ${response.status}).`);
      this.state = 'verbunden';
      this.error = '';
      this.attempt = 0;
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err));
    }
  }

  private armKeepalive(): void {
    clearTimeout(this.keepalive);
    this.keepalive = setTimeout(() => this.again('Twitch antwortet nicht mehr.'), this.keepaliveMs + KEEPALIVE_GRACE_MS);
  }

  /** Dauerhafter Fehler: anhalten, bis jemand neu verbindet. */
  private fail(message: string): void {
    this.stop();
    this.state = 'fehler';
    this.error = message;
  }

  private again(reason: string): void {
    if (this.stopped) return;
    const old = this.ws;
    this.ws = undefined;
    old?.close();
    clearTimeout(this.keepalive);
    this.state = 'verbinde';
    this.error = reason;
    const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** this.attempt);
    this.attempt += 1;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.open(EVENTSUB_URL), delay);
  }
}
