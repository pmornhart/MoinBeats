import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deezerAdapter, soundcloudAdapter, tidalAdapter } from './web-embeds.ts';
import type { FetchFn, ProviderSettings } from './types.ts';

const HTTP_OK = 200;
const DEEZER_ID = '3135556';
const DEEZER_SECONDS = 224;
const DEEZER_MS = 224_000;
const TIDAL_MS = 213_000;

/** Falscher Server: Antwort je nach Adress-Teil, merkt sich die Aufrufe. */
const fakeFetch = (routes: Record<string, unknown>, calls: string[] = []): FetchFn =>
  (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const hit = Object.entries(routes).find(([part]) => url.includes(part));
    return new Response(JSON.stringify(hit?.[1] ?? {}), { status: HTTP_OK });
  }) as FetchFn;

const settings = (values: Record<string, string> = {}): ProviderSettings => ({ enabled: true, values });

const deezerRaw = {
  id: Number(DEEZER_ID),
  title: 'Harder, Better, Faster, Stronger',
  duration: DEEZER_SECONDS,
  readable: true,
  artist: { name: 'Daft Punk' },
};

test('Deezer: Song per ID mit Länge und Künstler', async () => {
  const track = await deezerAdapter(fakeFetch({ [`/track/${DEEZER_ID}`]: deezerRaw })).resolve(DEEZER_ID, settings());
  assert.equal(track.title, 'Harder, Better, Faster, Stronger');
  assert.equal(track.artist, 'Daft Punk');
  assert.equal(track.durationMs, DEEZER_MS);
});

test('Deezer: unbekannte ID (200 mit error-Feld) und nicht abspielbar', async () => {
  const missing = deezerAdapter(fakeFetch({ '/track/': { error: { message: 'no data' } } }));
  await assert.rejects(missing.resolve('1', settings()), /nicht gefunden/);
  const locked = deezerAdapter(fakeFetch({ '/track/': { ...deezerRaw, readable: false } }));
  await assert.rejects(locked.resolve(DEEZER_ID, settings()), /nicht abspielbar/);
});

test('Deezer: Suche ohne Schlüssel, nicht abspielbare werden weggelassen', async () => {
  const calls: string[] = [];
  const adapter = deezerAdapter(fakeFetch({ '/search/track': { data: [deezerRaw, { ...deezerRaw, id: 2, readable: false }] } }, calls));
  const found = await adapter.search?.('daft punk', settings());
  assert.equal(found?.length, 1);
  assert.match(calls[0] ?? '', /q=daft\+punk/);
});

test('SoundCloud: Titel und Künstler aus oEmbed', async () => {
  const adapter = soundcloudAdapter(fakeFetch({ oembed: { title: 'Flickermood by Forss', author_name: 'Forss' } }));
  const track = await adapter.resolve('forss/flickermood', settings());
  assert.equal(track.title, 'Flickermood');
  assert.equal(track.artist, 'Forss');
  assert.equal(track.durationMs, 0);
});

test('TIDAL: ohne Zugangsdaten verständlicher Fehler, mit Token-Abruf und Künstlern', async () => {
  await assert.rejects(tidalAdapter(fakeFetch({})).resolve('1', settings()), /Client-ID/);
  const calls: string[] = [];
  const adapter = tidalAdapter(
    fakeFetch(
      {
        'auth.tidal.com': { access_token: 'abc', expires_in: 3600 },
        '/tracks/77': {
          data: { id: '77', type: 'tracks', attributes: { title: 'Song', duration: 'PT3M33S' }, relationships: { artists: { data: [{ id: '5' }] } } },
          included: [{ id: '5', type: 'artists', attributes: { name: 'Band' } }],
        },
      },
      calls,
    ),
  );
  const values = settings({ clientId: 'id', clientSecret: 'geheim' });
  const track = await adapter.resolve('77', values);
  assert.equal(track.artist, 'Band');
  assert.equal(track.durationMs, TIDAL_MS);
  await adapter.resolve('77', values);
  assert.equal(calls.filter((url) => url.includes('auth.tidal.com')).length, 1, 'Token wird zwischengespeichert');
  assert.match(calls.find((url) => url.includes('/tracks/')) ?? '', /countryCode=DE/);
});
