import type { FastifyInstance } from 'fastify';
import { isProviderId } from '@moinbeats/core';
import { ProviderError } from '../providers/types.ts';
import type { ProviderRegistry } from '../providers/registry.ts';

const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;

interface SaveBody {
  readonly enabled?: unknown;
  readonly values?: unknown;
  readonly clear?: unknown;
}

export async function providerRoutes(app: FastifyInstance, providers: ProviderRegistry): Promise<void> {
  app.get('/api/providers', async () => ({
    providers: providers.publicList(),
    defaultSearch: providers.defaultSearch(),
    searchOrder: providers.searchOrder(),
  }));

  app.post<{ Params: { id: string }; Body: SaveBody }>('/api/providers/:id', async (request, reply) => {
    const { id } = request.params;
    if (!isProviderId(id) || id === 'local') return reply.code(HTTP_NOT_FOUND).send({ error: 'Unbekannter Anbieter.' });
    const body = request.body ?? {};
    const values = typeof body.values === 'object' && body.values !== null ? (body.values as Record<string, unknown>) : {};
    const clear = Array.isArray(body.clear) ? body.clear.filter((k): k is string => typeof k === 'string') : [];
    try {
      providers.save(id, body.enabled === true, values, clear);
    } catch (err) {
      if (err instanceof ProviderError) return reply.code(HTTP_BAD_REQUEST).send({ error: err.message });
      throw err;
    }
    return { providers: providers.publicList(), searchOrder: providers.searchOrder() };
  });

  app.post<{ Body: { provider?: unknown } }>('/api/providers-default', async (request) => {
    providers.setDefaultSearch(typeof request.body?.provider === 'string' ? request.body.provider : 'auto');
    return { defaultSearch: providers.defaultSearch(), searchOrder: providers.searchOrder() };
  });

  /** Ausprobieren: Suchbegriff oder Link auflösen, ohne etwas hinzuzufügen. */
  app.post<{ Body: { text?: unknown } }>('/api/providers-test', async (request, reply) => {
    const result = await providers.resolveText(typeof request.body?.text === 'string' ? request.body.text : '');
    return result.track ? { track: result.track } : reply.code(HTTP_BAD_REQUEST).send({ error: result.error });
  });
}
