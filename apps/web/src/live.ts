import { useEffect, useState } from 'react';
import type { QueueItem } from '@moinbeats/core';

export interface PlayerStatus {
  readonly paused: boolean;
  readonly volume: number;
  readonly positionMs: number;
  readonly online: boolean;
}

export type PlayerCommand =
  | { readonly type: 'pause' }
  | { readonly type: 'play' }
  | { readonly type: 'volume'; readonly value: number }
  | { readonly type: 'reload' };

interface LiveHandlers {
  readonly onCommand?: (command: PlayerCommand) => void;
}

/** Live-Daten vom Server (Warteschlange, Player-Zustand). Mit key für Player/Overlay ohne Anmeldung. */
export function useLive(key?: string, handlers: LiveHandlers = {}): { items: readonly QueueItem[]; player?: PlayerStatus; connected: boolean } {
  const [items, setItems] = useState<readonly QueueItem[]>([]);
  const [player, setPlayer] = useState<PlayerStatus>();
  const [connected, setConnected] = useState(false);
  const { onCommand } = handlers;

  useEffect(() => {
    const url = key ? `/api/events?key=${encodeURIComponent(key)}` : '/api/events';
    const source = new EventSource(url);
    source.addEventListener('open', () => setConnected(true));
    source.addEventListener('error', () => setConnected(false));
    source.addEventListener('queue', (event) => setItems((JSON.parse(event.data) as { items: QueueItem[] }).items));
    source.addEventListener('player', (event) => setPlayer(JSON.parse(event.data) as PlayerStatus));
    source.addEventListener('command', (event) => onCommand?.(JSON.parse(event.data) as PlayerCommand));
    return () => source.close();
  }, [key, onCommand]);

  return { items, player, connected };
}
