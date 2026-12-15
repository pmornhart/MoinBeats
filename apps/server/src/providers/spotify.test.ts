import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Track } from '@moinbeats/core';
import { openDb } from '../db.ts';
import { LibraryService } from '../library.ts';
import { PlayerHub } from '../player.ts';
import { QueueService } from '../queue.ts';
import { SpotifyConductor } from '../spotify-conductor.ts';
import { ProviderRegistry, localAdapter } from './registry.ts';
import { SpotifyClient, spotifyAdapter } from './spotify.ts';
import type { FetchFn } from './types.ts';

const TRACK_ID = '4uLU6hMCjMI75M1A2tKUQC';
const REDIRECT = 'http://127.0.0.1:3100/api/spotify/callback';
const DURATION = 213_000;
const HALF = 100_000;
const VOLUME = 40;
const HOUR_S = 3600;
const HTTP_OK = 200;
const HTTP_NO_CONTENT = 204;
const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;

/** Prüft, ob eine Fehlermeldung einen Text enthält (statt Regex). */
const says = (part: string) => (err: unknown): boolean => err instanceof Error && err.message.includes(part);

interface Call {
  readonly method: string;
  readonly url: string;
  readonly body: string;
  readonly auth: string;
}

const rawTrack = (id: string) => ({ id, name: `Song ${id}`, artists: [{ name: 'Band' }], duration_ms: DURATION, explicit: false });

/** Falsches Spotify: Antworten pro „METHODE pfad-anfang“, alle Aufrufe werden mitgeschrieben. */
class FakeSpotify {
  readonly calls: Call[] = [];
  playback: unknown = undefined;
  expireNext = false;
  noDevice = false;

  readonly fetch: FetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const headers = (init?.headers ?? {}) as Record<string, string>;
    this.calls.push({ method, url, body: String(init?.body ?? ''), auth: headers.authorization ?? '' });
    const json = (data: unknown, status = HTTP_OK): Response => new Response(JSON.stringify(data), { status });
    if (url.endsWith('/api/token')) return json({ access_token: `token-${this.calls.length}`, refresh_token: 'refresh-1', expires_in: HOUR_S });
    if (this.expireNext) {
      this.expireNext = false;
      return json({}, HTTP_UNAUTHORIZED);
    }
    if (url.endsWith('/v1/me')) return json({ display_name: 'Philip', product: 'premium' });
    if (url.includes('/v1/tracks/')) return json(rawTrack(url.split('/tracks/')[1]?.split('?')[0] ?? ''));
    if (url.includes('/v1/search')) return json({ tracks: { items: [rawTrack(TRACK_ID)] } });
    if (url.endsWith('/v1/me/player') && method === 'GET') {
      return this.playback ? json(this.playback) : new Response(null, { status: HTTP_NO_CONTENT });
    }
    if (url.includes('/v1/me/player/')) return new Response(null, { status: this.noDevice ? HTTP_NOT_FOUND : HTTP_NO_CONTENT });
    return json({}, HTTP_NOT_FOUND);
  }) as FetchFn;

  last(part: string): Call | undefined {
    return this.calls.filter((call) => call.url.includes(part)).at(-1);
  }
}

const setup = () => {
  const fake = new FakeSpotify();
  const db = openDb(':memory:');
  const library = new LibraryService(db, mkdtempSync(join(tmpdir(), 'mb-sp-')));
  const settings = () => registry.settings('spotify');
  const client = new SpotifyClient(db, settings, fake.fetch);
  const registry: ProviderRegistry = new ProviderRegistry(db, [localAdapter(library), spotifyAdapter(client)]);
  const queue = new QueueService(db);
  const player = new PlayerHub(db);
  const conductor = new SpotifyConductor(queue, client, player);
  return { fake, client, registry, queue, player, conductor };
};

const login = async (client: SpotifyClient): Promise<void> => {
  const url = new URL(client.authorizeUrl(REDIRECT));
  await client.finishLogin(url.searchParams.get('state') ?? '', 'code-1', REDIRECT);
};

