import { EventEmitter } from 'node:events';
import {
  DEFAULT_RULES,
  checkRequest,
  isProviderId,
  type QueueItem,
  type QueueRules,
  type QueueStatus,
  type RequestSource,
  type Requester,
  type Track,
} from '@moinbeats/core';
import { getJsonSetting, setJsonSetting, type Db } from './db.ts';

interface Row {
  id: number;
  position: number;
  status: string;
  provider: string;
  track_id: string;
  title: string;
  artist: string;
  duration_ms: number;
  url: string | null;
  image: string | null;
  explicit: number;
  requester: string | null;
  source: string | null;
  added_at: number;
}

const RULES_KEY = 'queue.rules';
const HISTORY_LIMIT = 50;
const SOURCES: readonly RequestSource[] = ['twitch', 'kick', 'web', 'dj'];

const toItem = (row: Row): QueueItem => ({
  id: row.id,
  position: row.position,
  status: row.status as QueueStatus,
  provider: isProviderId(row.provider) ? row.provider : 'local',
  trackId: row.track_id,
  title: row.title,
  artist: row.artist,
  durationMs: row.duration_ms,
  url: row.url ?? undefined,
  image: row.image ?? undefined,
  explicit: row.explicit === 1,
  requestedBy:
    row.requester && SOURCES.includes(row.source as RequestSource)
      ? { name: row.requester, source: row.source as RequestSource }
      : undefined,
  addedAt: row.added_at,
});

export type AddResult = { readonly ok: true; readonly item: QueueItem } | { readonly ok: false; readonly error: string };

/** Warteschlange in der Datenbank. Meldet jede Änderung über das Ereignis „change“. */
export class QueueService extends EventEmitter {
  private readonly db: Db;

  constructor(db: Db) {
    super();
    this.db = db;
  }

  rules(): QueueRules {
    return { ...DEFAULT_RULES, ...getJsonSetting<Partial<QueueRules>>(this.db, RULES_KEY, {}) };
  }

  setRules(rules: QueueRules): void {
    setJsonSetting(this.db, RULES_KEY, rules);
    this.emit('change');
  }

  /** Läuft gerade + offene Wünsche in Reihenfolge. */
  list(): QueueItem[] {
    const rows = this.db
      .prepare("SELECT * FROM queue WHERE status IN ('playing','queued') ORDER BY status = 'playing' DESC, position, id")
      .all() as unknown as Row[];
    return rows.map(toItem);
  }

  history(limit = HISTORY_LIMIT): QueueItem[] {
    const rows = this.db
      .prepare("SELECT * FROM queue WHERE status IN ('played','skipped') ORDER BY finished_at DESC, id DESC LIMIT ?")
      .all(limit) as unknown as Row[];
    return rows.map(toItem);
  }

  current(): QueueItem | undefined {
    return this.list().find((item) => item.status === 'playing');
  }

  get(id: number): QueueItem | undefined {
    const row = this.db.prepare('SELECT * FROM queue WHERE id = ?').get(id) as Row | undefined;
    return row ? toItem(row) : undefined;
  }

  add(track: Track, requester: Requester, privileged = false): AddResult {
    const error = checkRequest(this.list(), track, requester, this.rules(), privileged);
    if (error) return { ok: false, error };
    const last = this.db.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM queue').get() as { p: number };
    const result = this.db
      .prepare(
        `INSERT INTO queue (position, status, provider, track_id, title, artist, duration_ms, url, image, explicit, requester, source, added_at)
         VALUES (?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        last.p + 1,
        track.provider,
        track.trackId,
        track.title,
        track.artist,
        track.durationMs,
        track.url ?? null,
        track.image ?? null,
        track.explicit ? 1 : 0,
        requester.name,
        requester.source,
        Date.now(),
      );
    this.emit('change');
    const item = this.get(Number(result.lastInsertRowid));
    return item ? { ok: true, item } : { ok: false, error: 'Speichern fehlgeschlagen.' };
  }

  remove(id: number): boolean {
    const result = this.db.prepare("UPDATE queue SET status = 'removed', finished_at = ? WHERE id = ? AND status = 'queued'").run(Date.now(), id);
    if (result.changes > 0) this.emit('change');
    return result.changes > 0;
  }

  /** Letzten offenen Wunsch einer Person entfernen (!wrongsong). */
  removeLastOf(name: string): QueueItem | undefined {
    const mine = this.list().filter((item) => item.status === 'queued' && item.requestedBy?.name.toLowerCase() === name.toLowerCase());
    const last = mine.at(-1);
    if (last) this.remove(last.id);
    return last;
  }

  /** Einen Platz nach oben (-1) oder unten (+1) tauschen. */
  move(id: number, direction: -1 | 1): boolean {
    const queued = this.list().filter((item) => item.status === 'queued');
    const index = queued.findIndex((item) => item.id === id);
    const other = queued[index + direction];
    const self = queued[index];
    if (!self || !other) return false;
    const update = this.db.prepare('UPDATE queue SET position = ? WHERE id = ?');
    update.run(other.position, self.id);
    update.run(self.position, other.id);
    this.emit('change');
    return true;
  }

  /** Wunsch ganz nach vorne holen. */
  toFront(id: number): boolean {
    const first = this.db.prepare("SELECT COALESCE(MIN(position), 0) AS p FROM queue WHERE status = 'queued'").get() as { p: number };
    const result = this.db.prepare("UPDATE queue SET position = ? WHERE id = ? AND status = 'queued'").run(first.p - 1, id);
    if (result.changes > 0) this.emit('change');
    return result.changes > 0;
  }

  /** Aktuellen Song beenden und den nächsten starten. Gibt den neuen aktuellen Song zurück. */
  next(finished: 'played' | 'skipped' = 'played'): QueueItem | undefined {
    const now = Date.now();
    this.db.prepare("UPDATE queue SET status = ?, finished_at = ? WHERE status = 'playing'").run(finished, now);
    const nextRow = this.db.prepare("SELECT id FROM queue WHERE status = 'queued' ORDER BY position, id LIMIT 1").get() as
      | { id: number }
      | undefined;
    if (nextRow) this.db.prepare("UPDATE queue SET status = 'playing' WHERE id = ?").run(nextRow.id);
    this.emit('change');
    return this.current();
  }

  /** Startet die Wiedergabe, falls gerade nichts läuft. */
  ensurePlaying(): QueueItem | undefined {
    return this.current() ?? this.next();
  }

  clear(): number {
    const result = this.db.prepare("UPDATE queue SET status = 'removed', finished_at = ? WHERE status = 'queued'").run(Date.now());
    this.emit('change');
    return Number(result.changes);
  }

  /** Position eines Wunsches (1 = als Nächstes) für !mysong. */
  positionOf(name: string): { readonly position: number; readonly item: QueueItem } | undefined {
    const queued = this.list().filter((item) => item.status === 'queued');
    const index = queued.findIndex((item) => item.requestedBy?.name.toLowerCase() === name.toLowerCase());
    const item = queued[index];
    return item ? { position: index + 1, item } : undefined;
  }
}
