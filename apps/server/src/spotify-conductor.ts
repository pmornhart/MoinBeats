import type { QueueItem } from '@moinbeats/core';
import type { PlayerCommand, PlayerHub } from './player.ts';
import type { QueueService } from './queue.ts';
import { ProviderError } from './providers/types.ts';
import type { SpotifyClient } from './providers/spotify.ts';

const POLL_MS = 3000;

/**
 * Dirigiert Spotify, wenn der aktuelle Wunsch ein Spotify-Song ist:
 * startet ihn in der Spotify-App, merkt, wann er zu Ende ist, und schaltet die Warteschlange weiter.
 * So können Spotify-, YouTube- und eigene Songs in einer Warteschlange gemischt sein.
 */
export class SpotifyConductor {
  private readonly queue: QueueService;
  private readonly client: SpotifyClient;
  private readonly player: PlayerHub;
  private startedId: number | undefined;
  private seenPlaying = false;
  private timer: NodeJS.Timeout | undefined;
  private busy = false;
  lastError = '';

  constructor(queue: QueueService, client: SpotifyClient, player: PlayerHub) {
    this.queue = queue;
    this.client = client;
    this.player = player;
  }

  start(pollMs = POLL_MS): void {
    this.queue.on('change', () => void this.sync());
    this.player.on('command', (command: PlayerCommand) => void this.forward(command));
    this.timer = setInterval(() => void this.poll(), pollMs);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private spotifyCurrent(): QueueItem | undefined {
    const current = this.queue.current();
    return current?.provider === 'spotify' ? current : undefined;
  }

  private remember(err: unknown): void {
    this.lastError = err instanceof ProviderError ? err.message : 'Spotify ist gerade nicht erreichbar.';
    this.player.emit('notice', this.lastError);
  }

  /** Auf eine geänderte Warteschlange reagieren. */
  async sync(): Promise<void> {
    const current = this.spotifyCurrent();
    if (!current) {
      if (this.startedId !== undefined) {
        this.startedId = undefined;
        // Ein anderer Song (oder nichts) ist dran → Spotify anhalten.
        await this.client.pause().catch(() => undefined);
      }
      return;
    }
    if (this.startedId === current.id || !this.client.connected()) return;
    try {
      await this.client.playTrack(current.trackId);
      this.startedId = current.id;
      this.seenPlaying = false;
      this.lastError = '';
    } catch (err) {
      // Kein Gerät offen o. Ä. – beim nächsten Abfragen erneut versuchen.
      this.remember(err);
    }
  }

  /** Regelmäßig nachsehen, ob der Spotify-Song noch läuft. */
  async poll(): Promise<void> {
    const current = this.spotifyCurrent();
    if (!current || this.busy) return;
    if (this.startedId !== current.id) {
      await this.sync();
      return;
    }
    this.busy = true;
    try {
      const playback = await this.client.playback();
      const ours = playback?.track?.trackId === current.trackId;
      if (ours && playback?.isPlaying) this.seenPlaying = true;
      const finished = this.seenPlaying && (!playback || !ours || (!playback.isPlaying && playback.progressMs === 0));
      if (finished) {
        this.startedId = undefined;
        this.queue.next('played');
        return;
      }
      if (ours && playback) {
        this.player.update({ paused: !playback.isPlaying, positionMs: playback.progressMs, volume: playback.volume });
      }
    } catch (err) {
      this.remember(err);
    } finally {
      this.busy = false;
    }
  }

  /** Pause/Weiter/Lautstärke aus Dashboard oder Chat an Spotify weitergeben. */
  async forward(command: PlayerCommand): Promise<void> {
    if (!this.spotifyCurrent() || this.startedId === undefined) return;
    const actions: Partial<Record<PlayerCommand['type'], () => Promise<void>>> = {
      pause: () => this.client.pause(),
      play: () => this.client.resume(),
      volume: () => this.client.setVolume(command.type === 'volume' ? command.value : 0),
    };
    try {
      await actions[command.type]?.();
    } catch (err) {
      this.remember(err);
    }
  }
}
