import { createPublicKey, verify } from 'node:crypto';
import type { ChatRole } from '@moinbeats/core';
import type { Db } from '../db.ts';
import { ProviderError, type FetchFn } from '../providers/types.ts';
import { PlatformAccount } from './oauth.ts';
import type { ChatMessage } from './commands.ts';
import type { ChatState } from './twitch.ts';

/**
 * Kick-Chat über die offizielle API: Nachrichten kommen als Webhook (Kick braucht dafür eine
 * öffentliche HTTPS-Adresse), Antworten gehen über POST /chat. Angemeldet wird der Kanal selbst.
 */

const KICK_ID = 'https://id.kick.com/oauth';
const KICK_API = 'https://api.kick.com/public/v1';
const KEY_TTL_MS = 60 * 60 * 1000;
const MAX_AGE_MS = 10 * 60 * 1000;
const SEEN_LIMIT = 500;
const CHAT_EVENT = 'chat.message.sent';

interface KickBadge {
  readonly type: string;
}

interface KickChatBody {
  readonly message_id?: string;
  readonly content?: string;
  readonly broadcaster?: { readonly user_id?: number | string };
  readonly sender?: { readonly user_id?: number | string; readonly username?: string; readonly identity?: { readonly badges?: readonly KickBadge[] } | null };
}

const ROLE_BY_BADGE: ReadonlyArray<readonly [string, ChatRole]> = [
  ['broadcaster', 'broadcaster'],
  ['moderator', 'mod'],
  ['vip', 'vip'],
  ['og', 'vip'],
  ['subscriber', 'sub'],
  ['founder', 'sub'],
  ['sub_gifter', 'viewer'],
];

export function kickRole(badges: readonly KickBadge[], isOwner: boolean): ChatRole {
  if (isOwner) return 'broadcaster';
  const types = new Set(badges.map((badge) => badge.type));
  return ROLE_BY_BADGE.find(([badge]) => types.has(badge))?.[1] ?? 'viewer';
}

