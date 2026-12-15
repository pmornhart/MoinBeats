import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parseFile } from 'music-metadata';
import type { Track } from '@moinbeats/core';
import type { Db } from './db.ts';

export const AUDIO_TYPES: Readonly<Record<string, string>> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
};

export interface LibraryEntry {
  readonly id: string;
  readonly file: string;
  readonly title: string;
  readonly artist: string;
  readonly durationMs: number;
  readonly size: number;
  readonly addedAt: number;
}

interface Row {
  id: string;
  file: string;
  title: string;
  artist: string;
  duration_ms: number;
  size: number;
  added_at: number;
}

const ID_BYTES = 8;
const MS_PER_SECOND = 1000;
const SEARCH_LIMIT = 50;

const toEntry = (row: Row): LibraryEntry => ({
  id: row.id,
  file: row.file,
  title: row.title,
  artist: row.artist,
  durationMs: row.duration_ms,
  size: row.size,
  addedAt: row.added_at,
});

/*
 * Dateiendung entfernen und Unterstriche zu Leerzeichen machen, für den Titel aus dem Dateinamen.
 * Matches: ".mp3" in "Mein_Lied.mp3"
 * Rejects: "Mein Lied" (keine Endung)
 * https://regex101.com/?regex=%5C.%5Ba-z0-9%5D%2B%24&flags=i
 */
const EXTENSION = /\.[a-z0-9]+$/i;
/*
 * Unterstriche im Dateinamen.
 * Matches: "_" in "Mein_Lied"
 * Rejects: "Mein Lied"
 * https://regex101.com/?regex=_%2B&flags=g
 */
const UNDERSCORES = /_+/g;

export const titleFromFilename = (name: string): string => name.replace(EXTENSION, '').replace(UNDERSCORES, ' ').trim() || 'Unbenannt';

export const entryToTrack = (entry: LibraryEntry): Track => ({
  provider: 'local',
  trackId: entry.id,
  title: entry.title,
  artist: entry.artist,
  durationMs: entry.durationMs,
  url: `/media/${entry.file}`,
});

/** Eigene Musikdateien im Datenordner. */
export class LibraryService {
  private readonly db: Db;
  readonly dir: string;

  constructor(db: Db, dir: string) {
    this.db = db;
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  /** Neuen Dateinamen für einen Upload ausdenken; undefined bei unbekanntem Format. */
  newFileName(original: string): string | undefined {
    const ext = extname(original).toLowerCase();
    if (!AUDIO_TYPES[ext]) return undefined;
    return `${randomBytes(ID_BYTES).toString('hex')}${ext}`;
  }

  /** Hochgeladene Datei einlesen (Titel, Künstler, Länge aus den Tags) und speichern. */
  async register(file: string, originalName: string): Promise<LibraryEntry> {
    const path = join(this.dir, file);
    const meta = await parseFile(path, { duration: true }).catch(() => undefined);
    const id = file.replace(EXTENSION, '');
    const entry: LibraryEntry = {
      id,
      file,
      title: meta?.common.title?.trim() || titleFromFilename(originalName),
      artist: meta?.common.artist?.trim() ?? '',
      durationMs: Math.round((meta?.format.duration ?? 0) * MS_PER_SECOND),
      size: statSync(path).size,
      addedAt: Date.now(),
    };
    this.db
      .prepare('INSERT INTO library (id, file, title, artist, duration_ms, size, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(entry.id, entry.file, entry.title, entry.artist, entry.durationMs, entry.size, entry.addedAt);
    return entry;
  }

  get(id: string): LibraryEntry | undefined {
    const row = this.db.prepare('SELECT * FROM library WHERE id = ?').get(id) as Row | undefined;
    return row ? toEntry(row) : undefined;
  }

  list(query = ''): LibraryEntry[] {
    const words = query.toLowerCase().split(' ').filter(Boolean);
    const rows = this.db.prepare('SELECT * FROM library ORDER BY artist, title').all() as unknown as Row[];
    return rows
      .map(toEntry)
      .filter((entry) => words.every((word) => `${entry.title} ${entry.artist}`.toLowerCase().includes(word)))
      .slice(0, query ? SEARCH_LIMIT : undefined);
  }

  remove(id: string): boolean {
    const entry = this.get(id);
    if (!entry) return false;
    this.db.prepare('DELETE FROM library WHERE id = ?').run(id);
    rmSync(join(this.dir, entry.file), { force: true });
    return true;
  }
}
