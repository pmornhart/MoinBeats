import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Track } from '@moinbeats/core';
import { buildApp } from './app.ts';
import { openDb } from './db.ts';

const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;
const HTTP_BAD_REQUEST = 400;

const track: Track = { provider: 'youtube', trackId: 'abc', title: 'Bürolied', artist: 'Die Ärzte', durationMs: 180_000 };

test('Moin_Julia-Anbindung: Schlüssel, Status, Befehle weiterreichen', async () => {
  const musicDir = mkdtempSync(join(tmpdir(), 'mb-link-'));
  const { app, link, queue, chat } = await buildApp({ db: openDb(':memory:'), setupCode: 'X', version: '9.9.9', musicDir, publicUrl: 'http://127.0.0.1' });

  // Aus: auch ohne Schlüssel-Prüfung kein Zugang.
  assert.equal((await app.inject({ method: 'GET', url: '/api/ext/status' })).statusCode, HTTP_UNAUTHORIZED);
  const { token } = link.setEnabled(true);
  assert.match(token, /^mb_/);
  const auth = { authorization: `Bearer ${token}` };
  assert.equal((await app.inject({ method: 'GET', url: '/api/ext/status', headers: { authorization: 'Bearer falsch' } })).statusCode, HTTP_UNAUTHORIZED);

  queue.add(track, { name: 'lisa', source: 'twitch' });
  queue.ensurePlaying();
  const status = await app.inject({ method: 'GET', url: '/api/ext/status', headers: auth });
  assert.equal(status.statusCode, HTTP_OK);
  assert.equal(status.json().version, '9.9.9');
  assert.equal(status.json().now.title, 'Bürolied');
  assert.ok(status.json().commands.includes('songrequest'));

  const song = await app.inject({ method: 'POST', url: '/api/ext/chat', headers: auth, payload: { platform: 'twitch', user: 'tom', role: 'viewer', text: '!song' } });
  assert.deepEqual(song.json(), { handled: true, reply: '🎵 Gerade läuft: Bürolied – Die Ärzte (gewünscht von lisa)' });
  assert.equal(chat.log[0]?.via, 'moin_julia');

  const other = await app.inject({ method: 'POST', url: '/api/ext/chat', headers: auth, payload: { platform: 'kick', user: 'tom', text: '!gamble 100' } });
  assert.deepEqual(other.json(), { handled: false, reply: null }, 'fremde Befehle bleiben bei Moin_Julia');

  const skip = await app.inject({ method: 'POST', url: '/api/ext/chat', headers: auth, payload: { platform: 'twitch', user: 'tom', role: 'chef', text: '!skip' } });
  assert.match(skip.json().reply, /nur für/, 'unbekannte Rolle zählt als Zuschauer');

  const bad = await app.inject({ method: 'POST', url: '/api/ext/chat', headers: auth, payload: { platform: 'discord', user: 'x', text: '!song' } });
  assert.equal(bad.statusCode, HTTP_BAD_REQUEST);

  // Neuer Schlüssel: der alte gilt nicht mehr. Ausschalten sperrt alles.
  link.renew();
  assert.equal((await app.inject({ method: 'GET', url: '/api/ext/status', headers: auth })).statusCode, HTTP_UNAUTHORIZED);
  link.setEnabled(false);
  assert.equal(link.authorized(`Bearer ${link.settings().token}`), false);
  await app.close();
});
