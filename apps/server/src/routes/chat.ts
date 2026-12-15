import type { FastifyInstance } from 'fastify';
import { CHAT_ROLES, COMMANDS, type ChatRole } from '@moinbeats/core';
import type { ChatHub } from '../chat/hub.ts';
import type { PlatformAccount } from '../chat/oauth.ts';
import { ProviderError } from '../providers/types.ts';

const HTTP_BAD_REQUEST = 400;
const MAX_TEST_TEXT = 500;
const MAX_TEST_NAME = 25;

type Platform = 'twitch' | 'kick';

const publicAccount = (account: PlatformAccount & { state: string; error: string }) => {
  const config = account.config();
  return {
    clientId: config.clientId,
    hasSecret: config.clientSecret.length > 0,
    channel: config.channel,
    connectedAs: config.tokens?.login ?? '',
    state: account.state,
    error: account.error,
  };
};

export async function chatRoutes(app: FastifyInstance, deps: { readonly hub: ChatHub; readonly publicUrl: string }): Promise<void> {
  const { hub } = deps;
  const redirect = (platform: Platform): string => `${deps.publicUrl}/api/chat/${platform}/callback`;
  const back = (platform: Platform, result: string): string => `/befehle?${platform}=${encodeURIComponent(result)}`;
  const accounts = { twitch: hub.twitch, kick: hub.kick } as const;

  app.get('/api/chat', async () => ({
    settings: hub.commands.settings(),
    commands: COMMANDS,
    twitch: { ...publicAccount(hub.twitch), redirectUri: redirect('twitch') },
    kick: { ...publicAccount(hub.kick), redirectUri: redirect('kick'), webhookUrl: `${deps.publicUrl}/api/chat/kick/webhook`, lastEventAt: hub.kick.lastEventAt },
    log: hub.log,
  }));

  app.post<{ Body: unknown }>('/api/chat/settings', async (request) => ({ settings: hub.commands.saveSettings(request.body) }));

  app.post<{ Body: { user?: unknown; role?: unknown; text?: unknown } }>('/api/chat/test', async (request, reply) => {
    const text = typeof request.body?.text === 'string' ? request.body.text.slice(0, MAX_TEST_TEXT) : '';
    const user = typeof request.body?.user === 'string' && request.body.user.trim() ? request.body.user.trim().slice(0, MAX_TEST_NAME) : 'Testzuschauer';
    const role = (CHAT_ROLES as readonly string[]).includes(String(request.body?.role)) ? (request.body?.role as ChatRole) : 'viewer';
    if (!text) return reply.code(HTTP_BAD_REQUEST).send({ error: 'Bitte eine Nachricht eingeben.' });
    const answer = await hub.receive({ platform: 'test', user, role, text });
    return { reply: answer ?? null };
  });

  for (const platform of ['twitch', 'kick'] as const) {
    const account = accounts[platform];
    const restart = async (): Promise<void> => {
      if (platform === 'twitch') hub.twitch.start();
      else await hub.kick.start();
    };

    app.post<{ Body: { clientId?: unknown; clientSecret?: unknown; channel?: unknown } }>(`/api/chat/${platform}`, async (request) => {
      account.saveApp(request.body ?? {});
      await restart();
      return { ok: true };
    });

    app.get(`/api/chat/${platform}/connect`, async (_request, reply) => {
      try {
        return reply.redirect(account.authorizeUrl(redirect(platform)));
      } catch (err) {
        if (err instanceof ProviderError) return reply.redirect(back(platform, err.message));
        throw err;
      }
    });

    app.get<{ Querystring: { code?: string; state?: string; error?: string } }>(`/api/chat/${platform}/callback`, async (request, reply) => {
      const { code, state, error } = request.query;
      if (error) return reply.redirect(back(platform, error === 'access_denied' ? 'Du hast die Verbindung abgebrochen.' : `Fehler: ${error}`));
      if (!code || !state) return reply.redirect(back(platform, 'Es kam kein Anmelde-Code zurück.'));
      try {
        await account.finishLogin(state, code, redirect(platform), (access) => account.whoAmI(access));
        await restart();
        return reply.redirect(back(platform, 'ok'));
      } catch (err) {
        return reply.redirect(back(platform, err instanceof ProviderError ? err.message : 'Anmeldung fehlgeschlagen, bitte nochmal.'));
      }
    });

    app.post(`/api/chat/${platform}/disconnect`, async () => {
      account.stop();
      account.disconnect();
      return { ok: true };
    });
  }

  // Kick-Webhook: öffentlich (Kick schickt ihn), geprüft wird die Signatur. Roh-Text für die Prüfung.
  await app.register(async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => done(null, body));
    scope.post('/api/chat/kick/webhook', async (request, reply) => {
      const header = (name: string): string => String(request.headers[name] ?? '');
      const status = await hub.kick.webhook({
        messageId: header('kick-event-message-id'),
        timestamp: header('kick-event-message-timestamp'),
        signature: header('kick-event-signature'),
        type: header('kick-event-type'),
        body: typeof request.body === 'string' ? request.body : '',
      });
      return reply.code(status).send({ ok: status < HTTP_BAD_REQUEST });
    });
  });
}
