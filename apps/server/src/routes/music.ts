import type { FastifyInstance, FastifyReply } from 'fastify';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { DEFAULT_RULES, parseMusicLink, providerInfo, type QueueRules, type Track } from '@moinbeats/core';
import { entryToTrack, type LibraryService } from '../library.ts';
import { clampVolume, type PlayerCommand, type PlayerHub } from '../player.ts';
import type { QueueService } from '../queue.ts';

export interface MusicDeps {
  readonly queue: QueueService;
  readonly library: LibraryService;
  readonly player: PlayerHub;
}

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const PING_MS = 25_000;
const RULE_LIMIT = 1000;
const BLOCKED_LIMIT = 500;

/*
 * Erlaubte Namen gespeicherter Musikdateien: 16 Hex-Zeichen plus Endung.
 * Matches: "0123456789abcdef.mp3"
 * Rejects: "../geheim.txt", "abc.mp3"
 * https://regex101.com/?regex=%5E%5B0-9a-f%5D%7B16%7D%5C.%5Ba-z0-9%5D%7B2%2C5%7D%24
 */
const MEDIA_FILE = /^[0-9a-f]{16}\.[a-z0-9]{2,5}$/;

const fail = (reply: FastifyReply, status: number, error: string): FastifyReply => reply.code(status).send({ error });

const toInt = (value: unknown, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(RULE_LIMIT, Math.max(0, Math.round(n))) : fallback;
};

export function sanitizeRules(input: Partial<Record<keyof QueueRules, unknown>>): QueueRules {
  const blocked = Array.isArray(input.blocked) ? input.blocked : [];
  return {
    maxPerUser: toInt(input.maxPerUser, DEFAULT_RULES.maxPerUser),
    maxMinutes: toInt(input.maxMinutes, DEFAULT_RULES.maxMinutes),
    maxQueue: toInt(input.maxQueue, DEFAULT_RULES.maxQueue),
    noDuplicates: input.noDuplicates === true,
    blockExplicit: input.blockExplicit === true,
    blocked: blocked
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .slice(0, BLOCKED_LIMIT),
  };
}

const COMMANDS: Readonly<Record<string, (value: unknown) => PlayerCommand>> = {
  pause: () => ({ type: 'pause' }),
  play: () => ({ type: 'play' }),
  volume: (value) => ({ type: 'volume', value: clampVolume(Number(value)) }),
};

export function parseCommand(type: unknown, value: unknown): PlayerCommand | undefined {
  const make = typeof type === 'string' && Object.hasOwn(COMMANDS, type) ? COMMANDS[type] : undefined;
  return make?.(value);
}

/** Text aus dem Dashboard (Link oder Suchbegriff) in einen Song verwandeln. */
export function resolveText(text: string, library: LibraryService): { track?: Track; error?: string } {
  const link = parseMusicLink(text);
  if (link) return { error: `${providerInfo(link.provider).name} ist noch nicht verbunden.` };
  const hit = library.list(text)[0];
  return hit ? { track: entryToTrack(hit) } : { error: `Nichts gefunden für „${text}“.` };
}

