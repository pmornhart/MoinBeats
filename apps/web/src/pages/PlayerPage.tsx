import { useEffect, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import { formatDuration, trackLabel } from '@moinbeats/core';
import { DesktopBox } from './DesktopBox.tsx';
import { api } from '../api.ts';
import { useLive } from '../live.ts';

interface LibraryEntry {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly durationMs: number;
}

const BYTES_PER_MB = 1_048_576;
const MAX_MB = 100;

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function PlayerPage(): ReactElement {
  const { items, player } = useLive();
  const [key, setKey] = useState('');
  const [entries, setEntries] = useState<readonly LibraryEntry[]>([]);
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmKey, setConfirmKey] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const playerUrl = key ? `${window.location.origin}/play?key=${encodeURIComponent(key)}` : '';
  const current = items.find((item) => item.status === 'playing');

  const loadLibrary = async (q = search): Promise<void> => {
    try {
      setEntries((await api<{ entries: LibraryEntry[] }>(`/api/library?q=${encodeURIComponent(q)}`)).entries);
    } catch (err) {
      setError(errorText(err));
    }
  };

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        setKey((await api<{ key: string }>('/api/player')).key);
      } catch (err) {
        setError(errorText(err));
      }
    };
    void load();
    void loadLibrary('');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Öffnen
  }, []);

  const act = async (path: string, body: unknown, done = ''): Promise<void> => {
    setError('');
    setMessage('');
    try {
      await api(path, body);
      setMessage(done);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = [...(event.target.files ?? [])];
    if (files.length === 0) return;
    const tooBig = files.find((file) => file.size > MAX_MB * BYTES_PER_MB);
    if (tooBig) return setError(`${tooBig.name} ist größer als ${MAX_MB} MB.`);
    const form = new FormData();
    files.forEach((file) => form.append('files', file));
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/library', { method: 'POST', body: form, credentials: 'same-origin' });
      const data = (await response.json()) as { added?: unknown[]; skipped?: string[]; error?: string };
      if (!response.ok) throw new Error(data.error ?? `Fehler ${response.status}`);
      const skipped = data.skipped?.length ? ` Nicht übernommen: ${data.skipped.join(', ')}` : '';
      setMessage(`${data.added?.length ?? 0} Datei(en) hochgeladen.${skipped}`);
      await loadLibrary();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const renewKey = async (): Promise<void> => {
    if (!confirmKey) return setConfirmKey(true);
    setConfirmKey(false);
    try {
      setKey((await api<{ key: string }>('/api/player/key', {})).key);
      setMessage('Neuer Link erstellt. Den alten Link in OBS bitte ersetzen.');
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <>
      <h1>▶️ Player</h1>
      {message && <p className="ok">{message}</p>}
      {error && <p className="error">{error}</p>}

      <section className="card">
        <div className="row between">
          <h2>Steuerung</h2>
          <span className={player?.online ? 'pill on' : 'pill off'}>{player?.online ? '● Player verbunden' : '○ Player nicht offen'}</span>
        </div>
        <p>{current ? <strong>{trackLabel(current)}</strong> : <span className="muted">Gerade läuft nichts.</span>}</p>
        <div className="row wrap">
          {player?.paused ? (
            <button onClick={() => void act('/api/player/command', { type: 'play' })}>▶️ Weiter</button>
          ) : (
            <button onClick={() => void act('/api/player/command', { type: 'pause' })}>⏸️ Pause</button>
          )}
          <button onClick={() => void act('/api/queue/skip', {}, 'Übersprungen.')}>⏭️ Überspringen</button>
          <label className="volume">
            🔊 {player?.volume ?? 0} %
            <input
              id="player-volume"
              type="range"
              min={0}
              max={100}
              value={player?.volume ?? 0}
              onChange={(e) => void act('/api/player/command', { type: 'volume', value: Number(e.target.value) })}
            />
          </label>
        </div>
      </section>

      <section className="card">
        <h2>Player öffnen</h2>
        <p className="muted small">
          Öffne den Link im Browser oder füge ihn in OBS als <strong>Browserquelle</strong> ein (Haken bei „Audio über OBS steuern“). Der Link ist geheim – nicht im Stream zeigen.
        </p>
        <div className="row wrap">
          <input id="player-url" readOnly value={playerUrl} onFocus={(e) => e.target.select()} aria-label="Player-Link" />
          <a className="button" href={playerUrl} target="_blank" rel="noreferrer">
            Öffnen
          </a>
          <button className={confirmKey ? 'danger' : 'ghost'} onClick={() => void renewKey()} onBlur={() => setConfirmKey(false)}>
            {confirmKey ? 'Wirklich neuen Link?' : '🔁 Neuer Link'}
          </button>
        </div>
      </section>

      <section className="card">
        <div className="row between wrap">
          <h2>Eigene Musik ({entries.length})</h2>
          <label className="button primary">
            {busy ? 'Lädt hoch …' : '⬆️ Dateien hochladen'}
            <input
              ref={fileInput}
              id="library-upload"
              type="file"
              accept=".mp3,.m4a,.aac,.ogg,.opus,.flac,.wav,audio/*"
              multiple
              hidden
              disabled={busy}
              onChange={(e) => void upload(e)}
            />
          </label>
        </div>
        <p className="muted small">MP3, M4A, AAC, OGG, OPUS, FLAC oder WAV, bis {MAX_MB} MB pro Datei. Titel und Künstler werden aus den Tags gelesen.</p>
        <input
          id="library-search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            void loadLibrary(e.target.value);
          }}
          placeholder="Suchen …"
          aria-label="Eigene Musik durchsuchen"
        />
        <ol className="queue">
          {entries.map((entry) => (
            <li key={entry.id}>
              <div className="item">
                <strong>{entry.title}</strong>
                <span className="muted">
                  {entry.artist || '–'} · {formatDuration(entry.durationMs)}
                </span>
              </div>
              <div className="actions">
                <button title="In die Warteschlange" aria-label="In die Warteschlange" onClick={() => void act('/api/queue/add', { provider: 'local', trackId: entry.id }, `${entry.title} ist in der Warteschlange.`)}>
                  ➕
                </button>
                <button
                  title="Löschen"
                  aria-label="Löschen"
                  onClick={async () => {
                    await act(`/api/library/${entry.id}/delete`, {}, `${entry.title} gelöscht.`);
                    await loadLibrary();
                  }}
                >
                  🗑️
                </button>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <DesktopBox />
    </>
  );
}
