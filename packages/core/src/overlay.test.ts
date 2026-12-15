import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OVERLAY_SETTINGS, MAX_OVERLAY_QUEUE, overlayHint, overlayNow, sanitizeOverlaySettings } from './overlay.ts';
import type { QueueItem } from './queue.ts';

const TOO_MANY = 99;
const POSITION = 30_000;
const DURATION = 200_000;

const item: QueueItem = {
  id: 1, position: 1, status: 'playing', provider: 'spotify', trackId: 'x', title: 'One More Time', artist: 'Daft Punk',
  durationMs: DURATION, requestedBy: { name: 'lisa', source: 'twitch' }, addedAt: 0,
};

test('Overlay-Einstellungen werden bereinigt', () => {
  assert.deepEqual(sanitizeOverlaySettings(undefined), DEFAULT_OVERLAY_SETTINGS);
  const s = sanitizeOverlaySettings({ theme: 'neon', accent: '#00FF00', queueCount: TOO_MANY, showCover: false, hintText: '   ' });
  assert.equal(s.theme, 'neon');
  assert.equal(s.accent, '#00ff00');
  assert.equal(s.queueCount, MAX_OVERLAY_QUEUE);
  assert.equal(s.showCover, false);
  assert.equal(s.hintText, DEFAULT_OVERLAY_SETTINGS.hintText, 'leerer Text fällt auf Standard zurück');
  assert.equal(sanitizeOverlaySettings({ theme: 'rosa', accent: 'red', queueCount: 0 }).queueCount, 1);
  assert.equal(sanitizeOverlaySettings({ accent: 'red' }).accent, DEFAULT_OVERLAY_SETTINGS.accent);
});

test('Läuft gerade: erst Warteschlange, dann PC', () => {
  const label = (id: string): string => id.toUpperCase();
  const fromQueue = overlayNow(item, { paused: true, positionMs: POSITION }, { title: 'PC', artist: 'x', appName: 'Apple Music', positionMs: 0, durationMs: 0 }, label);
  assert.equal(fromQueue?.title, 'One More Time');
  assert.equal(fromQueue?.requestedBy, 'lisa');
  assert.equal(fromQueue?.sourceLabel, 'SPOTIFY');
  assert.equal(fromQueue?.paused, true);
  const fromPc = overlayNow(undefined, { paused: false, positionMs: 0 }, { title: 'Bürolied', artist: 'Die Ärzte', appName: 'Apple Music', positionMs: POSITION, durationMs: DURATION }, label);
  assert.equal(fromPc?.sourceLabel, 'Apple Music');
  assert.equal(fromPc?.positionMs, POSITION);
  assert.equal(overlayNow(undefined, { paused: false, positionMs: 0 }, undefined, label), undefined);
});

test('Wunsch-Hinweis mit Präfix', () => {
  assert.equal(overlayHint(DEFAULT_OVERLAY_SETTINGS, '?', true), '🎵 Wünsch dir einen Song: ?sr <Songname oder Link>');
  assert.equal(overlayHint(DEFAULT_OVERLAY_SETTINGS, '!', false), DEFAULT_OVERLAY_SETTINGS.closedText);
});
