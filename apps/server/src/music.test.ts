import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Track } from '@moinbeats/core';
import { buildApp } from './app.ts';
import { openDb } from './db.ts';
import { QueueService } from './queue.ts';
import { titleFromFilename } from './library.ts';
import { parseCommand, sanitizeRules } from './routes/music.ts';

const CODE = 'ABCD-1234';
const PASSWORD = 'geheim-genug-123';
const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;
const HTTP_BAD_REQUEST = 400;
const SAMPLE_RATE = 8000;
const WAV_HEADER = 44;
const BYTE = 8;
const BITS = 16;
const PCM_FMT_SIZE = 16;
const RIFF_EXTRA = 36;
const SECOND_POSITION = 2;
const TOO_MUCH_VOLUME = 150;
const MAX_VOLUME = 100;
const THIRD_POSITION = 3;
const DEFAULT_MINUTES = 10;
const ONE_SECOND_MS = 1000;
/*
 * Fehlermeldung für noch nicht eingebaute Anbieter.
 * Matches: "Spotify kommt in einem späteren Baustein."
 * Rejects: "Nichts gefunden"
 * https://regex101.com/?regex=Spotify+kommt+in+einem+sp%C3%A4teren+Baustein
 */
const NOT_CONNECTED = /Spotify kommt in einem späteren Baustein/;

const track = (trackId: string): Track => ({ provider: 'local', trackId, title: `Lied ${trackId}`, artist: 'Band', durationMs: 0 });
const anna = { name: 'Anna', source: 'twitch' } as const;

test('Warteschlange: hinzufügen, sortieren, weiterschalten', () => {
  const queue = new QueueService(openDb(':memory:'));
  ['a', 'b', 'c'].forEach((id) => assert.ok(queue.add(track(id), { name: id === 'b' ? 'Anna' : 'Ben', source: 'kick' }).ok));
  const [a, b, c] = queue.list();
  assert.ok(a && b && c);
  assert.ok(queue.move(c.id, -1));
  assert.deepEqual(queue.list().map((i) => i.trackId), ['a', 'c', 'b']);
  assert.equal(queue.positionOf('anna')?.position, THIRD_POSITION);
  assert.equal(queue.next()?.trackId, 'a');
  assert.equal(queue.positionOf('anna')?.position, SECOND_POSITION);
  assert.equal(queue.next('skipped')?.trackId, 'c');
  assert.equal(queue.history()[0]?.status, 'skipped');
  assert.equal(queue.removeLastOf('ANNA')?.trackId, 'b');
  const added = queue.add(track('d'), anna);
  assert.ok(added.ok && queue.toFront(added.item.id));
  assert.equal(queue.clear(), 1);
  assert.equal(queue.next(), undefined);
});

test('Regeln werden sauber übernommen', () => {
  const rules = sanitizeRules({ maxPerUser: '-4', maxMinutes: 'x', noDuplicates: true, blocked: [' böse ', 3, ''] });
  assert.equal(rules.maxPerUser, 0);
  assert.equal(rules.maxMinutes, DEFAULT_MINUTES);
  assert.deepEqual(rules.blocked, ['böse']);
  assert.equal(parseCommand('volume', TOO_MUCH_VOLUME)?.type, 'volume');
  assert.deepEqual(parseCommand('volume', TOO_MUCH_VOLUME), { type: 'volume', value: MAX_VOLUME });
  assert.equal(parseCommand('toString', 0), undefined);
  assert.equal(titleFromFilename('Mein_Lied.mp3'), 'Mein Lied');
});