export async function musicRoutes(app: FastifyInstance, deps: MusicDeps): Promise<void> {
  const { queue, library, player } = deps;
  const snapshot = () => ({ items: queue.list() });

  // --- Warteschlange (Dashboard) ---
  app.get('/api/queue', async () => ({ items: queue.list(), history: queue.history(), rules: queue.rules() }));

  app.post<{ Body: { text?: unknown; provider?: unknown; trackId?: unknown } }>('/api/queue/add', async (request, reply) => {
    const body = request.body ?? {};
    const fromLibrary = body.provider === 'local' && typeof body.trackId === 'string' ? library.get(body.trackId) : undefined;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const resolved = fromLibrary ? { track: entryToTrack(fromLibrary) } : resolveText(text, library);
    if (!resolved.track) return fail(reply, HTTP_BAD_REQUEST, resolved.error ?? 'Bitte Link oder Suchbegriff eingeben.');
    const result = queue.add(resolved.track, { name: 'Streamer', source: 'web' }, true);
    return result.ok ? { item: result.item } : fail(reply, HTTP_BAD_REQUEST, result.error);
  });

  app.post<{ Params: { id: string; action: string } }>('/api/queue/:id/:action', async (request, reply) => {
    const id = Number(request.params.id);
    const actions: Record<string, () => boolean> = {
      remove: () => queue.remove(id),
      up: () => queue.move(id, -1),
      down: () => queue.move(id, 1),
      front: () => queue.toFront(id),
    };
    const run = actions[request.params.action];
    if (!run) return fail(reply, HTTP_NOT_FOUND, 'Unbekannte Aktion.');
    return run() ? { ok: true } : fail(reply, HTTP_BAD_REQUEST, 'Das ging nicht – ist der Wunsch noch offen?');
  });

  app.post('/api/queue/skip', async () => ({ current: queue.next('skipped') ?? null }));
  app.post('/api/queue/start', async () => ({ current: queue.ensurePlaying() ?? null }));
  app.post('/api/queue/clear', async () => ({ removed: queue.clear() }));

  app.post<{ Body: Partial<Record<keyof QueueRules, unknown>> }>('/api/queue/rules', async (request) => {
    const rules = sanitizeRules(request.body ?? {});
    queue.setRules(rules);
    return { rules };
  });

  // --- Player steuern (Dashboard) ---
  app.get('/api/player', async () => ({ key: player.key(), state: player.state() }));
  app.post('/api/player/key', async () => ({ key: player.renewKey() }));
  app.post<{ Body: { type?: unknown; value?: unknown } }>('/api/player/command', async (request, reply) => {
    const command = parseCommand(request.body?.type, request.body?.value);
    if (!command) return fail(reply, HTTP_BAD_REQUEST, 'Unbekannter Befehl.');
    player.command(command);
    return { state: player.state() };
  });

  // --- Eigene Musik ---
  app.get<{ Querystring: { q?: string } }>('/api/library', async (request) => ({ entries: library.list(request.query.q ?? '') }));

  app.post('/api/library', async (request, reply) => {
    // Teile nacheinander verarbeiten – ein Upload-Stream muss fertig gelesen sein, bevor der nächste kommt.
    const results = await Array.fromAsync(request.files(), async (part) => {
      const file = library.newFileName(part.filename);
      if (!file) {
        part.file.resume();
        return { skipped: `${part.filename} (Format nicht unterstützt)` };
      }
      const path = join(library.dir, file);
      await pipeline(part.file, createWriteStream(path));
      if (part.file.truncated) {
        await rm(path, { force: true });
        return { skipped: `${part.filename} (zu groß)` };
      }
      return { entry: await library.register(file, part.filename) };
    });
    const added = results.flatMap((r) => (r.entry ? [r.entry] : []));
    const skipped = results.flatMap((r) => (r.skipped ? [r.skipped] : []));
    if (added.length === 0 && skipped.length > 0) return fail(reply, HTTP_BAD_REQUEST, `Nicht übernommen: ${skipped.join(', ')}`);
    return { added, skipped };
  });

  app.post<{ Params: { id: string } }>('/api/library/:id/delete', async (request, reply) =>
    library.remove(request.params.id) ? { ok: true } : fail(reply, HTTP_NOT_FOUND, 'Datei nicht gefunden.'),
  );

  // --- Player-Fenster (mit Schlüssel) ---
  app.get('/api/play/state', async () => ({ items: queue.list(), state: player.state() }));
  app.post('/api/play/start', async () => ({ current: queue.ensurePlaying() ?? null }));
  app.post<{ Body: { id?: unknown; skipped?: unknown } }>('/api/play/ended', async (request) => {
    const current = queue.current();
    // Nur weiterschalten, wenn der gemeldete Song noch der aktuelle ist (verhindert doppeltes Weiterspringen).
    if (current && current.id === Number(request.body?.id)) queue.next(request.body?.skipped === true ? 'skipped' : 'played');
    return { current: queue.current() ?? null };
  });
  app.post<{ Body: { paused?: unknown; volume?: unknown; positionMs?: unknown } }>('/api/play/report', async (request) => {
    const body = request.body ?? {};
    player.report({
      paused: body.paused === true,
      volume: clampVolume(Number(body.volume)),
      positionMs: Math.max(0, Number(body.positionMs) || 0),
    });
    return { ok: true };
  });

  app.get<{ Params: { file: string } }>('/media/:file', async (request, reply) => {
    if (!MEDIA_FILE.test(request.params.file)) return fail(reply, HTTP_NOT_FOUND, 'Nicht gefunden.');
    return reply.sendFile(request.params.file, library.dir);
  });

  // --- Live-Ereignisse (Server-Sent Events) ---
  app.get('/api/events', (request, reply) => {
    reply.hijack();
    reply.raw.writeHead(HTTP_OK, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const send = (event: string, data: unknown): void => {
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const onQueue = (): void => send('queue', snapshot());
    const onCommand = (command: PlayerCommand): void => send('command', command);
    const onState = (state: unknown): void => send('player', state);
    queue.on('change', onQueue);
    player.on('command', onCommand);
    player.on('state', onState);
    const ping = setInterval(() => reply.raw.write(': ping\n\n'), PING_MS);
    request.raw.on('close', () => {
      clearInterval(ping);
      queue.off('change', onQueue);
      player.off('command', onCommand);
      player.off('state', onState);
    });
    onQueue();
    onState(player.state());
  });
}
