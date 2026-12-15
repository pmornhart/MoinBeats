import {
  COMMANDS,
  parseChatCommand,
  roleAtLeast,
  sanitizeChatSettings,
  trackLabel,
  type ChatPlatform,
  type ChatRole,
  type ChatSettings,
  type CommandId,
  type QueueItem,
} from '@moinbeats/core';
import { getJsonSetting, setJsonSetting, type Db } from '../db.ts';
import type { QueueService } from '../queue.ts';
import { clampVolume, type PlayerHub } from '../player.ts';
import type { ProviderRegistry } from '../providers/registry.ts';
import type { DesktopHub } from '../desktop.ts';
import type { DjService } from '../dj.ts';
import { ProviderError } from '../providers/types.ts';

/** Eine Chat-Nachricht, egal ob von Twitch, Kick oder aus dem Test-Feld im Dashboard. */
export interface ChatMessage {
  readonly platform: ChatPlatform | 'test';
  readonly user: string;
  readonly role: ChatRole;
  readonly text: string;
}

const SETTINGS_KEY = 'chat.settings';
const QUEUE_PREVIEW = 5;
/** Twitch erlaubt 500 Zeichen pro Nachricht, Kick ähnlich. */
export const MAX_CHAT_LENGTH = 480;

const ROLE_HINT: Readonly<Record<ChatRole, string>> = {
  viewer: '',
  sub: 'Abonnenten',
  vip: 'VIPs',
  mod: 'Mods',
  broadcaster: 'den Streamer',
};

const by = (item: QueueItem): string => (item.requestedBy ? ` (gewünscht von ${item.requestedBy.name})` : '');

/** Führt Chat-Befehle aus und baut die Antwort. Weiß nichts über Twitch oder Kick. */
export class ChatCommandService {
  private readonly votes = new Map<number, Set<string>>();
  private readonly lastRequest = new Map<string, number>();
  private readonly db: Db;
  private readonly queue: QueueService;
  private readonly providers: ProviderRegistry;
  private readonly player: PlayerHub;
  private readonly desktop: DesktopHub | undefined;
  private readonly dj: DjService | undefined;

  constructor(db: Db, queue: QueueService, providers: ProviderRegistry, player: PlayerHub, desktop?: DesktopHub, dj?: DjService) {
    this.desktop = desktop;
    this.dj = dj;
    this.db = db;
    this.queue = queue;
    this.providers = providers;
    this.player = player;
  }

  settings(): ChatSettings {
    return sanitizeChatSettings(getJsonSetting(this.db, SETTINGS_KEY, {}));
  }

  /** Alle eingeschalteten Befehlsnamen ohne Zeichen davor (Standard- und Zusatznamen). */
  commandNames(): string[] {
    const settings = this.settings();
    return COMMANDS.filter((command) => settings.commands[command.id].enabled).flatMap((command) => [...command.names, ...settings.commands[command.id].aliases]);
  }

  saveSettings(input: unknown): ChatSettings {
    const clean = sanitizeChatSettings(input);
    setJsonSetting(this.db, SETTINGS_KEY, clean);
    return clean;
  }

  /** Antwort für den Chat oder undefined, wenn die Nachricht kein (erlaubter) Befehl ist. */
  async handle(message: ChatMessage): Promise<string | undefined> {
    const settings = this.settings();
    const parsed = parseChatCommand(message.text, settings);
    if (!parsed) return undefined;
    const needed = settings.commands[parsed.id].role;
    if (!roleAtLeast(message.role, needed)) return `@${message.user} ${settings.prefix}${parsed.name} ist nur für ${ROLE_HINT[needed]}.`;
    const answer = await this.run(parsed.id, parsed.args, message, settings);
    return answer.length > MAX_CHAT_LENGTH ? `${answer.slice(0, MAX_CHAT_LENGTH - 1)}…` : answer;
  }