/** Eine Sekunde Stille als WAV – reicht, damit die Länge gelesen wird. Felder: [Offset, Art, Wert]. */
const silentWav = (): Buffer => {
  const data = SAMPLE_RATE * (BITS / BYTE);
  const fields: ReadonlyArray<readonly [number, 'text' | 'u32' | 'u16', string | number]> = [
    [0, 'text', 'RIFF'], [4, 'u32', RIFF_EXTRA + data], [8, 'text', 'WAVE'], [12, 'text', 'fmt '],
    [16, 'u32', PCM_FMT_SIZE], [20, 'u16', 1], [22, 'u16', 1], [24, 'u32', SAMPLE_RATE],
    [28, 'u32', SAMPLE_RATE * (BITS / BYTE)], [32, 'u16', BITS / BYTE], [34, 'u16', BITS],
    [36, 'text', 'data'], [40, 'u32', data],
  ];
  const buf = Buffer.alloc(WAV_HEADER + data);
  const writers = {
    text: (offset: number, value: string | number) => buf.write(String(value), offset),
    u32: (offset: number, value: string | number) => buf.writeUInt32LE(Number(value), offset),
    u16: (offset: number, value: string | number) => buf.writeUInt16LE(Number(value), offset),
  };
  fields.forEach(([offset, kind, value]) => writers[kind](offset, value));
  return buf;
};

const multipart = (name: string, content: Buffer): { body: Buffer; type: string } => {
  const boundary = 'moinbeatsgrenze';
  const head = `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`;
  return { body: Buffer.concat([Buffer.from(head), content, Buffer.from(`\r\n--${boundary}--\r\n`)]), type: `multipart/form-data; boundary=${boundary}` };
};

test('Upload, Player-Schlüssel und Abspielen', async () => {
  const { app, player } = await buildApp({
    db: openDb(':memory:'),
    setupCode: CODE,
    version: 't',
    musicDir: mkdtempSync(join(tmpdir(), 'mb-music-')),
  });
  const setup = await app.inject({ method: 'POST', url: '/api/setup', payload: { code: CODE, password: PASSWORD } });
  const cookie = String(setup.headers['set-cookie']).split(';')[0] ?? '';

  const bad = multipart('notiz.txt', Buffer.from('hallo'));
  const rejected = await app.inject({ method: 'POST', url: '/api/library', headers: { cookie, 'content-type': bad.type }, payload: bad.body });
  assert.equal(rejected.statusCode, HTTP_BAD_REQUEST);

  const wav = multipart('Stille_im_Wald.wav', silentWav());
  const upload = await app.inject({ method: 'POST', url: '/api/library', headers: { cookie, 'content-type': wav.type }, payload: wav.body });
  assert.equal(upload.statusCode, HTTP_OK, upload.body);
  const entry = upload.json().added[0];
  assert.equal(entry.title, 'Stille im Wald');
  assert.equal(entry.durationMs, ONE_SECOND_MS);

  const add = await app.inject({ method: 'POST', url: '/api/queue/add', headers: { cookie }, payload: { text: 'wald' } });
  assert.equal(add.statusCode, HTTP_OK, add.body);
  const spotify = await app.inject({ method: 'POST', url: '/api/queue/add', headers: { cookie }, payload: { text: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC' } });
  assert.match(spotify.json().error, NOT_CONNECTED);

  assert.equal((await app.inject({ method: 'POST', url: '/api/play/start' })).statusCode, HTTP_UNAUTHORIZED);
  assert.equal((await app.inject({ method: 'POST', url: '/api/play/start?key=falsch' })).statusCode, HTTP_UNAUTHORIZED);
  const key = encodeURIComponent(player.key());
  const start = await app.inject({ method: 'POST', url: `/api/play/start?key=${key}` });
  assert.equal(start.json().current.title, 'Stille im Wald');

  const media = await app.inject({ method: 'GET', url: `/media/${entry.file}?key=${key}` });
  assert.equal(media.statusCode, HTTP_OK);
  assert.equal((await app.inject({ method: 'GET', url: `/media/${entry.file}` })).statusCode, HTTP_UNAUTHORIZED);
  // Schlüssel öffnet keine Dashboard-Routen
  assert.equal((await app.inject({ method: 'GET', url: `/api/queue?key=${key}` })).statusCode, HTTP_UNAUTHORIZED);

  const ended = await app.inject({ method: 'POST', url: `/api/play/ended?key=${key}`, payload: { id: start.json().current.id } });
  assert.equal(ended.json().current, null);

  const renewed = await app.inject({ method: 'POST', url: '/api/player/key', headers: { cookie } });
  assert.notEqual(renewed.json().key, decodeURIComponent(key));
  assert.equal((await app.inject({ method: 'POST', url: `/api/play/start?key=${key}` })).statusCode, HTTP_UNAUTHORIZED);
  await app.close();
});
