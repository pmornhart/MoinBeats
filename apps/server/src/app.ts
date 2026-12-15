import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Db } from './db.ts';
import { LibraryService } from './library.ts';
import { PlayerHub } from './player.ts';
import { QueueService } from './queue.ts';
import { musicRoutes } from './routes/music.ts';
import { providerRoutes } from './routes/providers.ts';
import { ProviderRegistry, localAdapter } from './providers/registry.ts';
import { youtubeAdapter } from './providers/youtube.ts';
import { SpotifyClient, spotifyAdapter } from './providers/spotify.ts';
import { SpotifyConductor } from './spotify-conductor.ts';
import { AppleMusicClient, appleAdapter } from './providers/apple.ts';
import { deezerAdapter, soundcloudAdapter, tidalAdapter } from './providers/web-embeds.ts';
import { spotifyRoutes } from './routes/spotify.ts';
import { chatRoutes } from './routes/chat.ts';
import { ChatHub } from './chat/hub.ts';
import { DesktopHub } from './desktop.ts';
import { desktopRoutes } from './routes/desktop.ts';
import { OverlayService } from './overlay.ts';
import { overlayRoutes } from './routes/overlay.ts';
import { SystemService } from './system.ts';
import { systemRoutes } from './routes/system.ts';
import { LinkService } from './link.ts';
import { linkRoutes } from './routes/link.ts';
import { DjService } from './dj.ts';
import { djRoutes } from './routes/dj.ts';
import type { FetchFn } from './providers/types.ts';
import {
  LoginLimiter,
  MIN_PASSWORD_LENGTH,
  SESSION_MS,
  checkPassword,
  createSession,
  deleteAllSessions,
  deleteSession,
  isSetUp,
  isValidSession,
  sameText,
  setPassword,
} from './auth.ts';

export interface AppOptions {
  readonly db: Db;
  readonly setupCode: string;
  readonly version: string;
  /** Ordner mit der gebauten Webseite (apps/web/dist). Fehlt er, gibt es nur die API. */
  readonly webDir?: string;
  /** Ordner für hochgeladene Musik. */
  readonly musicDir: string;
  /** Öffentliche Adresse ohne / am Ende (für Rückleitungen von Spotify & Co.). */
  readonly publicUrl: string;
  /** Hintergrund-Aufgaben (Spotify abfragen) starten – in Tests aus. */
  readonly background?: boolean;
  /** Für Tests: eigener fetch für Anfragen an Musik-Anbieter. */
  readonly fetchFn?: FetchFn;
  /** Cookie nur über HTTPS senden. */
  readonly secureCookies?: boolean;
  /** Datenordner (Update-Protokoll, Update-Anforderung). Standard: Elternordner von musicDir. */
  readonly dataDir?: string;
  /** Installationsart aus MB_INSTALL (lxc, docker) – schaltet den Update-Knopf frei. */
  readonly install?: string;
  /** Für Tests: woher die neueste Versionsnummer kommt. */
  readonly versionUrl?: string;
}

export const SESSION_COOKIE = 'mb_session';
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;
const HTTP_NOT_FOUND = 404;
const BODY_LIMIT_BYTES = 1_048_576;
const HTTP_TOO_MANY = 429;
const MS_PER_SECOND = 1000;
const MAX_UPLOAD_BYTES = 100 * 1_048_576;
const MAX_UPLOAD_FILES = 50;

/** Routen, die das Player-/Overlay-Fenster mit dem geheimen Schlüssel statt einer Anmeldung nutzen darf. */
const KEY_PREFIXES = ['/api/play/', '/api/events', '/media/'];

