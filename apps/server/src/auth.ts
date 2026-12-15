import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { getSetting, setSetting, type Db } from './db.ts';

const PASSWORD_KEY = 'admin.passwordHash';
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const TOKEN_BYTES = 32;
const SETUP_CODE_BYTES = 4;
const DAY_MS = 86_400_000;
const SESSION_DAYS = 30;
export const SESSION_MS = SESSION_DAYS * DAY_MS;
export const MIN_PASSWORD_LENGTH = 10;
const LOGIN_MAX_FAILS = 5;
const MINUTE_MS = 60_000;
const LOGIN_WINDOW_MINUTES = 15;
const LOGIN_WINDOW_MS = LOGIN_WINDOW_MINUTES * MINUTE_MS;

export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES);
  const key = scryptSync(password, salt, KEY_BYTES);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

export function isSetUp(db: Db): boolean {
  return getSetting(db, PASSWORD_KEY) !== undefined;
}

export function setPassword(db: Db, password: string): void {
  setSetting(db, PASSWORD_KEY, hashPassword(password));
}

export function checkPassword(db: Db, password: string): boolean {
  const stored = getSetting(db, PASSWORD_KEY);
  return stored !== undefined && verifyPassword(password, stored);
}

/** Einrichtungs-Code: aus SETUP_CODE oder zufällig (wird dann im Log gezeigt). */
export function makeSetupCode(fromEnv: string | undefined): string {
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  const raw = randomBytes(SETUP_CODE_BYTES).toString('hex').toUpperCase();
  return `${raw.slice(0, SETUP_CODE_BYTES)}-${raw.slice(SETUP_CODE_BYTES)}`;
}

export function sameText(a: string, b: string): boolean {
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right);
}

const tokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');

export function createSession(db: Db, now = Date.now()): string {
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)').run(tokenHash(token), now + SESSION_MS);
  return token;
}

export function isValidSession(db: Db, token: string | undefined, now = Date.now()): boolean {
  if (!token) return false;
  const row = db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').get(tokenHash(token)) as
    | { expires_at: number }
    | undefined;
  return row !== undefined && row.expires_at > now;
}

export function deleteSession(db: Db, token: string | undefined): void {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
}

export function deleteAllSessions(db: Db): void {
  db.prepare('DELETE FROM sessions').run();
}

/** Bremst Passwort-Raten: höchstens N Fehlversuche je Adresse in einem Zeitfenster. */
export class LoginLimiter {
  private readonly fails = new Map<string, { count: number; until: number }>();

  private readonly maxFails: number;
  private readonly windowMs: number;

  constructor(maxFails = LOGIN_MAX_FAILS, windowMs = LOGIN_WINDOW_MS) {
    this.maxFails = maxFails;
    this.windowMs = windowMs;
  }

  blocked(ip: string, now = Date.now()): boolean {
    const entry = this.fails.get(ip);
    return entry !== undefined && entry.until > now && entry.count >= this.maxFails;
  }

  fail(ip: string, now = Date.now()): void {
    const entry = this.fails.get(ip);
    const fresh = !entry || entry.until <= now;
    this.fails.set(ip, { count: fresh ? 1 : entry.count + 1, until: fresh ? now + this.windowMs : entry.until });
  }

  reset(ip: string): void {
    this.fails.delete(ip);
  }
}
