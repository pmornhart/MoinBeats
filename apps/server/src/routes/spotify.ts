import type { FastifyInstance } from 'fastify';
import { ProviderError } from '../providers/types.ts';
import type { SpotifyClient } from '../providers/spotify.ts';
import type { SpotifyConductor } from '../spotify-conductor.ts';

export interface SpotifyDeps {
  readonly client: SpotifyClient;
  readonly conductor: SpotifyConductor;
  readonly publicUrl: string;
}

const HTTP_BAD_REQUEST = 400;

export async function spotifyRoutes(app: FastifyInstance, deps: SpotifyDeps): Promise<void> {
  const { client, conductor } = deps;
  const redirectUri = `${deps.publicUrl}/api/spotify/callback`;
  const back = (result: string): string => `/anbieter?spotify=${encodeURIComponent(result)}`;

  app.get('/api/spotify', async () => {
    const tokens = client.tokens();
    return {
      connected: tokens !== undefined,
      userName: tokens?.userName ?? '',
      premium: tokens?.premium ?? false,
      redirectUri,
      error: conductor.lastError,
    };
  });

  app.get('/api/spotify/connect', async (_request, reply) => {
    try {
      return reply.redirect(client.authorizeUrl(redirectUri));
    } catch (err) {
      if (err instanceof ProviderError) return reply.redirect(back(err.message));
      throw err;
    }
  });

  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>('/api/spotify/callback', async (request, reply) => {
    const { code, state, error } = request.query;
    if (error) return reply.redirect(back(error === 'access_denied' ? 'Du hast die Verbindung abgebrochen.' : `Spotify meldet: ${error}`));
    if (!code || !state) return reply.redirect(back('Spotify hat keinen Code geschickt.'));
    try {
      await client.finishLogin(state, code, redirectUri);
      return reply.redirect(back('ok'));
    } catch (err) {
      return reply.redirect(back(err instanceof ProviderError ? err.message : 'Spotify ist gerade nicht erreichbar.'));
    }
  });

  app.post('/api/spotify/disconnect', async () => {
    client.disconnect();
    return { ok: true };
  });

  app.post('/api/spotify/check', async (_request, reply) => {
    try {
      const playback = await client.playback();
      return { playback: playback ?? null };
    } catch (err) {
      return reply.code(HTTP_BAD_REQUEST).send({ error: err instanceof ProviderError ? err.message : 'Spotify ist gerade nicht erreichbar.' });
    }
  });
}
