import { useState, type FormEvent, type ReactElement } from 'react';
import { api } from '../api.ts';

interface Props {
  readonly setUp: boolean;
  readonly version: string;
  readonly onDone: () => Promise<void>;
}

/** Erster Start (Einrichtungs-Code + Passwort) oder Anmeldung. */
export function AuthPage({ setUp, version, onDone }: Props): ReactElement {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(setUp ? '/api/login' : '/api/setup', setUp ? { password } : { code, password });
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center">
      <form className="card auth" onSubmit={(e) => void submit(e)}>
        <div className="brand big">🎧 MoinBeats</div>
        <p className="muted">
          {setUp
            ? 'Melde dich mit deinem Passwort an.'
            : 'Willkommen! Gib den Einrichtungs-Code aus dem Server-Log ein und lege dein Passwort fest.'}
        </p>
        {!setUp && (
          <label>
            Einrichtungs-Code
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-1234" autoComplete="off" required />
          </label>
        )}
        <label>
          {setUp ? 'Passwort' : 'Neues Passwort (mind. 10 Zeichen)'}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={setUp ? 'current-password' : 'new-password'}
            required
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {setUp ? 'Anmelden' : 'Einrichten'}
        </button>
        <p className="muted small">Version {version}</p>
      </form>
    </div>
  );
}
