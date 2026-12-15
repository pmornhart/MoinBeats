import type { FastifyInstance } from 'fastify';
import type { SystemService } from '../system.ts';

const HTTP_BAD_REQUEST = 400;

export async function systemRoutes(app: FastifyInstance, deps: { readonly system: SystemService }): Promise<void> {
  const { system } = deps;
  app.get<{ Querystring: { neu?: string } }>('/api/system', async (request) => system.status(request.query.neu === '1'));
  app.post('/api/system/update', async (_request, reply) => {
    try {
      system.requestUpdate();
      return { ok: true };
    } catch (err) {
      return reply.code(HTTP_BAD_REQUEST).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
