import { createHash, randomBytes } from 'node:crypto';
import { getJsonSetting, setJsonSetting, type Db } from '../db.ts';
import { ProviderError, type FetchFn } from '../providers/types.ts';

/** Gemeinsame Anmelde-Logik für Twitch und Kick: Zugangsdaten, Tokens, Erneuern. */

export interface PlatformTokens {
  readonly access: string;
  readonly refresh: string;
  readonly expiresAt: number;
  readonly userId: string;
  readonly login: string;
}

export interface PlatformConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly channel: string;
  readonly tokens?: PlatformTokens;
}

interface Pending {
  readonly verifier: string;
  readonly expires: number;
}

const STATE_BYTES = 16;
const VERIFIER_BYTES = 48;
const STATE_TTL_MS = 10 * 60 * 1000;
const REFRESH_EARLY_MS = 5 * 60 * 1000;
const MS_PER_SECOND = 1000;
const HTTP_UNAUTHORIZED = 401;
const HTTP_BAD_REQUEST = 400;
const MAX_CHANNEL = 40;

const base64url = (buffer: Buffer): string => buffer.toString('base64url');

export interface OAuthEndpoints {
  readonly name: string;
  readonly authorize: string;
  readonly token: string;
  readonly scopes: readonly string[];
  readonly pkce: boolean;
}

export class PlatformAccount {
  private readonly pending = new Map<string, Pending>();
  private readonly db: Db;
  private readonly key: string;
  private readonly endpoints: OAuthEndpoints;
  protected readonly fetchFn: FetchFn;

  constructor(db: Db, key: string, endpoints: OAuthEndpoints, fetchFn: FetchFn = fetch) {
    this.db = db;
    this.key = key;
    this.endpoints = endpoints;
    this.fetchFn = fetchFn;
  }

  config(): PlatformConfig {
    return getJsonSetting<PlatformConfig>(this.db, this.key, { clientId: '', clientSecret: '', channel: '' });
  }

  /** Leeres Secret behält das alte (es wird nie an den Browser geschickt). */
  saveApp(input: { clientId?: unknown; clientSecret?: unknown; channel?: unknown }): void {
    const old = this.config();
    const clientId = typeof input.clientId === 'string' ? input.clientId.trim() : old.clientId;
    const secret = typeof input.clientSecret === 'string' && input.clientSecret.trim() ? input.clientSecret.trim() : old.clientSecret;
    const channel = typeof input.channel === 'string' ? input.channel.trim().replace('@', '').toLowerCase().slice(0, MAX_CHANNEL) : old.channel;
    // Neue App → alte Anmeldung passt nicht mehr.
    const tokens = clientId === old.clientId ? old.tokens : undefined;
    setJsonSetting(this.db, this.key, { clientId, clientSecret: secret, channel, tokens });
  }

  disconnect(): void {
    setJsonSetting(this.db, this.key, { ...this.config(), tokens: undefined });
  }

  authorizeUrl(redirectUri: string, now = Date.now()): string {
    const { clientId, clientSecret } = this.config();
    if (!clientId || !clientSecret) throw new ProviderError(`Bitte zuerst Client-ID und Client-Secret für ${this.endpoints.name} speichern.`);
    [...this.pending.entries()].filter(([, entry]) => entry.expires < now).forEach(([state]) => this.pending.delete(state));
    const state = base64url(randomBytes(STATE_BYTES));
    const verifier = base64url(randomBytes(VERIFIER_BYTES));
    this.pending.set(state, { verifier, expires: now + STATE_TTL_MS });
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: this.endpoints.scopes.join(' '),
      state,
    });
    if (this.endpoints.pkce) {
      params.set('code_challenge_method', 'S256');
      params.set('code_challenge', base64url(createHash('sha256').update(verifier).digest()));
    }
    return `${this.endpoints.authorize}?${params}`;
  }

  /** Code gegen Tokens tauschen; who() holt Nutzer-ID und Namen mit dem neuen Token. */
  async finishLogin(state: string, code: string, redirectUri: string, who: (access: string) => Promise<{ userId: string; login: string }>): Promise<PlatformTokens> {
    const login = this.pending.get(state);
    this.pending.delete(state);
    if (!login || login.expires < Date.now()) throw new ProviderError('Die Anmeldung ist abgelaufen. Bitte nochmal auf „Verbinden“ klicken.');
    const { clientId, clientSecret } = this.config();
    const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret });
    if (this.endpoints.pkce) body.set('code_verifier', login.verifier);
    const data = await this.tokenCall(body);
    const user = await who(data.access_token);
    const tokens = this.toTokens(data, user, undefined);
    setJsonSetting(this.db, this.key, { ...this.config(), tokens });
    return tokens;
  }

  /** Gültiges Zugriffs-Token (erneuert kurz vor Ablauf). */
  async accessToken(force = false): Promise<string> {
    const config = this.config();
    const tokens = config.tokens;
    if (!tokens) throw new ProviderError(`${this.endpoints.name} ist nicht verbunden.`);
    if (!force && tokens.expiresAt - REFRESH_EARLY_MS > Date.now()) return tokens.access;
    const data = await this.tokenCall(
      new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh, client_id: config.clientId, client_secret: config.clientSecret }),
    );
    const next = this.toTokens(data, tokens, tokens.refresh);
    setJsonSetting(this.db, this.key, { ...this.config(), tokens: next });
    return next.access;
  }

  /** Aufruf mit Token; nach 401 einmal erneuern und wiederholen. */
  async call(url: string, init: RequestInit = {}): Promise<Response> {
    const send = async (token: string): Promise<Response> =>
      this.fetchFn(url, { ...init, headers: { ...this.extraHeaders(), ...(init.headers as Record<string, string>), authorization: `Bearer ${token}` } });
    const first = await send(await this.accessToken());
    if (first.status !== HTTP_UNAUTHORIZED) return first;
    return send(await this.accessToken(true));
  }

  protected extraHeaders(): Record<string, string> {
    return {};
  }

  private async tokenCall(body: URLSearchParams): Promise<{ access_token: string; refresh_token?: string; expires_in?: number }> {
    const response = await this.fetchFn(this.endpoints.token, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    if (response.status === HTTP_BAD_REQUEST || response.status === HTTP_UNAUTHORIZED) {
      throw new ProviderError(`${this.endpoints.name} lehnt die Anmeldung ab – Client-ID/Secret und Redirect-URL prüfen, dann neu verbinden.`);
    }
    if (!response.ok) throw new ProviderError(`${this.endpoints.name} antwortet mit Fehler ${response.status}.`);
    return (await response.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  }

  private toTokens(
    data: { access_token: string; refresh_token?: string; expires_in?: number },
    user: { userId: string; login: string },
    oldRefresh: string | undefined,
  ): PlatformTokens {
    return {
      access: data.access_token,
      refresh: data.refresh_token ?? oldRefresh ?? '',
      expiresAt: Date.now() + (data.expires_in ?? 0) * MS_PER_SECOND,
      userId: user.userId,
      login: user.login,
    };
  }
}
