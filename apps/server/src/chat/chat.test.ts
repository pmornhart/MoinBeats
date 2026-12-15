import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import type { ChatRole, Track } from '@moinbeats/core';
import { openDb } from '../db.ts';
import { QueueService } from '../queue.ts';
import { PlayerHub } from '../player.ts';
import type { ProviderRegistry } from '../providers/registry.ts';
import type { FetchFn } from '../providers/types.ts';
import { ChatCommandService, type ChatMessage } from './commands.ts';
import { KickChat, kickRole } from './kick.ts';
import { twitchRole } from './twitch.ts';

const HTTP_OK = 200;
const HTTP_BAD = 400;
const HTTP_UNAUTHORIZED = 401;
const VOLUME = 40;
const OLD_MS = 20 * 60 * 1000;

const song = (title: string): Track => ({ provider: 'youtube', trackId: title, title, artist: 'Band', durationMs: 1000, url: `https://youtu.be/${title}` });

/** Anbieter-Ersatz: „nix“ findet nichts, alles andere wird ein Song mit dem Text als Titel. */
const fakeProviders = {
  resolveText: async (text: string) => (text === 'nix' ? { error: 'Nichts gefunden.' } : { track: song(text) }),
} as unknown as ProviderRegistry;

const setup = () => {
  const db = openDb(':memory:');
  const queue = new QueueService(db);
  const player = new PlayerHub(db);
  const service = new ChatCommandService(db, queue, fakeProviders, player);
  const say = async (text: string, user = 'Anna', role: ChatRole = 'viewer') => service.handle({ platform: 'twitch', user, role, text });
  return { queue, player, service, say };
};

test('Chat: !sr, !song, !queue, !mysong, !wrongsong, !lastsong', async () => {
  const { queue, say } = setup();
  assert.match((await say('!sr')) ?? '', /so geht's/);
  assert.match((await say('!sr nix')) ?? '', /Nichts gefunden/);
  assert.match((await say('!sr Erster')) ?? '', /„Erster – Band“ läuft gleich/);
  queue.ensurePlaying();
  assert.match((await say('!songrequest Zweiter', 'Ben')) ?? '', /kommt als Nächstes/);
  assert.match((await say('!sr Dritter')) ?? '', /Platz 2/);
  assert.match((await say('!sr Dritter', 'Cem')) ?? '', /schon/);
  assert.match((await say('!song')) ?? '', /Gerade läuft: Erster – Band \(gewünscht von Anna\) https:\/\/youtu\.be\/Erster/);
  assert.match((await say('!queue')) ?? '', /1\. Zweiter – Band \(Ben\) \| 2\. Dritter – Band \(Anna\)/);
  assert.match((await say('!mysong')) ?? '', /Platz 2/);
  assert.match((await say('!wrongsong')) ?? '', /Dritter – Band“ ist raus/);
  assert.match((await say('!mysong')) ?? '', /keinen offenen Wunsch/);
  assert.match((await say('!lastsong')) ?? '', /noch nichts/);
  queue.next();
  assert.match((await say('!lastsong')) ?? '', /Davor lief: Erster/);
  assert.equal(await say('Hallo zusammen'), undefined);
});

test('Chat: Rechte, !skip, !voteskip, !volume, !sroff', async () => {
  const { queue, player, service, say } = setup();
  await say('!sr Eins');
  await say('!sr Zwei', 'Ben');
  queue.ensurePlaying();
  assert.match((await say('!skip')) ?? '', /nur für Mods/);
  assert.match((await say('!skip', 'Mod', 'mod')) ?? '', /Eins – Band“ übersprungen/);
  service.saveSettings({ ...service.settings(), voteskipNeeded: 2 });
  assert.match((await say('!voteskip', 'Anna')) ?? '', /1\/2/);
  assert.match((await say('!voteskip', 'anna')) ?? '', /1\/2/, 'gleiche Person zählt nur einmal');
  assert.match((await say('!vs', 'Cem')) ?? '', /Abgestimmt/);
  assert.match((await say(`!volume ${VOLUME}`, 'Chef', 'broadcaster')) ?? '', /40 %/);
  assert.equal(player.state().volume, VOLUME);
  assert.match((await say('!sroff', 'Mod', 'mod')) ?? '', /geschlossen/);
  assert.match((await say('!sr Drei')) ?? '', /gerade geschlossen/);
  assert.match((await say('!sr Drei', 'Mod', 'mod')) ?? '', /✅/, 'Mods dürfen trotzdem');
  service.saveSettings({ ...service.settings(), requestsOpen: true, cooldownSeconds: 60 });
  assert.match((await say('!sr Vier', 'Dora')) ?? '', /✅/);
  assert.match((await say('!sr Fünf', 'Dora')) ?? '', /noch 60 Sek\. warten/);
  service.saveSettings({ ...service.settings(), commands: { ...service.settings().commands, song: { enabled: false, role: 'viewer', aliases: [] } } });
  assert.equal(await say('!song'), undefined);
});

test('Rollen aus Twitch-Abzeichen und Kick-Badges', () => {
  assert.equal(twitchRole([{ set_id: 'subscriber' }, { set_id: 'moderator' }]), 'mod');
  assert.equal(twitchRole([]), 'viewer');
  assert.equal(kickRole([{ type: 'vip' }], false), 'vip');
  assert.equal(kickRole([], true), 'broadcaster');
});

test('Kick-Webhook: Signatur, Alter, doppelte Zustellung, Chat-Nachricht', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const fetchFn = (async () => new Response(JSON.stringify({ data: { public_key: pem } }), { status: HTTP_OK })) as FetchFn;
  const got: ChatMessage[] = [];
  const db = openDb(':memory:');
  const kick = new KickChat(db, (message) => got.push(message), fetchFn);
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
    'chat.kick',
    JSON.stringify({ clientId: 'a', clientSecret: 'b', channel: '', tokens: { access: 'x', refresh: 'y', expiresAt: Date.now() + OLD_MS, userId: '7', login: 'kanal' } }),
  );
  const body = JSON.stringify({ message_id: 'm1', content: '!song', broadcaster: { user_id: 7 }, sender: { user_id: 9, username: 'Zoe', identity: { badges: [{ type: 'moderator' }] } } });
  const timestamp = new Date().toISOString();
  const signature = sign('RSA-SHA256', Buffer.from(`id1.${timestamp}.${body}`), privateKey).toString('base64');
  const hook = { messageId: 'id1', timestamp, signature, type: 'chat.message.sent', body };
  assert.equal(await kick.webhook({ ...hook, signature: 'kaputt' }), HTTP_UNAUTHORIZED);
  assert.equal(await kick.webhook({ ...hook, timestamp: new Date(Date.now() - OLD_MS).toISOString() }), HTTP_BAD);
  assert.equal(await kick.webhook(hook), HTTP_OK);
  assert.equal(await kick.webhook(hook), HTTP_OK);
  assert.deepEqual(got, [{ platform: 'kick', user: 'Zoe', role: 'mod', text: '!song' }]);
});
