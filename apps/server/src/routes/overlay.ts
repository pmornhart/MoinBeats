import type { FastifyInstance } from 'fastify';
import type { OverlayService } from '../overlay.ts';

export async function overlayRoutes(app: FastifyInstance, deps: { readonly overlay: OverlayService }): Promise<void> {
  const { overlay } = deps;
  app.get('/api/overlay', async () => ({ settings: overlay.settings() }));
  app.post<{ Body: Record<string, unknown> }>('/api/overlay/settings', async (request) => ({ settings: overlay.save(request.body ?? {}) }));
  // Für die Browser-Quelle in OBS: mit Player-Schlüssel statt Anmeldung.
  app.get('/api/play/overlay', async () => overlay.snapshot());
}
