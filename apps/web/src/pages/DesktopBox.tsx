import { useEffect, useState, type ReactElement } from 'react';
import { formatDuration } from '@moinbeats/core';
import { api, quiet } from '../api.ts';

interface DesktopState {
  readonly appName: string;
  readonly title: string;
  readonly artist: string;
  readonly playing: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly online: boolean;
}

const RELOAD_MS = 3000;
const BUTTONS = [
  ['previous', '⏮️', 'Zurück'],
  ['toggle', '⏯️', 'Play/Pause'],
  ['next', '⏭️', 'Weiter'],
] as const;

/** Player am Windows-PC (Apple-Music-App, Amazon Music …) über den Desktop-Helfer. */
export function DesktopBox(): ReactElement {
  const [state, setState] = useState<DesktopState | null>(null);
  const [sent, setSent] = useState('');

  useEffect(() => {
    const load = async (): Promise<void> => {
      const data = await quiet(api<{ state: DesktopState | null }>('/api/desktop'));
      if (data) setState(data.state);
    };
    void load();
    const timer = setInterval(() => void load(), RELOAD_MS);
    return () => clearInterval(timer);
  }, []);

  const send = async (type: string, label: string): Promise<void> => {
    await api('/api/desktop/command', { type });
    setSent(`„${label}“ geschickt – der Helfer führt es in ein paar Sekunden aus.`);
  };

  const online = state?.online === true;
  return (
    <section className="card" id="desktop-box">
      <div className="row between">
        <h2>🖥️ Player am PC</h2>
        <span className={online ? 'pill on' : 'pill off'}>{online ? '● Helfer verbunden' : '○ Helfer nicht gestartet'}</span>
      </div>
      <p className="muted small">
        Für Apple Music (App), Amazon Music und jeden anderen Player auf deinem Windows-PC: MoinBeats sieht, was läuft (für <code>!song</code> und Overlays), und kann
        ihn steuern (auch per <code>!skip</code>, <code>!pause</code>).
      </p>
      {online && state ? (
        <>
          <p>
            <strong>{state.title || '(kein Titel)'}</strong>
            {state.artist && ` – ${state.artist}`} <span className="muted small">· {state.appName} · {state.playing ? 'spielt' : 'pausiert'}</span>
            {state.durationMs > 0 && (
              <span className="muted small">
                {' '}
                · {formatDuration(state.positionMs)} / {formatDuration(state.durationMs)}
              </span>
            )}
          </p>
          <div className="row">
            {BUTTONS.map(([type, icon, label]) => (
              <button key={type} type="button" aria-label={label} title={label} onClick={() => void send(type, label)}>
                {icon}
              </button>
            ))}
          </div>
          {sent && <p className="muted small">{sent}</p>}
        </>
      ) : (
        <ol className="steps small">
          <li>
            Auf dem Windows-PC <a className="button" id="desktop-download" href="/api/desktop/helper.cmd" download>
              MoinBeats-Helfer.cmd herunterladen
            </a>
          </li>
          <li>Doppelklicken (bei „Der Computer wurde durch Windows geschützt“: „Weitere Informationen“ → „Trotzdem ausführen“).</li>
          <li>Fenster offen lassen – fertig. Die Datei enthält deinen geheimen Player-Schlüssel, also nicht weitergeben.</li>
        </ol>
      )}
    </section>
  );
}
