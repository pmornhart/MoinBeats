import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { api } from '../api.ts';

interface SystemStatus {
  readonly version: string;
  readonly latest?: string;
  readonly latestError?: string;
  readonly newer: boolean;
  readonly install: 'lxc' | 'docker' | 'manuell';
  readonly canUpdate: boolean;
  readonly requested: boolean;
  readonly log: string;
}

const POLL_MS = 3000;
const INSTALL_LABELS: Readonly<Record<SystemStatus['install'], string>> = {
  lxc: 'Proxmox / Linux-Dienst',
  docker: 'Docker',
  manuell: 'von Hand gestartet',
};

/** Neue Version erkennen und per Knopf aktualisieren (Proxmox/LXC), sonst die passenden Befehle zeigen. */
export function UpdateBox(): ReactElement {
  const [status, setStatus] = useState<SystemStatus>();
  const [running, setRunning] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [startVersion, setStartVersion] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async (force = false): Promise<SystemStatus | undefined> => {
    try {
      const next = await api<SystemStatus>(`/api/system${force ? '?neu=1' : ''}`);
      setStatus(next);
      setRestarting(false);
      return next;
    } catch {
      // Während des Updates startet MoinBeats neu – dann ist der Server kurz weg.
      setRestarting(true);
      return undefined;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => {
      const check = async (): Promise<void> => {
        const next = await load();
        if (next && next.version !== startVersion) setRunning(false);
        if (next && !next.requested && next.log.includes('fehlgeschlagen')) setRunning(false);
      };
      void check();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [running, startVersion, load]);

  if (!status) return <section className="card narrow"><p className="muted">Lädt …</p></section>;

  const start = async (): Promise<void> => {
    setError('');
    try {
      await api('/api/system/update', {});
      setStartVersion(status.version);
      setRunning(true);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const finished = !running && startVersion !== '' && status.version !== startVersion;

  return (
    <section className="card narrow" id="update-box">
      <h2>🔄 Update</h2>
      <p>
        Installiert: <strong>{status.version}</strong>
        {status.latest && (
          <>
            {' '}
            · Neueste: <strong>{status.latest}</strong>
          </>
        )}
        <span className="muted small"> · {INSTALL_LABELS[status.install]}</span>
      </p>
      {status.latestError && <p className="muted small">{status.latestError}</p>}
      {!status.newer && !status.latestError && !finished && <p className="ok">✅ MoinBeats ist aktuell.</p>}
      {finished && <p className="ok">✅ Update fertig – jetzt läuft {status.version}. Seite neu laden, damit auch die Webseite neu ist.</p>}

      {status.newer && status.canUpdate && !running && (
        <button className="primary" id="update-start" onClick={() => void start()}>
          Auf {status.latest} aktualisieren
        </button>
      )}
      {status.requested && !running && <p className="muted">⏳ Update ist angefordert und startet gleich …</p>}
      {running && <p className="muted">{restarting ? '⏳ MoinBeats startet neu …' : '⏳ Update läuft – Sicherung, neuer Code, bauen, neu starten …'}</p>}
      {status.newer && status.install === 'docker' && (
        <p className="small">
          Im Ordner mit der <code>docker-compose.yml</code>: <code>git pull &amp;&amp; docker compose up -d --build</code>
        </p>
      )}
      {status.newer && status.install === 'manuell' && (
        <p className="small">
          Im MoinBeats-Ordner: <code>git pull &amp;&amp; pnpm install &amp;&amp; pnpm build</code>, dann neu starten.
        </p>
      )}
      <div className="row wrap">
        <button className="ghost" onClick={() => void load(true)}>
          Jetzt nach Updates suchen
        </button>
      </div>
      {status.log && (
        <details open={running}>
          <summary className="small">Protokoll vom letzten Update</summary>
          <pre className="update-log">{status.log}</pre>
        </details>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
