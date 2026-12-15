import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHAT_SETTINGS, parseChatCommand, roleAtLeast, sanitizeChatSettings } from './chat.ts';

const MANY_VOTES = 500;
const MAX_VOTES = 100;

test('Befehle mit Haupt- und Zusatznamen erkennen', () => {
  assert.deepEqual(parseChatCommand('!sr  daft punk  one more time', DEFAULT_CHAT_SETTINGS), { id: 'sr', name: 'sr', args: 'daft punk one more time' });
  assert.equal(parseChatCommand('!SongRequest x', DEFAULT_CHAT_SETTINGS)?.id, 'sr');
  assert.equal(parseChatCommand('!currentsong', DEFAULT_CHAT_SETTINGS)?.id, 'song');
  assert.equal(parseChatCommand('hallo !sr', DEFAULT_CHAT_SETTINGS), undefined);
  assert.equal(parseChatCommand('!', DEFAULT_CHAT_SETTINGS), undefined);
  assert.equal(parseChatCommand('!gibtsnicht', DEFAULT_CHAT_SETTINGS), undefined);
});

test('Eigene Namen, Präfix und ausgeschaltete Befehle', () => {
  const settings = sanitizeChatSettings({ prefix: '?', commands: { sr: { aliases: ['?wunsch', 'mit leerzeichen'] }, skip: { enabled: false } } });
  assert.deepEqual(settings.commands.sr.aliases, ['wunsch']);
  assert.equal(parseChatCommand('?wunsch abc', settings)?.id, 'sr');
  assert.equal(parseChatCommand('!sr abc', settings), undefined);
  assert.equal(parseChatCommand('?skip', settings), undefined);
});

test('Rollen und Grenzen', () => {
  assert.ok(roleAtLeast('broadcaster', 'mod'));
  assert.ok(!roleAtLeast('vip', 'mod'));
  const settings = sanitizeChatSettings({ voteskipNeeded: MANY_VOTES, commands: { skip: { role: 'quatsch' }, pause: { role: 'vip' } } });
  assert.equal(settings.voteskipNeeded, MAX_VOTES);
  assert.equal(settings.commands.skip.role, 'mod');
  assert.equal(settings.commands.pause.role, 'vip');
  assert.equal(sanitizeChatSettings(null).prefix, '!');
});
