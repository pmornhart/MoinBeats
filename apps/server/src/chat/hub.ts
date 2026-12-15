import type { ChatPlatform } from '@moinbeats/core';
import type { Db } from '../db.ts';
import type { QueueService } from '../queue.ts';
import type { PlayerHub } from '../player.ts';
import type { ProviderRegistry } from '../providers/registry.ts';
import type { FetchFn } from '../providers/types.ts';
import type { DesktopHub } from '../desktop.ts';
import type { DjService } from '../dj.ts';
import { ChatCommandService, type ChatMessage } from './commands.ts';
import { KickChat } from './kick.ts';
import { TwitchChat } from './twitch.ts';

export interface ChatLogEntry {
  readonly at: number;
  readonly platform: ChatMessage['platform'];
  readonly user: string;
  readonly text: string;
  readonly reply?: string;
  readonly error?: string;
  /** Kam über Moin_Julia statt direkt aus dem Chat. */
  readonly via?: 'moin_julia';
}

const LOG_LIMIT = 30;

/** Verbindet Twitch, Kick und die Befehle: Nachricht rein, Antwort raus. */
export class ChatHub {
  readonly commands: ChatCommandService;
  readonly twitch: TwitchChat;
  readonly kick: KickChat;
  readonly log: ChatLogEntry[] = [];

  constructor(db: Db, queue: QueueService, providers: ProviderRegistry, player: PlayerHub, desktop: DesktopHub | undefined, fetchFn: FetchFn = fetch, dj?: DjService) {
    this.commands = new ChatCommandService(db, queue, providers, player, desktop, dj);
    this.twitch = new TwitchChat(db, (message) => void this.receive(message), fetchFn);
    this.kick = new KickChat(db, (message) => void this.receive(message), fetchFn);
  }

  start(): void {
    this.twitch.start();
    void this.kick.start();
  }

  stop(): void {
    this.twitch.stop();
    this.kick.stop();
  }

  /** Eine Nachricht verarbeiten; bei Twitch/Kick wird die Antwort in den Chat geschickt. */
  async receive(message: ChatMessage): Promise<string | undefined> {
    let reply: string | undefined;
    let error: string | undefined;
    try {
      reply = await this.commands.handle(message);
      if (reply && message.platform !== 'test' && this.commands.settings().replies) await this.send(message.platform, reply);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    if (reply || error) {
      this.log.unshift({ at: Date.now(), platform: message.platform, user: message.user, text: message.text, reply, error });
      this.log.splice(LOG_LIMIT);
    }
    return reply;
  }

  /** Nachricht von Moin_Julia: Antwort nur zurückgeben, Moin_Julia schreibt sie selbst in den Chat. */
  async external(message: ChatMessage): Promise<string | undefined> {
    let reply: string | undefined;
    let error: string | undefined;
    try {
      reply = await this.commands.handle(message);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    this.log.unshift({ at: Date.now(), platform: message.platform, user: message.user, text: message.text, reply, error, via: 'moin_julia' });
    this.log.splice(LOG_LIMIT);
    if (error) throw new Error(error);
    return reply;
  }

  private async send(platform: ChatPlatform, text: string): Promise<void> {
    if (platform === 'twitch') return this.twitch.send(text);
    this.kick.remember(text);
    return this.kick.send(text);
  }
}
