/**
 * Chat-Befehle für Twitch und Kick: welche es gibt, wer sie darf und wie eine Nachricht erkannt wird.
 * Die Namen folgen dem, was Streamer von gängigen Song-Request-Bots kennen.
 */

export type ChatPlatform = 'twitch' | 'kick';

/** Rangfolge der Rollen im Chat, vom kleinsten zum größten Recht. */
export const CHAT_ROLES = ['viewer', 'sub', 'vip', 'mod', 'broadcaster'] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];

export const ROLE_LABELS: Readonly<Record<ChatRole, string>> = {
  viewer: 'Alle',
  sub: 'Abonnenten',
  vip: 'VIPs',
  mod: 'Mods',
  broadcaster: 'Nur Streamer',
};

export const COMMAND_IDS = [
  'sr',
  'song',
  'queue',
  'wrongsong',
  'mysong',
  'lastsong',
  'voteskip',
  'skip',
  'pause',
  'play',
  'volume',
  'srclear',
  'sron',
  'sroff',
  'dj',
] as const;
export type CommandId = (typeof COMMAND_IDS)[number];

export interface CommandInfo {
  readonly id: CommandId;
  /** Standard-Namen ohne „!“, der erste ist der Hauptname. */
  readonly names: readonly string[];
  readonly role: ChatRole;
  readonly usage: string;
  readonly description: string;
}

export const COMMANDS: readonly CommandInfo[] = [
  { id: 'sr', names: ['sr', 'songrequest', 'request'], role: 'viewer', usage: '!sr <Link oder Suche>', description: 'Song wünschen (Link von jedem Anbieter oder Suchbegriff)' },
  { id: 'song', names: ['song', 'currentsong', 'np'], role: 'viewer', usage: '!song', description: 'Welcher Song läuft gerade?' },
  { id: 'queue', names: ['queue', 'songlist', 'sl'], role: 'viewer', usage: '!queue', description: 'Die nächsten Wünsche anzeigen' },
  { id: 'wrongsong', names: ['wrongsong', 'removesong', 'oops'], role: 'viewer', usage: '!wrongsong', description: 'Eigenen letzten Wunsch zurücknehmen' },
  { id: 'mysong', names: ['mysong', 'when'], role: 'viewer', usage: '!mysong', description: 'Wann kommt mein Wunsch?' },
  { id: 'lastsong', names: ['lastsong', 'previoussong'], role: 'viewer', usage: '!lastsong', description: 'Welcher Song lief davor?' },
  { id: 'voteskip', names: ['voteskip', 'vs'], role: 'viewer', usage: '!voteskip', description: 'Für Überspringen stimmen' },
  { id: 'skip', names: ['skip', 'next'], role: 'mod', usage: '!skip', description: 'Song sofort überspringen' },
  { id: 'pause', names: ['pause'], role: 'mod', usage: '!pause', description: 'Musik anhalten' },
  { id: 'play', names: ['play', 'resume'], role: 'mod', usage: '!play', description: 'Musik weiterspielen' },
  { id: 'volume', names: ['volume', 'vol'], role: 'mod', usage: '!volume [0–100]', description: 'Lautstärke zeigen oder ändern' },
  { id: 'srclear', names: ['srclear', 'clearqueue'], role: 'mod', usage: '!srclear', description: 'Alle offenen Wünsche löschen' },
  { id: 'sron', names: ['sron', 'sropen'], role: 'mod', usage: '!sron', description: 'Song-Wünsche öffnen' },
  { id: 'sroff', names: ['sroff', 'srclose'], role: 'mod', usage: '!sroff', description: 'Song-Wünsche schließen' },
  { id: 'dj', names: ['dj'], role: 'mod', usage: '!dj <Wunsch>', description: 'KI-DJ: „spiel was Ruhiges“ – die KI sucht passende Songs aus' },
];

export interface CommandSetting {
  readonly enabled: boolean;
  readonly role: ChatRole;
  /** Eigene Zusatz-Namen ohne „!“. */
  readonly aliases: readonly string[];
}

export interface ChatSettings {
  readonly prefix: string;
  /** Nimmt der Chat gerade Wünsche an? (!sron / !sroff) */
  readonly requestsOpen: boolean;
  /** So viele Stimmen braucht !voteskip. */
  readonly voteskipNeeded: number;
  /** Antwortet der Bot im Chat? Aus = nur still ausführen. */
  readonly replies: boolean;
  /** Wartezeit zwischen zwei !sr derselben Person in Sekunden (0 = keine, Mods ausgenommen). */
  readonly cooldownSeconds: number;
  readonly commands: Readonly<Record<CommandId, CommandSetting>>;
}

