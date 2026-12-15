import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESKTOP_ONLINE_MS, DesktopHub, appName } from './desktop.ts';
import { buildHelperCmd } from './routes/desktop.ts';

const LATER = DESKTOP_ONLINE_MS + 1;
const LONG = 'x'.repeat(500);
const MAX_TEXT = 200;

test('Desktop-Helfer: Meldung, Befehle abholen, online/offline', () => {
  const hub = new DesktopHub();
  assert.equal(hub.state(), undefined);
  hub.command('pause');
  hub.command('next');
  const commands = hub.report({ app: 'AppleInc.AppleMusicWin_nzyj5cx40ttqa!App', title: LONG, artist: 'Band', playing: true, positionMs: -5 }, 0);
  assert.deepEqual(commands, ['pause', 'next']);
  assert.deepEqual(hub.report({}, 0), [], 'Befehle werden nur einmal geliefert');
  hub.report({ app: 'AppleInc.AppleMusicWin_nzyj5cx40ttqa!App', title: LONG, artist: 'Band', playing: true }, 0);
  assert.equal(hub.state(0)?.title.length, MAX_TEXT);
  assert.equal(hub.state(0)?.appName, 'Apple Music');
  assert.equal(hub.nowPlaying(0)?.artist, 'Band');
  assert.equal(hub.nowPlaying(LATER), undefined, 'nach 10 s ohne Meldung offline');
  hub.report({ title: 'Pause', playing: false }, 0);
  assert.equal(hub.nowPlaying(0), undefined, 'pausiert zählt nicht als „läuft“');
});

test('App-Namen', () => {
  assert.equal(appName('AmazonMobileLLC.AmazonMusic_kc6t79cpj4tp0!AmazonMusic.App'), 'Amazon Music');
  assert.equal(appName('Spotify.exe'), 'Spotify');
  assert.equal(appName('Firma.Unbekannt!App'), 'Unbekannt');
});

test('Helfer-Datei: Batch-Kopf, eingesetzte Adresse und Schlüssel, Windows-Zeilenenden', () => {
  const cmd = buildHelperCmd("http://mb.local:3100", "ab'c", "﻿$MoinUrl = '__MOINBEATS_URL__'\n$MoinKey = '__MOINBEATS_KEY__'\n");
  assert.ok(cmd.startsWith('@echo off\r\n'));
  assert.ok(cmd.includes("$MoinUrl = 'http://mb.local:3100'"));
  assert.ok(cmd.includes("$MoinKey = 'ab''c'"), 'Anführungszeichen werden verdoppelt');
  assert.ok(!cmd.includes('﻿'));
  assert.equal(cmd.split('\n').length, cmd.split('\r\n').length, 'nur CRLF');
  assert.ok(buildHelperCmd('http://x', 'k').includes('GlobalSystemMediaTransportControlsSessionManager'), 'echte Vorlage wird gefunden');
});
