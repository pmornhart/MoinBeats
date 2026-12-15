import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROVIDERS } from '@moinbeats/core';
import type { Db } from './db.ts';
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
  /** Cookie nur über HTTPS senden. */
  readonly secureCookies?: boolean;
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

interface Credentials {
  readonly password?: unknown;
  readonly code?: unknown;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { db } = options;
  const app = Fastify({ logger: false, trustProxy: true, bodyLimit: BODY_LIMIT_BYTES });
  const limiter = new LoginLimiter();
  await app.register(cookie);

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
  const OPEN_ROUTES = new Set(['/api/health', '/api/status', '/api/setup', '/api/login']);
  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    if (!path.startsWith('/api/') || OPEN_ROUTES.has(path)) return;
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

  app.get('/api/providers', async () => ({ providers: PROVIDERS }));

  if (options.webDir && existsSync(join(options.webDir, 'index.html'))) {
    const indexHtml = readFileSync(join(options.webDir, 'index.html'), 'utf8');
    await app.register(fastifyStatic, { root: options.webDir, wildcard: false });
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/')) return reply.code(HTTP_NOT_FOUND).send({ error: 'Nicht gefunden.' });
      return reply.type('text/html').send(indexHtml);
    });
  }

  return app;
}