test('Anmeldung mit PKCE und Konto merken', async () => {
  const { fake, client, registry } = setup();
  assert.throws(() => client.authorizeUrl(REDIRECT), says('Client-ID und Client-Secret'));
  registry.save('spotify', true, { clientId: 'abc', clientSecret: 'geheim' });
  const url = new URL(client.authorizeUrl(REDIRECT));
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('redirect_uri'), REDIRECT);
  await assert.rejects(client.finishLogin('falscher-state', 'c', REDIRECT), says('abgelaufen'));
  await client.finishLogin(url.searchParams.get('state') ?? '', 'code-1', REDIRECT);
  assert.equal(client.tokens()?.userName, 'Philip');
  assert.equal(client.tokens()?.premium, true);
  assert.ok((fake.last('/api/token')?.body ?? '').includes('code_verifier='));
  assert.equal(fake.last('/api/token')?.auth, `Basic ${Buffer.from('abc:geheim').toString('base64')}`);
  await assert.rejects(client.finishLogin(url.searchParams.get('state') ?? '', 'code-1', REDIRECT), says('abgelaufen'), 'state nur einmal gültig');
});

test('Links, Suche und Token-Erneuerung', async () => {
  const { fake, client, registry } = setup();
  registry.save('spotify', true, { clientId: 'abc', clientSecret: 'geheim' });
  assert.deepEqual(registry.searchOrder(), ['local'], 'ohne Anmeldung keine Spotify-Suche');
  await login(client);
  assert.deepEqual(registry.searchOrder(), ['spotify', 'local']);
  const link = await registry.resolveText(`https://open.spotify.com/track/${TRACK_ID}`);
  assert.equal(link.track?.title, `Song ${TRACK_ID}`);
  fake.expireNext = true;
  const found = await registry.resolveText('never gonna');
  assert.equal(found.track?.trackId, TRACK_ID, 'nach 401 wird das Token erneuert und neu gefragt');
  assert.ok((fake.last('/api/token')?.body ?? '').includes('grant_type=refresh_token'));
});

test('Dirigent: Spotify-Song starten, Ende erkennen, weiterschalten', async () => {
  const { fake, client, registry, queue, player, conductor } = setup();
  registry.save('spotify', true, { clientId: 'abc', clientSecret: 'geheim' });
  await login(client);
  const spotifyTrack: Track = { provider: 'spotify', trackId: TRACK_ID, title: 'Song', artist: 'Band', durationMs: DURATION };
  const localTrack: Track = { provider: 'local', trackId: 'abc', title: 'Datei', artist: '', durationMs: DURATION };
  queue.add(spotifyTrack, { name: 'Anna', source: 'twitch' });
  queue.add(localTrack, { name: 'Ben', source: 'kick' });

  fake.noDevice = true;
  queue.next();
  await conductor.sync();
  assert.ok((conductor.lastError).includes('keinem Gerät'));
  fake.noDevice = false;
  await conductor.poll();
  assert.equal(conductor.lastError, '');
  assert.equal(JSON.parse(fake.last('/me/player/play')?.body ?? '{}').uris[0], `spotify:track:${TRACK_ID}`);

  fake.playback = { is_playing: true, progress_ms: HALF, item: rawTrack(TRACK_ID), device: { volume_percent: VOLUME } };
  await conductor.poll();
  assert.equal(player.state().volume, VOLUME);
  assert.equal(player.state().online, false, 'Spotify zählt nicht als offenes Player-Fenster');
  assert.equal(queue.current()?.provider, 'spotify');

  player.command({ type: 'pause' });
  await conductor.forward({ type: 'pause' });
  assert.equal(fake.last('/me/player/pause')?.method, 'PUT');

  fake.playback = { is_playing: false, progress_ms: 0, item: rawTrack(TRACK_ID) };
  await conductor.poll();
  assert.equal(queue.current()?.provider, 'local', 'Song zu Ende → nächster Wunsch');
  assert.equal(queue.history()[0]?.status, 'played');
  // Überspringen während Spotify läuft → Spotify wird angehalten.
  queue.add({ ...spotifyTrack, trackId: 'zweiterSongXXXXXXXXXXX' }, { name: 'Cem', source: 'web' });
  queue.next('skipped');
  await conductor.sync();
  assert.ok((fake.last('/me/player/play')?.body ?? '').includes('zweiterSong'));
  const pausesBefore = fake.calls.filter((c) => c.url.includes('/pause')).length;
  queue.next('skipped');
  await conductor.sync();
  assert.equal(fake.calls.filter((c) => c.url.includes('/pause')).length, pausesBefore + 1, 'Spotify wird beim Überspringen angehalten');
});
