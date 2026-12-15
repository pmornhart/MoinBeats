import { useState, type FormEvent, type ReactElement } from 'react';
import { api } from '../api.ts';
import { UpdateBox } from './UpdateBox.tsx';

export function SettingsPage(): ReactElement {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setMessage('');
    setError('');
    try {
      await api('/api/password', { current, next });
      setCurrent('');
      setNext('');
      setMessage('Passwort geändert. Andere Geräte sind jetzt abgemeldet.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      <h1>⚙️ Einstellungen</h1>
      <form className="card narrow" onSubmit={(e) => void save(e)}>
        <h2>Passwort ändern</h2>
        <label>
          Altes Passwort
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        </label>
        <label>
          Neues Passwort (mind. 10 Zeichen)
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required />
        </label>
        {message && <p className="ok">{message}</p>}
        {error && <p className="error">{error}</p>}
        <button className="primary">Speichern</button>
      </form>
      <UpdateBox />
    </>
  );
}
