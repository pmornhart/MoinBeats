import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Track } from '@moinbeats/core';
import { openDb } from './db.ts';
import { QueueService } from './queue.ts';
import type { ProviderRegistry } from './providers/registry.ts';
import type { FetchFn } from './providers/types.ts';
import { DjService, parseSuggestions } from './dj.ts';

const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const THREE = 3;

const song = (text: string): Track => ({ provider: 'deezer', trackId: text, title: text, artist: 'Band', durationMs: 1000 });
const providers = { resolveText: async (text: string) => (text.includes('Gibtsnicht') ? { error: 'Nichts gefunden.' } : { track: song(text) }) } as unknown as ProviderRegistry;
const SONGS = { songs: [{ artist: 'Massive Attack', title: 'Teardrop' }, { artist: 'X', title: 'Gibtsnicht' }, { artist: 'Air', title: 'La femme d’argent' }] };

/** Falscher KI-Dienst: merkt sich Adresse und Anfrage. */
const fakeAi = (calls: Array<{ url: string; body: Record<string, unknown>; headers: Record<string, string> }>, reply: unknown, status = HTTP_OK): FetchFn =>
  (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const raw = input instanceof Request ? await input.text() : String(init?.body ?? '{}');
    const given = (input instanceof Request ? input.headers : init?.headers) as Headers | Record<string, string> | undefined;
    const headers: Record<string, string> = typeof (given as Headers | undefined)?.forEach === 'function' ? {} : { ...(given as Record<string, string> | undefined) };
    if (typeof (given as Headers | undefined)?.forEach === 'function') (given as Headers).forEach((value, key) => (headers[key.toLowerCase()] = value));
    calls.push({ url, body: JSON.parse(raw) as Record<string, unknown>, headers });
    return new Response(JSON.stringify(reply), { status, headers: { 'content-type': 'application/json' } });
  }) as FetchFn;

test('Songliste lesen: mit Text drumherum, Grenze, kaputte Einträge', () => {
  assert.equal(parseSuggestions(`Klar! \`\`\`json\n${JSON.stringify(SONGS)}\n\`\`\``, 2).length, 2);
  assert.deepEqual(parseSuggestions('{"songs":[{"artist":"A"},{"title":" T "}]}', THREE), [{ artist: '', title: 'T' }]);
  assert.throws(() => parseSuggestions('keine Ahnung', THREE), /keine Songliste/);
});

test('OpenAI-kompatibel (z. B. Ollama): Anfrage, Songs in die Warteschlange, Nicht-Gefundenes gemeldet', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown>; headers: Record<string, string> }> = [];
  const db = openDb(':memory:');
  const queue = new QueueService(db);
  const dj = new DjService(db, queue, providers, fakeAi(calls, { choices: [{ message: { content: JSON.stringify(SONGS) } }] }));
  dj.save({ provider: 'openai', baseUrl: 'http://ollama:11434/v1/', model: 'llama3.1' });
  const result = await dj.play('was Ruhiges', THREE, 'KI-DJ');
  assert.equal(calls[0]?.url, 'http://ollama:11434/v1/chat/completions');
  assert.equal(calls[0]?.body.model, 'llama3.1');
  assert.equal(calls[0]?.headers.authorization, undefined, 'ohne Schlüssel kein Authorization-Header');
  assert.equal(result.added.length, 2);
  assert.match(result.failed[0] ?? '', /Gibtsnicht – X \(Nichts gefunden/);
  assert.equal(queue.list()[0]?.requestedBy?.source, 'dj');
});

test('NVIDIA (kostenlos): Schlüssel als Bearer, <think> wird ignoriert, 403 heißt falscher Schlüssel', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown>; headers: Record<string, string> }> = [];
  const db = openDb(':memory:');
  const queue = new QueueService(db);
  const thinking = `<think>Vielleicht {"songs":[{"title":"Falsch"}]}? Nein.</think>${JSON.stringify(SONGS)}`;
  const dj = new DjService(db, queue, providers, fakeAi(calls, { choices: [{ message: { content: thinking } }] }));
  dj.save({ provider: 'openai', baseUrl: 'https://integrate.api.nvidia.com/v1', model: 'moonshotai/kimi-k3.1-pro', apiKey: 'nvapi-test' });
  const result = await dj.play('90er Eurodance', THREE, 'KI-DJ');
  assert.equal(calls[0]?.url, 'https://integrate.api.nvidia.com/v1/chat/completions');
  assert.equal(calls[0]?.headers.authorization, 'Bearer nvapi-test');
  assert.equal(result.added.length, 2);
  const denied = new DjService(db, queue, providers, fakeAi([], { status: 403 }, HTTP_FORBIDDEN));
  denied.save({ provider: 'openai', baseUrl: 'https://integrate.api.nvidia.com/v1', model: 'moonshotai/kimi-k3.1-pro', apiKey: 'nvapi-falsch' });
  await assert.rejects(denied.play('egal', THREE, 'KI-DJ'), /lehnt den Schlüssel ab/);
});

test('Claude: offizielles SDK, Standardmodell, Schlüssel bleibt geheim, Fehler verständlich', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown>; headers: Record<string, string> }> = [];
  const message = { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: JSON.stringify(SONGS) }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } };
  const db = openDb(':memory:');
  const dj = new DjService(db, new QueueService(db), providers, fakeAi(calls, message));
  await assert.rejects(dj.play('chill', 1, 'x'), /Claude-API-Schlüssel/);
  dj.save({ provider: 'claude', apiKey: 'sk-test' });
  assert.equal(JSON.stringify(dj.publicSettings()).includes('sk-test'), false);
  const songs = await dj.suggest('chill', THREE);
  assert.equal(songs[0]?.title, 'Teardrop');
  assert.match(calls[0]?.url ?? '', /\/v1\/messages/);
  assert.equal(calls[0]?.body.model, 'claude-opus-5-5');
  assert.ok([calls[0]?.headers['x-api-key'], calls[0]?.headers.authorization].some((value) => value?.endsWith('sk-test')), 'Schlüssel wird mitgeschickt');
  const failing = new DjService(db, new QueueService(db), providers, fakeAi([], { type: 'error', error: { type: 'authentication_error', message: 'no' } }, HTTP_UNAUTHORIZED));
  await assert.rejects(failing.suggest('chill', 1), /lehnt den API-Schlüssel ab/);
});