  private async run(id: CommandId, args: string, message: ChatMessage, settings: ChatSettings): Promise<string> {
    const at = `@${message.user}`;
    const handlers: Readonly<Record<CommandId, () => Promise<string> | string>> = {
      sr: () => this.request(args, message, settings),
      song: () => {
        const current = this.queue.current();
        const pc = this.desktop?.nowPlaying();
        if (!current && pc) return `🎵 Gerade läuft (${pc.appName}): ${pc.title}${pc.artist ? ` – ${pc.artist}` : ''}`;
        if (!current) return 'Gerade läuft nichts.';
        return `🎵 Gerade läuft: ${trackLabel(current)}${by(current)}${current.url?.startsWith('http') ? ` ${current.url}` : ''}`;
      },
      queue: () => {
        const queued = this.queue.list().filter((item) => item.status === 'queued');
        if (queued.length === 0) return 'Die Warteschlange ist leer.';
        const list = queued.slice(0, QUEUE_PREVIEW).map((item, index) => `${index + 1}. ${trackLabel(item)}${item.requestedBy ? ` (${item.requestedBy.name})` : ''}`);
        const more = queued.length > QUEUE_PREVIEW ? ` … und ${queued.length - QUEUE_PREVIEW} weitere` : '';
        return `📜 ${list.join(' | ')}${more}`;
      },
      wrongsong: () => {
        const removed = this.queue.removeLastOf(message.user);
        return removed ? `${at} 🗑️ „${trackLabel(removed)}“ ist raus.` : `${at} du hast keinen offenen Wunsch.`;
      },
      mysong: () => {
        const mine = this.queue.positionOf(message.user);
        if (!mine) return `${at} du hast keinen offenen Wunsch.`;
        return mine.position === 1 ? `${at} „${trackLabel(mine.item)}“ kommt als Nächstes.` : `${at} „${trackLabel(mine.item)}“ ist auf Platz ${mine.position}.`;
      },
      lastsong: () => {
        const last = this.queue.history(1)[0];
        return last ? `⏮️ Davor lief: ${trackLabel(last)}${by(last)}` : 'Es lief noch nichts.';
      },
      voteskip: () => this.voteskip(message, settings),
      skip: () => {
        const skipped = this.queue.current();
        if (!skipped && this.desktop?.online()) {
          this.desktop.command('next');
          return '⏭️ Nächster Song am PC.';
        }
        if (!skipped) return 'Gerade läuft nichts.';
        this.queue.next('skipped');
        return `⏭️ „${trackLabel(skipped)}“ übersprungen.`;
      },
      pause: () => {
        this.player.command({ type: 'pause' });
        if (this.desktop?.online()) this.desktop.command('pause');
        return '⏸️ Musik angehalten.';
      },
      play: () => {
        this.player.command({ type: 'play' });
        if (this.desktop?.online() && !this.queue.current()) this.desktop.command('play');
        return '▶️ Musik läuft weiter.';
      },
      volume: () => {
        if (!args) return `🔊 Lautstärke: ${this.player.state().volume} %`;
        const value = Number.parseInt(args, 10);
        if (!Number.isFinite(value)) return `${at} bitte eine Zahl von 0 bis 100, z. B. ${settings.prefix}volume 50`;
        this.player.command({ type: 'volume', value: clampVolume(value) });
        return `🔊 Lautstärke auf ${clampVolume(value)} %.`;
      },
      srclear: () => `🧹 ${this.queue.clear()} Wünsche gelöscht.`,
      sron: () => {
        this.saveSettings({ ...settings, requestsOpen: true });
        return `✅ Song-Wünsche sind offen – ${settings.prefix}sr <Song>`;
      },
      sroff: () => {
        this.saveSettings({ ...settings, requestsOpen: false });
        return '⛔ Song-Wünsche sind geschlossen.';
      },
      dj: () => this.djRequest(args, message, settings),
    };
    return handlers[id]();
  }

  private async request(args: string, message: ChatMessage, settings: ChatSettings): Promise<string> {
    const at = `@${message.user}`;
    const privileged = roleAtLeast(message.role, 'mod');
    if (!settings.requestsOpen && !privileged) return `${at} Song-Wünsche sind gerade geschlossen.`;
    if (!args) return `${at} so geht's: ${settings.prefix}sr <Link oder Songname>`;
    const MS_PER_SECOND = 1000;
    const key = message.user.toLowerCase();
    const waitMs = (this.lastRequest.get(key) ?? 0) + settings.cooldownSeconds * MS_PER_SECOND - Date.now();
    if (!privileged && waitMs > 0) return `${at} bitte noch ${Math.ceil(waitMs / MS_PER_SECOND)} Sek. warten.`;
    const resolved = await this.providers.resolveText(args);
    if (!resolved.track) return `${at} ${resolved.error}`;
    const source = message.platform === 'test' ? 'web' : message.platform;
    const result = this.queue.add(resolved.track, { name: message.user, source }, privileged);
    if (!result.ok) return `${at} ${result.error}`;
    this.lastRequest.set(key, Date.now());
    const queued = this.queue.list().filter((item) => item.status === 'queued');
    const place = queued.findIndex((item) => item.id === result.item.id) + 1;
    const when = place === 1 ? 'kommt als Nächstes' : `ist auf Platz ${place}`;
    return `${at} ✅ „${trackLabel(result.item)}“ ${this.queue.current() ? when : 'läuft gleich'}.`;
  }

  private async djRequest(args: string, message: ChatMessage, settings: ChatSettings): Promise<string> {
    const at = `@${message.user}`;
    if (!this.dj) return `${at} der KI-DJ ist nicht eingerichtet.`;
    if (!args) return `${at} so geht's: ${settings.prefix}dj <Wunsch>, z. B. ${settings.prefix}dj was Ruhiges zum Chillen`;
    try {
      const result = await this.dj.play(args, this.dj.settings().chatSongs, `KI-DJ für ${message.user}`);
      if (result.added.length === 0) return `${at} 🤖 KI-DJ: nichts dazugekommen – ${result.failed.slice(0, 2).join(' | ')}`;
      return `🤖 KI-DJ legt auf: ${result.added.join(' | ')}`;
    } catch (err) {
      return `${at} 🤖 ${err instanceof ProviderError ? err.message : 'Der KI-DJ ist gerade nicht erreichbar.'}`;
    }
  }

  private voteskip(message: ChatMessage, settings: ChatSettings): string {
    const current = this.queue.current();
    if (!current) return 'Gerade läuft nichts.';
    const voters = this.votes.get(current.id) ?? new Set<string>();
    this.votes.clear();
    this.votes.set(current.id, voters);
    voters.add(message.user.toLowerCase());
    if (voters.size < settings.voteskipNeeded) return `🗳️ ${voters.size}/${settings.voteskipNeeded} Stimmen zum Überspringen.`;
    this.votes.clear();
    this.queue.next('skipped');
    return `⏭️ Abgestimmt: „${trackLabel(current)}“ übersprungen.`;
  }
}

/** Befehlsliste für die Webseite und !commands. */
export const commandList = (settings: ChatSettings): string =>
  COMMANDS.filter((command) => settings.commands[command.id].enabled)
    .map((command) => `${settings.prefix}${command.names[0]}`)
    .join(' ');
