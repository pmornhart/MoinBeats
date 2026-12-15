import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMusicLink } from './links.ts';
import { PROVIDERS, PROVIDER_IDS, isProviderId, providerInfo } from './providers.ts';

const CASES: ReadonlyArray<readonly [string, string, string]> = [
  ['https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=abc', 'spotify', '4uLU6hMCjMI75M1A2tKUQC'],
  ['spotify:track:4uLU6hMCjMI75M1A2tKUQC', 'spotify', '4uLU6hMCjMI75M1A2tKUQC'],
  ['https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC', 'spotify', '4uLU6hMCjMI75M1A2tKUQC'],
  ['https://music.apple.com/de/album/never-gonna/1440857781?i=1440857796', 'applemusic', '1440857796'],
  ['https://music.apple.com/us/song/never-gonna/1440857796', 'applemusic', '1440857796'],
  ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ'],
  ['https://youtu.be/dQw4w9WgXcQ?t=3', 'youtube', 'dQw4w9WgXcQ'],
  ['https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RD', 'youtube', 'dQw4w9WgXcQ'],
  ['https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ'],
  ['https://soundcloud.com/rick/never-gonna?si=1', 'soundcloud', 'rick/never-gonna'],
  ['https://www.deezer.com/de/track/3135556', 'deezer', '3135556'],
  ['https://tidal.com/browse/track/77646168', 'tidal', '77646168'],
  ['https://listen.tidal.com/track/77646168', 'tidal', '77646168'],
];

test('erkennt Song-Links aller Anbieter', () => {
  CASES.forEach(([url, provider, id]) => {
    assert.deepEqual(parseMusicLink(url), { provider, id }, url);
  });
});

test('lehnt Nicht-Song-Links ab', () => {
  [
    'https://open.spotify.com/album/4uLU6hMCjMI75M1A2tKUQC',
    'https://music.apple.com/de/album/x/1440857781',
    'https://www.youtube.com/channel/UC123',
    'https://soundcloud.com/rick/sets/mix',
    'https://www.deezer.com/de/album/302127',
    'never gonna give you up',
  ].forEach((url) => assert.equal(parseMusicLink(url), undefined, url));
});

test('Anbieter-Katalog ist vollständig und eindeutig', () => {
  assert.deepEqual(
    PROVIDERS.map((p) => p.id),
    [...PROVIDER_IDS],
  );
  assert.equal(providerInfo('amazonmusic').capabilities.search, false);
  assert.ok(isProviderId('deezer'));
  assert.ok(!isProviderId('napster'));
  assert.throws(() => providerInfo('x' as never));
});
