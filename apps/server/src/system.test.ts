import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FetchFn } from './providers/types.ts';
import { SystemService, UPDATE_REQUEST_FILE, installKind } from './system.ts';

const HTTP_NOT_FOUND = 404;
const LATER = 11 * 60_000;

const answer = (text: string, status = 200): FetchFn => (async () => new Response(text, { status })) as FetchFn;

test('Neue Version erkennen, Ergebnis zwischenspeichern, Fehler verständlich', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'mb-system-'));
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    return new Response('0.11.0\n');
  }) as FetchFn;
  const system = new SystemService({ version: '0.10.0', dataDir, install: 'lxc', fetchFn });
  const status = await system.status(false, 0);
  assert.equal(status.latest, '0.11.0');
  assert.equal(status.newer, true);
  assert.equal(status.canUpdate, true);
  await system.status(false, 1);
  assert.equal(calls, 1, 'innerhalb von 10 Minuten nicht neu fragen');
  await system.status(false, LATER);
  assert.equal(calls, 2);

  const broken = new SystemService({ version: '0.10.0', dataDir, fetchFn: answer('<html>', HTTP_NOT_FOUND) });
  const bad = await broken.status();
  assert.equal(bad.newer, false);
  assert.match(bad.latestError ?? '', /404/);
  assert.equal(bad.install, 'manuell');
  const garbage = await new SystemService({ version: '0.10.0', dataDir, fetchFn: answer('<html>') }).status();
  assert.match(garbage.latestError ?? '', /keine Versionsnummer/);
});

test('Update anstoßen nur bei LXC, Protokoll wird gelesen', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'mb-system-'));
  const docker = new SystemService({ version: '0.10.0', dataDir, install: 'docker', fetchFn: answer('0.10.0') });
  assert.throws(() => docker.requestUpdate(), /docker compose/);
  const lxc = new SystemService({ version: '0.10.0', dataDir, install: 'lxc', fetchFn: answer('0.10.0') });
  lxc.requestUpdate();
  assert.equal(existsSync(join(dataDir, UPDATE_REQUEST_FILE)), true);
  writeFileSync(join(dataDir, 'update.log'), `${Array.from({ length: 50 }, (_, i) => `Zeile ${i}`).join('\n')}\n`);
  const status = await lxc.status();
  assert.equal(status.requested, true);
  assert.equal(status.newer, false);
  assert.equal(status.log.split('\n').length, 40);
  assert.equal(installKind('irgendwas'), 'manuell');
});
