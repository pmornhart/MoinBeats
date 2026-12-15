import { useEffect, useState, type ReactElement } from 'react';
import { api } from '../api.ts';

interface LinkInfo {
  readonly enabled: boolean;
  readonly token: string;
  readonly url: string;
}

/** Anbindung an Moin_Julia: Adresse und geheimer Schlüssel zum Eintragen im Moin_Julia-Dashboard. */
export function LinkBox(): ReactElement {
  const [info, setInfo] = useState<LinkInfo>();
  const [showKey, setShowKey] = useState(false);
  const [confirmRenew, setConfirmRenew] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        setInfo(await api<LinkInfo>('/api/link'));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    };
    void load();
  }, []);

  if (!info) return <section className="card">{error ? <p className="error">{error}</p> : <p className="muted">Lädt …</p>}</section>;

  const run = async (path: string, body: unknown, done: string): Promise<void> => {
    setError('');
    try {
      setInfo(await api<LinkInfo>(path, body));
      setMessage(done);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(info.token);
      setMessage('Schlüssel kopiert.');
    } catch {
      setShowKey(true);
    }
  };

  const renew = (): void => {
    if (!confirmRenew) {
      setConfirmRenew(true);
      return;
    }
    setConfirmRenew(false);
    void run('/api/link/renew', {}, 'Neuer Schlüssel – bitte auch in Moin_Julia eintragen.');
  };

  return (
    <section className="card" id="link-box">
      <div className="row between wrap">
        <h2>🤝 Über Moin_Julia</h2>
        <span className={info.enabled ? 'pill on' : 'pill off'}>{info.enabled ? '● Anbindung an' : '○ Anbindung aus'}</span>
      </div>
      <p className="muted small">
        Läuft Moin_Julia schon in deinem Twitch-/Kick-Chat? Dann braucht MoinBeats keinen eigenen Bot: Moin_Julia reicht die Musik-Befehle (<code>!sr</code>, <code>!song</code>, <code>!queue</code> …) hierher weiter und schreibt die Antwort in den Chat. Trag dafür Adresse und Schlüssel in Moin_Julia ein: <strong>Chatbot → Spotify → MoinBeats</strong>.
      </p>
      <label className="check">
        <input
          id="link-enabled"
          type="checkbox"
          checked={info.enabled}
          onChange={(event) => {
            const enabled = event.target.checked;
            setInfo({ ...info, enabled });
            void run('/api/link', { enabled }, enabled ? 'Anbindung an.' : 'Anbindung aus – Moin_Julia kommt nicht mehr rein.');
          }}
        />
        Moin_Julia darf Befehle schicken
      </label>
      {info.enabled && (
        <div className="grid-form">
          <label>
            Adresse von MoinBeats
            <input readOnly value={info.url} onFocus={(event) => event.target.select()} />
          </label>
          <label>
            Schlüssel
            <input id="link-token" readOnly type={showKey ? 'text' : 'password'} value={info.token} onFocus={(event) => event.target.select()} />
          </label>
          <div className="row wrap">
            <button className="primary" type="button" onClick={() => void copy()}>
              📋 Schlüssel kopieren
            </button>
            <button className="ghost" type="button" onClick={() => setShowKey(!showKey)}>
              {showKey ? 'Verstecken' : 'Zeigen'}
            </button>
            <button className={confirmRenew ? 'danger' : 'ghost'} type="button" onClick={renew} onBlur={() => setConfirmRenew(false)}>
              {confirmRenew ? 'Wirklich neuer Schlüssel?' : '🔁 Neuer Schlüssel'}
            </button>
          </div>
          <p className="muted small">Moin_Julia muss MoinBeats unter dieser Adresse erreichen können (gleiches Netz oder über das Internet mit HTTPS).</p>
        </div>
      )}
      {message && <p className="ok">{message}</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
