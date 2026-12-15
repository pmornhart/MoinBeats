import type { FastifyInstance } from 'fastify';
import type { DjService } from '../dj.ts';
import { ProviderError } from '../providers/types.ts';

const HTTP_BAD_REQUEST = 400;
const WEB_SONGS = 5;

export async function djRoutes(app: FastifyInstance, deps: { readonly dj: DjService }): Promise<void> {
  const { dj } = deps;
  app.get('/api/dj', async () => ({ settings: dj.publicSettings() }));

  app.post<{ Body: Record<string, unknown> }>('/api/dj/settings', async (request) => {
    dj.save(request.body ?? {});
    return { settings: dj.publicSettings() };
  });

  app.post<{ Body: { prompt?: unknown; count?: unknown } }>('/api/dj/play', async (request, reply) => {
    try {
      const count = Number(request.body?.count) || WEB_SONGS;
      return await dj.play(String(request.body?.prompt ?? ''), count, 'KI-DJ');
    } catch (err) {
      if (err instanceof ProviderError) return reply.code(HTTP_BAD_REQUEST).send({ error: err.message });
      throw err;
    }
  });
}
