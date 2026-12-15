import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RULES, checkRequest, formatDuration, trackLabel, type QueueItem, type Track } from './queue.ts';

const MINUTE = 60_000;
const SONG_MINUTES = 3;
const LONG_MINUTES = 12;
const [FIRST, SECOND, THIRD] = [1, 2, 3] as const;

const track = (trackId: string, extra: Partial<Track> = {}): Track => ({
  provider: 'local',
  trackId,
  title: `Song ${trackId}`,
  artist: 'Band',
  durationMs: SONG_MINUTES * MINUTE,
  ...extra,
});

const item = (trackId: string, name: string, index: number): QueueItem => ({
  ...track(trackId),
  id: index,
  position: index,
  status: 'queued',
  requestedBy: { name, source: 'twitch' },
  addedAt: 0,
});

const anna = { name: 'Anna', source: 'twitch' } as const;

test('Wunsch passt', () => {
  assert.equal(checkRequest([], track('a'), anna, DEFAULT_RULES), undefined);
});

test('Regeln greifen', () => {
  const queue = [item('a', 'anna', FIRST), item('b', 'Anna', SECOND), item('c', 'ANNA', THIRD)];
  assert.equal(checkRequest(queue, track('a'), { name: 'Ben', source: 'kick' }, DEFAULT_RULES), 'Der Song ist schon in der Warteschlange.');
  assert.equal(checkRequest(queue, track('d'), anna, DEFAULT_RULES), 'Du hast schon 3 Wünsche offen.');
  assert.equal(checkRequest(queue, track('d'), anna, DEFAULT_RULES, true), undefined);
  assert.equal(checkRequest([], track('x', { durationMs: LONG_MINUTES * MINUTE }), anna, DEFAULT_RULES), 'Der Song ist länger als 10 Minuten.');
  assert.equal(checkRequest([], track('x', { artist: 'Schlimme Band' }), anna, { ...DEFAULT_RULES, blocked: ['schlimme'] }), 'Dieser Song ist gesperrt.');
  assert.equal(checkRequest([], track('x', { explicit: true }), anna, { ...DEFAULT_RULES, blockExplicit: true }), 'Songs mit anstößigem Text sind ausgeschaltet.');
  assert.equal(checkRequest(queue, track('d'), { name: 'Ben', source: 'web' }, { ...DEFAULT_RULES, maxQueue: THIRD }), 'Die Warteschlange ist voll.');
});

test('Gespielte Songs zählen nicht mehr', () => {
  const played: QueueItem = { ...item('a', 'Anna', 1), status: 'played' };
  assert.equal(checkRequest([played], track('a'), anna, DEFAULT_RULES), undefined);
});

test('Anzeige-Helfer', () => {
  const ms = 215_000;
  assert.equal(formatDuration(ms), '3:35');
  assert.equal(formatDuration(0), '–');
  assert.equal(trackLabel({ title: 'Lied', artist: '' }), 'Lied');
  assert.equal(trackLabel({ title: 'Lied', artist: 'Band' }), 'Lied – Band');
});
