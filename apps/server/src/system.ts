import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isNewerVersion, isVersion } from '@moinbeats/core';
import type { FetchFn } from './providers/types.ts';

/** Wie MoinBeats installiert ist – davon hängt ab, ob der Update-Knopf geht. */
export type InstallKind = 'lxc' | 'docker' | 'manuell';

export const DEFAULT_VERSION_URL = 'https://raw.githubusercontent.com/pmornhart/MoinBeats/main/VERSION';
const CACHE_MS = 10 * 60_000;
const LOG_LINES = 40;
/** Datei, auf die der systemd-Pfad-Wächter (moinbeats-update.path) reagiert. */
export const UPDATE_REQUEST_FILE = '.update-request';

export interface SystemStatus {
  readonly version: string;
  readonly latest?: string;
  readonly latestError?: string;
  readonly newer: boolean;
  readonly install: InstallKind;
  readonly canUpdate: boolean;
  /** Update angefordert, aber noch nicht gestartet. */
  readonly requested: boolean;
  readonly log: string;
}

export const installKind = (value: string | undefined): InstallKind => {
  if (value === 'lxc' || value === 'docker') return value;
  return 'manuell';
};

/** Neue Version auf GitHub erkennen und das Update anstoßen (nur bei der Proxmox-/LXC-Installation). */
export class SystemService {
  private readonly version: string;
  private readonly dataDir: string;
  private readonly install: InstallKind;
  private readonly versionUrl: string;
  private readonly fetchFn: FetchFn;
  private cached?: { readonly at: number; readonly latest?: string; readonly error?: string };

  constructor(options: { version: string; dataDir: string; install?: string; versionUrl?: string; fetchFn?: FetchFn }) {
    this.version = options.version;
    this.dataDir = options.dataDir;
    this.install = installKind(options.install);
    this.versionUrl = options.versionUrl ?? DEFAULT_VERSION_URL;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private async latest(force: boolean, now: number): Promise<{ latest?: string; error?: string }> {
    if (!force && this.cached && now - this.cached.at < CACHE_MS) return this.cached;
    try {
      const response = await this.fetchFn(this.versionUrl, { headers: { 'cache-control': 'no-cache' } });
      if (!response.ok) throw new Error(`GitHub antwortet mit ${response.status}`);
      const text = (await response.text()).trim();
      if (!isVersion(text)) throw new Error('GitHub liefert keine Versionsnummer');
      this.cached = { at: now, latest: text };
    } catch (err) {
      this.cached = { at: now, error: `Neue Version nicht prüfbar: ${err instanceof Error ? err.message : String(err)}` };
    }
    return this.cached;
  }

  private log(): string {
    const file = join(this.dataDir, 'update.log');
    if (!existsSync(file)) return '';
    return readFileSync(file, 'utf8').trimEnd().split('\n').slice(-LOG_LINES).join('\n');
  }

  async status(force = false, now = Date.now()): Promise<SystemStatus> {
    const { latest, error } = await this.latest(force, now);
    return {
      version: this.version,
      latest,
      latestError: error,
      newer: latest ? isNewerVersion(latest, this.version) : false,
      install: this.install,
      canUpdate: this.install === 'lxc',
      requested: existsSync(join(this.dataDir, UPDATE_REQUEST_FILE)),
      log: this.log(),
    };
  }

  /** Legt die Anforderungs-Datei an; systemd startet daraufhin /usr/bin/update als root. */
  requestUpdate(now = new Date()): void {
    if (this.install !== 'lxc') throw new Error('Der Update-Knopf geht nur bei der Proxmox-/Linux-Installation. Bei Docker: git pull && docker compose up -d --build');
    writeFileSync(join(this.dataDir, UPDATE_REQUEST_FILE), now.toISOString());
  }
}