const DEFAULT_VOTESKIP = 3;
const MAX_PREFIX = 3;
const MAX_ALIASES = 5;
const MAX_ALIAS_LENGTH = 25;
const MAX_VOTESKIP = 100;
const MAX_COOLDOWN = 3600;

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  prefix: '!',
  requestsOpen: true,
  voteskipNeeded: DEFAULT_VOTESKIP,
  replies: true,
  cooldownSeconds: 0,
  commands: Object.fromEntries(COMMANDS.map((command): [CommandId, CommandSetting] => [command.id, { enabled: true, role: command.role, aliases: [] }])) as Record<CommandId, CommandSetting>,
};

/*
 * Erlaubter Befehlsname: Buchstaben, Ziffern, Unterstrich.
 * Matches: "songrequest", "sr2"
 * Rejects: "sr!", "mein befehl"
 * https://regex101.com/?regex=%5E%5Ba-z0-9_%5D%2B%24
 */
const NAME_PATTERN = /^[a-z0-9_]+$/;

/*
 * Leerraum zwischen Wörtern.
 * Matches: "  " in "!sr  test"
 * Rejects: "x"
 * https://regex101.com/?regex=%5Cs%2B
 */
const SPACES = /\s+/;

const isRole = (value: unknown): value is ChatRole => typeof value === 'string' && (CHAT_ROLES as readonly string[]).includes(value);

/** Unvollständige oder fremde Eingaben auf gültige Einstellungen bringen. */
export function sanitizeChatSettings(input: unknown): ChatSettings {
  const raw = (input ?? {}) as Partial<Record<keyof ChatSettings, unknown>>;
  const prefix = typeof raw.prefix === 'string' && raw.prefix.trim() ? raw.prefix.trim().slice(0, MAX_PREFIX) : DEFAULT_CHAT_SETTINGS.prefix;
  const votes = Number(raw.voteskipNeeded);
  const commandsIn = (raw.commands ?? {}) as Partial<Record<CommandId, Partial<CommandSetting>>>;
  const commands = Object.fromEntries(
    COMMANDS.map((command): [CommandId, CommandSetting] => {
      const given = commandsIn[command.id] ?? {};
      const aliases = Array.isArray(given.aliases)
        ? given.aliases
            .map((alias) => String(alias).trim().toLowerCase().replace(prefix, ''))
            .filter((alias) => alias.length > 0 && alias.length <= MAX_ALIAS_LENGTH && NAME_PATTERN.test(alias))
            .slice(0, MAX_ALIASES)
        : [];
      return [command.id, { enabled: given.enabled !== false, role: isRole(given.role) ? given.role : command.role, aliases }];
    }),
  ) as Record<CommandId, CommandSetting>;
  return {
    prefix,
    requestsOpen: raw.requestsOpen !== false,
    voteskipNeeded: Number.isInteger(votes) && votes >= 1 ? Math.min(votes, MAX_VOTESKIP) : DEFAULT_VOTESKIP,
    replies: raw.replies !== false,
    cooldownSeconds: Math.min(MAX_COOLDOWN, Math.max(0, Math.round(Number(raw.cooldownSeconds) || 0))),
    commands,
  };
}

export function roleAtLeast(role: ChatRole, needed: ChatRole): boolean {
  return CHAT_ROLES.indexOf(role) >= CHAT_ROLES.indexOf(needed);
}

export interface ParsedCommand {
  readonly id: CommandId;
  readonly name: string;
  readonly args: string;
}

/** Erkennt einen Befehl am Anfang der Nachricht (Standard-Namen und eigene Zusatz-Namen). */
export function parseChatCommand(text: string, settings: ChatSettings): ParsedCommand | undefined {
  const trimmed = text.trim();
  if (!trimmed.startsWith(settings.prefix)) return undefined;
  const [head = '', ...rest] = trimmed.slice(settings.prefix.length).split(SPACES);
  const name = head.toLowerCase();
  if (!name) return undefined;
  const command = COMMANDS.find((info) => info.names.includes(name) || settings.commands[info.id].aliases.includes(name));
  if (!command || !settings.commands[command.id].enabled) return undefined;
  return { id: command.id, name, args: rest.join(' ').trim() };
}
