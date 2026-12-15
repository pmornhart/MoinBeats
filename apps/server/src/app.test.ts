import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp, SESSION_COOKIE } from './app.ts';
import { openDb } from './db.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CODE = 'ABCD-1234';
const PASSWORD = 'geheim-genug-123';
const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;
const HTTP_BAD_REQUEST = 400;
const HTTP_TOO_MANY = 429;
const LOGIN_ATTEMPTS = 6;

const musicDir = mkdtempSync(join(tmpdir(), 'mb-test-'));
const makeApp = async () => (await buildApp({ db: openDb(':memory:'), setupCode: CODE, version: '0.0.0-test', musicDir, publicUrl: 'http://127.0.0.1:3100' })).app;

const cookieOf = (setCookie: string | string[] | undefined): string => {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
};

test('Einrichtung, Anmeldung und Schutz der API', async () => {
  const app = await makeApp();
  const status = await app.inject({ method: 'GET', url: '/api/status' });
  assert.deepEqual(status.json(), { version: '0.0.0-test', setUp: false, loggedIn: false });

  assert.equal((await app.inject({ method: 'GET', url: '/api/providers' })).statusCode, HTTP_UNAUTHORIZED);

  const wrongCode = await app.inject({ method: 'POST', url: '/api/setup', payload: { code: 'NOPE', password: PASSWORD } });
  assert.equal(wrongCode.statusCode, HTTP_FORBIDDEN);

  const shortPw = await app.inject({ method: 'POST', url: '/api/setup', payload: { code: CODE, password: 'kurz' } });
  assert.equal(shortPw.statusCode, HTTP_BAD_REQUEST);

  const setup = await app.inject({ method: 'POST', url: '/api/setup', payload: { code: CODE.toLowerCase(), password: PASSWORD } });
  assert.equal(setup.statusCode, HTTP_OK);
  const cookie = cookieOf(setup.headers['set-cookie']);
  assert.ok(cookie.startsWith(`${SESSION_COOKIE}=`));

  const again = await app.inject({ method: 'POST', url: '/api/setup', payload: { code: CODE, password: PASSWORD } });
  assert.equal(again.statusCode, HTTP_CONFLICT);

  const providers = await app.inject({ method: 'GET', url: '/api/providers', headers: { cookie } });
  assert.equal(providers.statusCode, HTTP_OK);
  assert.ok(providers.json().providers.some((p: { id: string }) => p.id === 'applemusic'));

  await app.inject({ method: 'POST', url: '/api/logout', headers: { cookie } });
  assert.equal((await app.inject({ method: 'GET', url: '/api/providers', headers: { cookie } })).statusCode, HTTP_UNAUTHORIZED);

  const login = await app.inject({ method: 'POST', url: '/api/login', payload: { password: PASSWORD } });
  assert.equal(login.statusCode, HTTP_OK);
  await app.close();
});

test('Passwort-Raten wird gebremst', async () => {
  const app = await makeApp();
  await app.inject({ method: 'POST', url: '/api/setup', payload: { code: CODE, password: PASSWORD } });
  const codes = await Array.from({ length: LOGIN_ATTEMPTS }).reduce<Promise<number[]>>(async (prev) => {
    const list = await prev;
    const res = await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'falsch-falsch' } });
    return [...list, res.statusCode];
  }, Promise.resolve([]));
  assert.equal(codes.at(-1), HTTP_TOO_MANY);
  await app.close();
});

test('Passwort ändern meldet alte Sitzungen ab', async () => {
  const app = await makeApp();
  const setup = await app.inject({ method: 'POST', url: '/api/setup', payload: { code: CODE, password: PASSWORD } });
  const oldCookie = cookieOf(setup.headers['set-cookie']);
  const change = await app.inject({
    method: 'POST',
    url: '/api/password',
    headers: { cookie: oldCookie },
    payload: { current: PASSWORD, next: 'noch-geheimer-456' },
  });
  assert.equal(change.statusCode, HTTP_OK);
  const newCookie = cookieOf(change.headers['set-cookie']);
  assert.equal((await app.inject({ method: 'GET', url: '/api/providers', headers: { cookie: oldCookie } })).statusCode, HTTP_UNAUTHORIZED);
  assert.equal((await app.inject({ method: 'GET', url: '/api/providers', headers: { cookie: newCookie } })).statusCode, HTTP_OK);
  await app.close();
});