/** Kick-Webhook-Signatur: RSA-SHA256 über „<Message-Id>.<Timestamp>.<Body>“. */
export function verifyKickSignature(pem: string, messageId: string, timestamp: string, body: string, signature: string): boolean {
  try {
    return verify('RSA-SHA256', Buffer.from(`${messageId}.${timestamp}.${body}`), createPublicKey(pem), Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

export interface KickWebhook {
  readonly messageId: string;
  readonly timestamp: string;
  readonly signature: string;
  readonly type: string;
  readonly body: string;
}

export class KickChat extends PlatformAccount {
  state: ChatState = 'aus';
  error = '';
  lastEventAt = 0;
  private publicKey: { pem: string; at: number } | undefined;
  private readonly seen = new Set<string>();
  private readonly onMessage: (message: ChatMessage) => void;

  constructor(db: Db, onMessage: (message: ChatMessage) => void, fetchFn: FetchFn = fetch) {
    super(db, 'chat.kick', { name: 'Kick', authorize: `${KICK_ID}/authorize`, token: `${KICK_ID}/token`, scopes: ['user:read', 'chat:write', 'events:subscribe'], pkce: true }, fetchFn);
    this.onMessage = onMessage;
  }

  async whoAmI(access: string): Promise<{ userId: string; login: string }> {
    const response = await this.fetchFn(`${KICK_API}/users`, { headers: { authorization: `Bearer ${access}`, accept: 'application/json' } });
    if (!response.ok) throw new ProviderError(`Kick antwortet mit Fehler ${response.status}.`);
    const { data } = (await response.json()) as { data: Array<{ user_id: number; name: string }> };
    const me = data[0];
    if (!me) throw new ProviderError('Kick hat keinen Account geschickt.');
    return { userId: String(me.user_id), login: me.name };
  }

  /** Chat-Abo bei Kick anlegen (falls noch nicht da). */
  async start(): Promise<void> {
    if (!this.config().tokens) {
      this.state = 'aus';
      return;
    }
    this.state = 'verbinde';
    try {
      const headers = { accept: 'application/json', 'content-type': 'application/json' };
      const list = await this.call(`${KICK_API}/events/subscriptions`, { headers });
      if (!list.ok) throw new ProviderError(`Kick-Abos nicht lesbar (Fehler ${list.status}).`);
      const { data } = (await list.json()) as { data?: Array<{ event: string }> | null };
      if (!(data ?? []).some((sub) => sub.event === CHAT_EVENT)) {
        const created = await this.call(`${KICK_API}/events/subscriptions`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ events: [{ name: CHAT_EVENT, version: 1 }], method: 'webhook' }),
        });
        if (!created.ok) throw new ProviderError(`Kick-Chat-Abo fehlgeschlagen (Fehler ${created.status}).`);
      }
      this.state = 'verbunden';
      this.error = '';
    } catch (err) {
      this.state = 'fehler';
      this.error = err instanceof Error ? err.message : String(err);
    }
  }

  stop(): void {
    this.state = 'aus';
  }

  async send(text: string): Promise<void> {
    const tokens = this.config().tokens;
    if (!tokens) return;
    const response = await this.call(`${KICK_API}/chat`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ content: text, type: 'user', broadcaster_user_id: Number(tokens.userId) }),
    });
    if (!response.ok) throw new ProviderError(`Kick nimmt die Nachricht nicht an (Fehler ${response.status}).`);
  }

  /** Webhook prüfen und auswerten. Gibt einen HTTP-Status zurück. */
  async webhook(hook: KickWebhook, now = Date.now()): Promise<number> {
    const HTTP_OK = 200;
    const HTTP_BAD = 400;
    const HTTP_UNAUTHORIZED = 401;
    const HTTP_UNAVAILABLE = 503;
    if (!hook.messageId || !hook.timestamp || !hook.signature || !hook.type) return HTTP_BAD;
    const at = Date.parse(hook.timestamp);
    if (!Number.isFinite(at) || Math.abs(now - at) > MAX_AGE_MS) return HTTP_BAD;
    let valid: boolean;
    try {
      valid = verifyKickSignature(await this.kickKey(false), hook.messageId, hook.timestamp, hook.body, hook.signature);
      if (!valid) valid = verifyKickSignature(await this.kickKey(true), hook.messageId, hook.timestamp, hook.body, hook.signature);
    } catch {
      return HTTP_UNAVAILABLE;
    }
    if (!valid) return HTTP_UNAUTHORIZED;
    if (this.seen.has(hook.messageId)) return HTTP_OK;
    this.seen.add(hook.messageId);
    if (this.seen.size > SEEN_LIMIT) this.seen.delete(this.seen.values().next().value ?? '');
    this.lastEventAt = now;
    if (hook.type !== CHAT_EVENT) return HTTP_OK;
    let body: KickChatBody;
    try {
      body = JSON.parse(hook.body) as KickChatBody;
    } catch {
      return HTTP_BAD;
    }
    const tokens = this.config().tokens;
    const channelId = String(body.broadcaster?.user_id ?? '');
    const senderId = String(body.sender?.user_id ?? '');
    if (!tokens || channelId !== tokens.userId || typeof body.content !== 'string') return HTTP_OK;
    // Eigene Antworten des Bots nicht erneut auswerten (sie kommen auch als Webhook).
    if (senderId === tokens.userId && this.recentlySent.has(body.content)) return HTTP_OK;
    this.onMessage({
      platform: 'kick',
      user: body.sender?.username ?? 'unbekannt',
      role: kickRole(body.sender?.identity?.badges ?? [], senderId === channelId),
      text: body.content,
    });
    return HTTP_OK;
  }

  /** Zuletzt gesendete Antworten (der Kanal-Account schreibt selbst, Kick schickt sie zurück). */
  readonly recentlySent = new Set<string>();

  remember(text: string): void {
    this.recentlySent.add(text);
    const LIMIT = 20;
    if (this.recentlySent.size > LIMIT) this.recentlySent.delete(this.recentlySent.values().next().value ?? '');
  }

  private async kickKey(fresh: boolean): Promise<string> {
    if (!fresh && this.publicKey && Date.now() - this.publicKey.at < KEY_TTL_MS) return this.publicKey.pem;
    const response = await this.fetchFn(`${KICK_API}/public-key`, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new ProviderError(`Kick-Schlüssel nicht abrufbar (Fehler ${response.status}).`);
    const { data } = (await response.json()) as { data: { public_key: string } };
    this.publicKey = { pem: data.public_key, at: Date.now() };
    return data.public_key;
  }
}
