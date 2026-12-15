import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Kleine SQLite-Datenbank (in Node eingebaut, keine Zusatzpakete).
 * Jede Migration läuft genau einmal; neue Migrationen nur hinten anhängen.
 */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);`,
  `CREATE TABLE queue (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     position INTEGER NOT NULL,
     status TEXT NOT NULL,
     provider TEXT NOT NULL,
     track_id TEXT NOT NULL,
     title TEXT NOT NULL,
     artist TEXT NOT NULL DEFAULT '',
     duration_ms INTEGER NOT NULL DEFAULT 0,
     url TEXT,
     image TEXT,
     explicit INTEGER NOT NULL DEFAULT 0,
     requester TEXT,
     source TEXT,
     added_at INTEGER NOT NULL,
     finished_at INTEGER
   );
   CREATE INDEX queue_status ON queue (status, position);
   CREATE TABLE library (
     id TEXT PRIMARY KEY,
     file TEXT NOT NULL,
     title TEXT NOT NULL,
     artist TEXT NOT NULL DEFAULT '',
     duration_ms INTEGER NOT NULL DEFAULT 0,
     size INTEGER NOT NULL,
     added_at INTEGER NOT NULL
   );`,
];

export type Db = DatabaseSync;

export function openDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const version = Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
  MIGRATIONS.slice(version).forEach((sql, index) => {
    db.exec('BEGIN');
    db.exec(sql);
    db.exec(`PRAGMA user_version = ${version + index + 1}`);
    db.exec('COMMIT');
  });
  return db;
}

export function getSetting(db: Db, key: string): string | undefined {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value,
  );
}

export function getJsonSetting<T>(db: Db, key: string, fallback: T): T {
  const raw = getSetting(db, key);
  if (raw === undefined) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setJsonSetting(db: Db, key: string, value: unknown): void {
  setSetting(db, key, JSON.stringify(value));
}
