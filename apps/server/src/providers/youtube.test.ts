import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../db.ts';
import { LibraryService } from '../library.ts';
import { ProviderRegistry, localAdapter } from './registry.ts';
import { parseIsoDuration, splitVideoTitle, youtubeAdapter } from './youtube.ts';
import type { FetchFn } from './types.ts';

const VIDEO = 'dQw4w9WgXcQ';
const DURATION_MS = 213_000;
const HOUR_MS = 3_723_000;
const HTTP_FORBIDDEN = 403;
const HTTP_OK = 200;

const video = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  snippet: { title: 'Rick Astley - Never Gonna Give You Up (Official Video)', channelTitle: 'RickAstleyVEVO' },
  contentDetails: { duration: 'PT3M33S' },
  status: { embeddable: true },
  ...extra,
});

/** Falscher Server: merkt sich die Adressen und antwortet je nach Pfad. */
const fakeFetch = (routes: Record<string, unknown>, calls: string[] = [], status = HTTP_OK): FetchFn =>
  (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const hit = Object.entries(routes).find(([part]) => url.includes(part));
    return new Response(JSON.stringify(hit?.[1] ?? {}), { status });
  }) as FetchFn;

const registry = (fetchFn: FetchFn) => {
  const db = openDb(':memory:');
  const library = new LibraryService(db, mkdtempSync(join(tmpdir(), 'mb-yt-')));
  return new ProviderRegistry(db, [localAdapter(library), youtubeAdapter(fetchFn)]);
};

test('Dauer und Titel von YouTube verstehen', () => {
  assert.equal(parseIsoDuration('PT3M33S'), DURATION_MS);
  assert.equal(parseIsoDuration('PT1H2M3S'), HOUR_MS);
  assert.equal(parseIsoDuration('P1D'), 0);
  assert.deepEqual(splitVideoTitle('Rick Astley - Never Gonna Give You Up (Official Video)', 'x'), {
    artist: 'Rick Astley',
    title: 'Never Gonna Give You Up',
  });
  assert.deepEqual(splitVideoTitle('Never Gonna Give You Up [Official Music Video]', 'Rick Astley - Topic'), {
    title: 'Never Gonna Give You Up',
    artist: 'Rick Astley',
  });
  assert.deepEqual(splitVideoTitle('Song (Remix) | Official Video', 'Kanal'), { title: 'Song (Remix)', artist: 'Kanal' });
});

test('YouTube-Link ohne Schlüssel über oEmbed', async () => {
  const calls: string[] = [];
  const providers = registry(fakeFetch({ oembed: { title: 'Rick Astley - Never Gonna Give You Up', author_name: 'Rick Astley' } }, calls));
  const off = await providers.resolveText(`https://youtu.be/${VIDEO}`);
  assert.equal(off.error, 'YouTube / YouTube Music ist ausgeschaltet.');
  providers.save('youtube', true, {});
  const on = await providers.resolveText(`https://youtu.be/${VIDEO}`);
  assert.equal(on.track?.title, 'Never Gonna Give You Up');
  assert.equal(on.track?.durationMs, 0);
  assert.ok(calls.every((url) => url.startsWith('https://www.youtube.com/oembed')));
  assert.deepEqual(providers.searchOrder(), ['local'], 'ohne Schlüssel keine YouTube-Suche');
});

test('YouTube-Suche mit Schlüssel, Schlüssel bleibt geheim', async () => {
  const calls: string[] = [];
  const providers = registry(
    fakeFetch(
      {
        '/search?': { items: [{ id: { videoId: 'aaaaaaaaaaa' } }, { id: { videoId: VIDEO } }] },
        '/videos?': { items: [video(VIDEO), video('aaaaaaaaaaa', { status: { embeddable: false } })] },
      },
      calls,
    ),
  );
  providers.save('youtube', true, { apiKey: ' geheim ' });
  assert.deepEqual(providers.searchOrder(), ['youtube', 'local']);
  const result = await providers.resolveText('never gonna');
  assert.equal(result.track?.trackId, VIDEO, 'nicht einbettbares Video wird übersprungen');
  assert.equal(result.track?.durationMs, DURATION_MS);
  assert.ok(calls.some((url) => url.includes('key=geheim')));

  const field = providers.publicList().find((p) => p.id === 'youtube')?.fields[0];
  assert.equal(field?.set, true);
  assert.equal(field?.value, undefined);

  providers.save('youtube', true, { apiKey: '' });
  assert.equal(providers.settings('youtube').values.apiKey, 'geheim', 'leeres Feld behält den Schlüssel');
  providers.save('youtube', true, {}, ['apiKey']);
  assert.equal(providers.settings('youtube').values.apiKey, '');
});

test('Falscher Schlüssel gibt verständlichen Fehler', async () => {
  const providers = registry(fakeFetch({}, [], HTTP_FORBIDDEN));
  providers.save('youtube', true, { apiKey: 'falsch' });
  const result = await providers.resolveText(`https://www.youtube.com/watch?v=${VIDEO}`);
  assert.ok((result.error ?? '').includes('lehnt den API-Schlüssel ab'));
});

test('Standard-Suche wählbar', () => {
  const providers = registry(fakeFetch({}));
  providers.save('youtube', true, { apiKey: 'k' });
  providers.setDefaultSearch('local');
  assert.deepEqual(providers.searchOrder(), ['local', 'youtube']);
  providers.setDefaultSearch('quatsch');
  assert.equal(providers.defaultSearch(), 'auto');
});
