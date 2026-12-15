import { useEffect, useState, type ReactElement } from 'react';
import { api } from '../api.ts';

interface SpotifyStatus {
  readonly connected: boolean;
  readonly userName: string;
  readonly premium: boolean;
  readonly redirectUri: string;
  readonly error: string;
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Spotify verbinden: Anleitung mit Redirect-URI, Verbinden/Trennen, Gerät prüfen. */
export function SpotifyBox({ ready }: { readonly ready: boolean }): ReactElement {
  const [status, setStatus] = useState<SpotifyStatus>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);

  const load = async (): Promise<void> => {
    try {
      setStatus(await api<SpotifyStatus>('/api/spotify'));
    } catch (err) {
      setError(errorText(err));
    }
  };

  useEffect(() => {
    void load();
    const result = new URLSearchParams(window.location.search).get('spotify');
    if (result === 'ok') setMessage('Spotify ist verbunden. 🎉');
    else if (result) setError(result);
    if (result) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  const disconnect = async (): Promise<void> => {
    if (!confirm) return setConfirm(true);
    setConfirm(false);
    await api('/api/spotify/disconnect', {});
    setMessage('Spotify getrennt.');
    await load();
  };

  const check = async (): Promise<void> => {
    setMessage('');
    setError('');
    try {
      const { playback } = await api<{ playback: { isPlaying: boolean; track?: { title: string; artist: string } } | null }>('/api/spotify/check', {});
      setMessage(playback?.track ? `Spotify spielt gerade: ${playback.track.title} – ${playback.track.artist}` : 'Spotify ist erreichbar, spielt aber gerade nichts.');
    } catch (err) {
      setError(errorText(err));
    }
  };

  if (!status) return <></>;
  return (
    <div className="setup spotify-box">
      {status.connected ? (
        <>
          <p>
            ✅ Verbunden als <strong>{status.userName}</strong> ({status.premium ? 'Premium' : 'Free – Steuerung geht nur mit Premium'})
          </p>
          <div className="row wrap">
            <button type="button" onClick={() => void check()}>
              Verbindung prüfen
            </button>
            <button type="button" className={confirm ? 'danger' : 'ghost'} onClick={() => void disconnect()} onBlur={() => setConfirm(false)}>
              {confirm ? 'Wirklich trennen?' : 'Trennen'}
            </button>
          </div>
        </>
      ) : (
        <>
          <ol className="steps small">
            <li>
              Auf <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">developer.spotify.com/dashboard</a> eine App anlegen (Web API).
            </li>
            <li>
              Als Redirect-URI genau das eintragen: <code id="spotify-redirect">{status.redirectUri}</code>
            </li>
            <li>Client-ID und Client-Secret hier eintragen, einschalten, speichern.</li>
            <li>MoinBeats beim Verbinden genau über diese Adresse geöffnet haben (Spotify erlaubt kein „localhost“, nur https oder 127.0.0.1).</li>
            <li>Unter „User Management“ deine Spotify-E-Mail eintragen.</li>
          </ol>
          <a className={ready ? 'button primary' : 'button disabled'} href={ready ? '/api/spotify/connect' : undefined} aria-disabled={!ready}>
            Mit Spotify verbinden
          </a>
          {!ready && <p className="small muted">Erst Client-ID und Secret speichern.</p>}
        </>
      )}
      {status.error && status.connected && <p className="error small">Letzter Fehler: {status.error}</p>}
      {message && <p className="ok">{message}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
