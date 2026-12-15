import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Track } from '@moinbeats/core';
import { buildApp } from './app.ts';
import { openDb } from './db.ts';

const HTTP_UNAUTHORIZED = 401;
const HTTP_OK = 200;
const LATER_MS = 1500;
const POSITION = 10_000;

const track = (title: string): Track => ({ provider: 'youtube', trackId: title, title, artist: 'Band', durationMs: 180_000 });

test('Overlay: Schlüssel nötig, Warteschlange, Player am PC, Hinweis', async () => {
  const musicDir = mkdtempSync(join(tmpdir(), 'mb-overlay-'));
  const built = await buildApp({ db: openDb(':memory:'), setupCode: 'X', version: '0', musicDir, publicUrl: 'http://127.0.0.1' });
  const { app, queue, overlay, desktop, chat, player } = built;
  const key = player.key();
  assert.equal((await app.inject({ method: 'GET', url: '/api/play/overlay?key=falsch' })).statusCode, HTTP_UNAUTHORIZED);
  assert.equal((await app.inject({ method: 'GET', url: '/api/overlay' })).statusCode, HTTP_UNAUTHORIZED, 'Einstellungen nur angemeldet');

  const empty = await app.inject({ method: 'GET', url: `/api/play/overlay?key=${key}` });
  assert.equal(empty.statusCode, HTTP_OK);
  assert.equal(empty.json().now, undefined);
  assert.equal(empty.json().hint, '🎵 Wünsch dir einen Song: !sr <Songname oder Link>');

  // Player am PC meldet einen Song → das Overlay zeigt ihn und zählt die Position weiter.
  desktop.report({ app: 'AppleInc.AppleMusicWin_x!App', title: 'Bürolied', artist: 'Die Ärzte', playing: true, positionMs: POSITION }, 0);
  assert.equal(overlay.snapshot(LATER_MS).now?.sourceLabel, 'Apple Music');
  assert.equal(overlay.snapshot(LATER_MS).now?.positionMs, POSITION + LATER_MS);

  // Läuft etwas aus der Warteschlange, hat das Vorrang.
  queue.add(track('Erster'), { name: 'lisa', source: 'twitch' });
  queue.add(track('Zweiter'), { name: 'tom', source: 'kick' });
  queue.add(track('Dritter'), { name: 'tom', source: 'kick' }, true);
  queue.ensurePlaying();
  overlay.save({ queueCount: 1, hintText: 'Wünsche mit {prefix}sr', closedText: 'zu' });
  const snap = overlay.snapshot(0);
  assert.equal(snap.now?.title, 'Erster');
  assert.equal(snap.now?.requestedBy, 'lisa');
  assert.equal(snap.now?.sourceLabel, 'YouTube');
  assert.deepEqual(snap.next.map((item) => item.title), ['Zweiter']);
  assert.equal(snap.hint, 'Wünsche mit !sr');

  chat.commands.saveSettings({ ...chat.commands.settings(), requestsOpen: false });
  assert.equal(overlay.snapshot().hint, 'zu');
  await app.close();
});
