import type { FastifyInstance } from 'fastify';
import { LinkInputError, type LinkService } from '../link.ts';

const HTTP_BAD_REQUEST = 400;

export async function linkRoutes(app: FastifyInstance, deps: { readonly link: LinkService; readonly publicUrl: string }): Promise<void> {
  const { link, publicUrl } = deps;
  // Dashboard (angemeldet)
  app.get('/api/link', async () => ({ ...link.settings(), url: publicUrl }));
  app.post<{ Body: { enabled?: unknown } }>('/api/link', async (request) => ({ ...link.setEnabled(request.body?.enabled === true), url: publicUrl }));
  app.post('/api/link/renew', async () => ({ ...link.renew(), url: publicUrl }));

  // Für Moin_Julia (Schlüssel im Authorization-Header, geprüft im onRequest-Hook)
  app.get('/api/ext/status', async () => link.status());
  app.post<{ Body: Record<string, unknown> }>('/api/ext/chat', async (request, reply) => {
    try {
      return await link.chat(request.body ?? {});
    } catch (err) {
      if (err instanceof LinkInputError) return reply.code(HTTP_BAD_REQUEST).send({ error: err.message });
      throw err;
    }
  });
}
