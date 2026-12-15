import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { trackLabel } from '@moinbeats/core';
import { api, quiet } from '../api.ts';
import { useLive, type PlayerCommand } from '../live.ts';

const REPORT_MS = 5000;
const PERCENT = 100;
const SKIP_UNPLAYABLE_MS = 3000;
const MS_PER_SECOND = 1000;

/**
 * Das Player-Fenster: läuft im Browser oder als OBS-Browserquelle (/play?key=…).
 * Spielt den aktuellen Song der Warteschlange ab und meldet, wenn er fertig ist.
 */
export function PlayerView({ playerKey }: { readonly playerKey: string }): ReactElement {
  const audio = useRef<HTMLAudioElement>(null);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState('');
  const q = `key=${encodeURIComponent(playerKey)}`;

  const onCommand = useCallback((command: PlayerCommand) => {
    const el = audio.current;
    if (command.type === 'reload') window.location.reload();
    if (!el) return;
    if (command.type === 'pause') el.pause();
    if (command.type === 'play') void quiet(el.play());
    if (command.type === 'volume') el.volume = command.value / PERCENT;
  }, []);

  const { items, player, connected } = useLive(playerKey, { onCommand });
  const current = items.find((item) => item.status === 'playing');
  const hasQueued = items.some((item) => item.status === 'queued');

  const report = useCallback(async () => {
    const el = audio.current;
    if (!el) return;
    await quiet(api(`/api/play/report?${q}`, { paused: el.paused, volume: Math.round(el.volume * PERCENT), positionMs: Math.round(el.currentTime * MS_PER_SECOND) }));
  }, [q]);

  const finish = useCallback(
    async (skipped: boolean) => {
      if (current) await quiet(api(`/api/play/ended?${q}`, { id: current.id, skipped }));
    },
    [current, q],
  );

  // Läuft nichts, aber es gibt Wünsche → Wiedergabe starten.
  useEffect(() => {
    if (started && !current && hasQueued) void quiet(api(`/api/play/start?${q}`, {}));
  }, [started, current, hasQueued, q]);

  // Neuer Song → Quelle setzen und abspielen.
  useEffect(() => {
    const el = audio.current;
    if (!el || !started) return undefined;
    setError('');
    if (!current) {
      el.removeAttribute('src');
      el.load();
      return undefined;
    }
    if (current.provider !== 'local' || !current.url) {
      setError(`${trackLabel(current)} kann dieser Player noch nicht abspielen – wird übersprungen.`);
      const timer = setTimeout(() => void finish(true), SKIP_UNPLAYABLE_MS);
      return () => clearTimeout(timer);
    }
    el.src = `${current.url}?${q}`;
    const play = async (): Promise<void> => {
      try {
        await el.play();
      } catch {
        setError('Der Browser hat das Abspielen blockiert – bitte einmal klicken.');
      }
    };
    void play();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur bei neuem Song neu laden
  }, [current?.id, started]);

  // Lautstärke vom Server übernehmen, sobald bekannt.
  useEffect(() => {
    if (audio.current && player) audio.current.volume = player.volume / PERCENT;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim ersten Zustand
  }, [player === undefined]);

  useEffect(() => {
    const timer = setInterval(() => void report(), REPORT_MS);
    return () => clearInterval(timer);
  }, [report]);

  const next = items.find((item) => item.status === 'queued');

  return (
    <div className="player-view" onClick={() => setStarted(true)}>
      <audio
        ref={audio}
        onEnded={() => void finish(false)}
        onError={() => current && void finish(true)}
        onPlay={() => void report()}
        onPause={() => void report()}
        onVolumeChange={() => void report()}
      />
      {!started ? (
        <button className="primary big-start" onClick={() => setStarted(true)}>
          ▶️ Player starten
        </button>
      ) : (
        <div className="now">
          <p className="muted small">{connected ? 'Läuft gerade' : 'Verbindung wird hergestellt …'}</p>
          <h1>{current ? current.title : 'Keine Wünsche in der Warteschlange'}</h1>
          {current && <p className="artist">{current.artist}</p>}
          {current?.requestedBy && <p className="muted">gewünscht von {current.requestedBy.name}</p>}
          {error && <p className="error">{error}</p>}
          {next && <p className="muted small">Als Nächstes: {trackLabel(next)}</p>}
        </div>
      )}
    </div>
  );
}
