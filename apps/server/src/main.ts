import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { isSetUp, makeSetupCode } from './auth.ts';
import { openDb } from './db.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEFAULT_PORT = 3100;

if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));

const port = Number(process.env.PORT) || DEFAULT_PORT;
/*
 * Schrägstriche am Ende der Adresse.
 * Matches: "https://x.de/" (das "/"), "https://x.de//"
 * Rejects: "https://x.de"
 * https://regex101.com/?regex=%2F%2B%24
 */
const TRAILING_SLASHES = /\/+$/;
const publicUrl = (process.env.PUBLIC_URL ?? `http://127.0.0.1:${port}`).replace(TRAILING_SLASHES, '');
const dataDir = resolve(ROOT, process.env.DATA_DIR ?? 'data');
const version = readFileSync(join(ROOT, 'VERSION'), 'utf8').trim();

const db = openDb(join(dataDir, 'moinbeats.db'));
const setupCode = makeSetupCode(process.env.SETUP_CODE);

const { app } = await buildApp({
  db,
  setupCode,
  version,
  webDir: join(ROOT, 'apps/web/dist'),
  musicDir: join(dataDir, 'music'),
  publicUrl,
  background: true,
  secureCookies: publicUrl.startsWith('https://'),
  dataDir,
  install: process.env.MB_INSTALL,
  versionUrl: process.env.MB_VERSION_URL || undefined,
});

await app.listen({ port, host: '0.0.0.0' });
console.log(`🎧 MoinBeats ${version} läuft auf ${publicUrl}`);
if (!isSetUp(db)) console.log(`🔑 Einrichtungs-Code für den ersten Start: ${setupCode}`);

const stop = async (): Promise<void> => {
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
