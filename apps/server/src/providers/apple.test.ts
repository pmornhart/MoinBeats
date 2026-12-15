import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../db.ts';
import { LibraryService } from '../library.ts';
import { ProviderRegistry, localAdapter } from './registry.ts';
import { AppleMusicClient, appleAdapter, makeDeveloperToken, validateApple } from './apple.ts';
import type { FetchFn } from './types.ts';

const TEAM = 'ABCDE12345';
const KEY = 'KEY1234567';
const SONG = '1440857796';
const NOW_S = 1_800_000_000;
const THIRTY_DAYS_S = 2_592_000;
const DURATION = 213_573;
const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;
const RSA_BITS = 2048;

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const RSA_PEM = generateKeyPairSync('rsa', { modulusLength: RSA_BITS }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const song = {
  id: SONG,
  attributes: {
    name: 'Never Gonna Give You Up',
    artistName: 'Rick Astley',
    durationInMillis: DURATION,
    url: `https://music.apple.com/de/song/x/${SONG}`,
    contentRating: 'explicit',
    artwork: { url: 'https://is1.mzstatic.com/x/{w}x{h}bb.jpg' },
  },
};

const decode = (part: string | undefined): Record<string, unknown> => JSON.parse(Buffer.from(part ?? '', 'base64url').toString()) as Record<string, unknown>;

test('Developer-Token ist ein gültiges ES256-JWT', () => {
  const token = makeDeveloperToken(TEAM, KEY, PEM, NOW_S);
  const [header, payload, signature] = token.split('.');
  assert.deepEqual(decode(header), { alg: 'ES256', kid: KEY });
  assert.deepEqual(decode(payload), { iss: TEAM, iat: NOW_S, exp: NOW_S + THIRTY_DAYS_S });
  const ok = verify('sha256', Buffer.from(`${header}.${payload}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature ?? '', 'base64url'));
  assert.ok(ok, 'Signatur passt zum öffentlichen Schlüssel');
});

test('Eingaben werden geprüft', () => {
  assert.equal(validateApple({ teamId: TEAM, keyId: KEY, privateKey: PEM }), undefined);
  assert.ok(validateApple({ teamId: 'abc' })?.includes('Team-ID'));
  assert.ok(validateApple({ keyId: 'zu-lang-123' })?.includes('Key-ID'));
  assert.ok(validateApple({ storefront: 'DEU' })?.includes('Land'));
  assert.ok(validateApple({ privateKey: 'Quatsch' })?.includes('lässt sich nicht lesen'));
  assert.ok(validateApple({ privateKey: RSA_PEM })?.includes('kein Apple-Music-Schlüssel'));
});

test('Links und Suche über den Katalog', async () => {
  const calls: Array<{ url: string; auth: string }> = [];
  let status = HTTP_OK;
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, auth: ((init?.headers ?? {}) as Record<string, string>).authorization ?? '' });
    const body = url.includes('/search?') ? { results: { songs: { data: [song] } } } : { data: [song] };
    return new Response(JSON.stringify(body), { status });
  }) as FetchFn;
  const db = openDb(':memory:');
  const library = new LibraryService(db, mkdtempSync(join(tmpdir(), 'mb-apple-')));
  const client = new AppleMusicClient(() => registry.settings('applemusic'), fetchFn);
  const registry: ProviderRegistry = new ProviderRegistry(db, [localAdapter(library), appleAdapter(client)]);

  assert.throws(() => registry.save('applemusic', true, { teamId: TEAM, keyId: KEY, privateKey: 'kaputt' }));
  registry.save('applemusic', true, { teamId: TEAM, keyId: KEY, privateKey: PEM });
  assert.deepEqual(registry.searchOrder(), ['applemusic', 'local']);

  const link = await registry.resolveText(`https://music.apple.com/de/album/x/1440857781?i=${SONG}`);
  assert.equal(link.track?.title, 'Never Gonna Give You Up');
  assert.equal(link.track?.explicit, true);
  assert.equal(link.track?.image, 'https://is1.mzstatic.com/x/300x300bb.jpg');
  assert.ok(calls[0]?.url.endsWith(`/catalog/de/songs/${SONG}`));
  assert.ok(calls[0]?.auth.startsWith('Bearer ey'));

  const found = await registry.resolveText('never gonna');
  assert.equal(found.track?.trackId, SONG);
  assert.ok(calls.at(-1)?.url.includes('types=songs'));
  assert.equal(client.developerToken(), client.developerToken(), 'Token wird zwischengespeichert');

  status = HTTP_UNAUTHORIZED;
  const denied = await registry.resolveText(`https://music.apple.com/us/song/x/${SONG}`);
  assert.ok(denied.error?.includes('Apple lehnt den Schlüssel ab'));
  assert.equal(registry.publicList().find((p) => p.id === 'applemusic')?.fields.find((f) => f.key === 'privateKey')?.value, undefined);
});