interface Credentials {
  readonly password?: unknown;
  readonly code?: unknown;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export interface MoinBeatsApp {
  readonly app: FastifyInstance;
  readonly queue: QueueService;
  readonly library: LibraryService;
  readonly player: PlayerHub;
  readonly providers: ProviderRegistry;
  readonly spotify: SpotifyClient;
  readonly conductor: SpotifyConductor;
  readonly chat: ChatHub;
  readonly desktop: DesktopHub;
  readonly dj: DjService;
  readonly overlay: OverlayService;
  readonly link: LinkService;
}

export async function buildApp(options: AppOptions): Promise<MoinBeatsApp> {
  const { db } = options;
  const app = Fastify({ logger: false, trustProxy: true, bodyLimit: BODY_LIMIT_BYTES });
  const limiter = new LoginLimiter();
  const queue = new QueueService(db);
  const library = new LibraryService(db, options.musicDir);
  const player = new PlayerHub(db);
  // Spotify braucht seine eigenen Einstellungen; die Registry gibt es erst danach, darum über eine Funktion.
  const spotifySettings = (): ReturnType<ProviderRegistry['settings']> => providers.settings('spotify');
  const spotify = new SpotifyClient(db, spotifySettings, options.fetchFn);
  const apple = new AppleMusicClient(() => providers.settings('applemusic'), options.fetchFn);
  const providers: ProviderRegistry = new ProviderRegistry(db, [
    localAdapter(library),
    youtubeAdapter(options.fetchFn),
    spotifyAdapter(spotify),
    appleAdapter(apple),
    deezerAdapter(options.fetchFn),
    tidalAdapter(options.fetchFn),
    soundcloudAdapter(options.fetchFn),
  ]);
  const conductor = new SpotifyConductor(queue, spotify, player);
  if (options.background) conductor.start();
  const desktop = new DesktopHub();
  const dj = new DjService(db, queue, providers, options.fetchFn);
  const chat = new ChatHub(db, queue, providers, player, desktop, options.fetchFn, dj);
  if (options.background) chat.start();
  const overlay = new OverlayService(db, queue, player, desktop, chat.commands);
  const link = new LinkService(db, chat, overlay, options.version);
  app.addHook('onClose', async () => {
    conductor.stop();
    chat.stop();
  });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_UPLOAD_FILES } });
  // Nur für reply.sendFile (Musikdateien); ausgeliefert wird über eigene Routen mit Schlüssel-Prüfung.
  await app.register(fastifyStatic, { root: options.musicDir, serve: false });

  const startSession = (reply: FastifyReply): void => {
    reply.setCookie(SESSION_COOKIE, createSession(db), {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: options.secureCookies ?? false,
      maxAge: SESSION_MS / MS_PER_SECOND,
    });
  };

  const loggedIn = (request: FastifyRequest): boolean => isValidSession(db, request.cookies[SESSION_COOKIE]);

  /** Alles unter /api außer den offenen Routen braucht eine Anmeldung. */
  const OPEN_ROUTES = new Set(['/api/health', '/api/status', '/api/setup', '/api/login', '/api/chat/kick/webhook']);
  const hasKey = (request: FastifyRequest): boolean => {
    const key = (request.query as { key?: unknown } | undefined)?.key;
    return typeof key === 'string' && sameText(key, player.key());
  };
  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    const protectedPath = path.startsWith('/api/') || path.startsWith('/media/');
    if (!protectedPath || OPEN_ROUTES.has(path)) return;
    // Moin_Julia & Co. melden sich nur mit dem Anbindungs-Schlüssel an.
    if (path.startsWith('/api/ext/')) {
      if (!link.authorized(request.headers.authorization)) await reply.code(HTTP_UNAUTHORIZED).send({ error: 'Schlüssel fehlt oder ist falsch (MoinBeats → Chat & Befehle → Moin_Julia).' });
      return;
    }
    if (KEY_PREFIXES.some((prefix) => path.startsWith(prefix)) && hasKey(request)) return;
    if (!loggedIn(request)) await reply.code(HTTP_UNAUTHORIZED).send({ error: 'Bitte anmelden.' });
  });

  app.get('/api/health', async () => ({ ok: true, version: options.version }));

  app.get('/api/status', async (request) => ({
    version: options.version,
    setUp: isSetUp(db),
    loggedIn: loggedIn(request),
  }));

  app.post<{ Body: Credentials }>('/api/setup', async (request, reply) => {
    if (isSetUp(db)) return reply.code(HTTP_CONFLICT).send({ error: 'MoinBeats ist schon eingerichtet.' });
    if (limiter.blocked(request.ip)) return reply.code(HTTP_TOO_MANY).send({ error: 'Zu viele Versuche. Bitte warte 15 Minuten.' });
    const code = text(request.body?.code).trim().toUpperCase();
    if (!sameText(code, options.setupCode.toUpperCase())) {
      limiter.fail(request.ip);
      return reply.code(HTTP_FORBIDDEN).send({ error: 'Der Einrichtungs-Code stimmt nicht.' });
    }
    const password = text(request.body?.password);
    if (password.length < MIN_PASSWORD_LENGTH) {
      return reply.code(HTTP_BAD_REQUEST).send({ error: `Das Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.` });
    }
    setPassword(db, password);
    limiter.reset(request.ip);
    startSession(reply);
    return { ok: true };
  });

  app.post<{ Body: Credentials }>('/api/login', async (request, reply) => {
    if (limiter.blocked(request.ip)) return reply.code(HTTP_TOO_MANY).send({ error: 'Zu viele Versuche. Bitte warte 15 Minuten.' });
    if (!checkPassword(db, text(request.body?.password))) {
      limiter.fail(request.ip);
      return reply.code(HTTP_UNAUTHORIZED).send({ error: 'Falsches Passwort.' });
    }
    limiter.reset(request.ip);
    startSession(reply);
    return { ok: true };
  });

  app.post('/api/logout', async (request, reply) => {
    deleteSession(db, request.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.post<{ Body: { current?: unknown; next?: unknown } }>('/api/password', async (request, reply) => {
    if (!checkPassword(db, text(request.body?.current))) return reply.code(HTTP_FORBIDDEN).send({ error: 'Das alte Passwort stimmt nicht.' });
    const next = text(request.body?.next);
    if (next.length < MIN_PASSWORD_LENGTH) {
      return reply.code(HTTP_BAD_REQUEST).send({ error: `Das Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.` });
    }
    setPassword(db, next);
    deleteAllSessions(db);
    startSession(reply);
    return { ok: true };
  });

  await providerRoutes(app, providers);
  await spotifyRoutes(app, { client: spotify, conductor, publicUrl: options.publicUrl });
  await chatRoutes(app, { hub: chat, publicUrl: options.publicUrl });
  await desktopRoutes(app, { desktop, player });
  await djRoutes(app, { dj });
  await overlayRoutes(app, { overlay });
  const system = new SystemService({
    version: options.version,
    dataDir: options.dataDir ?? dirname(options.musicDir),
    install: options.install,
    versionUrl: options.versionUrl,
    fetchFn: options.fetchFn,
  });
  await systemRoutes(app, { system });
  await linkRoutes(app, { link, publicUrl: options.publicUrl });
  /** Developer-Token für MusicKit im Browser (Dashboard und Player-Fenster). */
  const appleToken = async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      return { token: apple.developerToken(), storefront: apple.storefront(), version: options.version };
    } catch (err) {
      return reply.code(HTTP_BAD_REQUEST).send({ error: err instanceof Error ? err.message : 'Apple Music ist nicht eingerichtet.' });
    }
  };
  app.get('/api/apple/token', appleToken);
  app.get('/api/play/apple-token', appleToken);
  await musicRoutes(app, { queue, library, player, providers });

  if (options.webDir && existsSync(join(options.webDir, 'index.html'))) {
    const indexHtml = readFileSync(join(options.webDir, 'index.html'), 'utf8');
    await app.register(fastifyStatic, { root: options.webDir, wildcard: false, decorateReply: false });
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/')) return reply.code(HTTP_NOT_FOUND).send({ error: 'Nicht gefunden.' });
      return reply.type('text/html').send(indexHtml);
    });
  }

  return { app, queue, library, player, providers, spotify, conductor, chat, desktop, dj, overlay, link };
}
