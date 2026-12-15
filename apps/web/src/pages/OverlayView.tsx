import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import type { OverlayKind, OverlayNow, OverlaySettings, QueueItem } from '@moinbeats/core';

interface Snapshot {
  readonly settings: OverlaySettings;
  readonly now?: OverlayNow;
  readonly next: readonly QueueItem[];
  readonly hint: string;
  readonly requestsOpen: boolean;
}

const POLL_MS = 1500;
const TICK_MS = 250;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const PERCENT = 100;

/** Beispiel-Daten für die Vorschau im Dashboard, wenn gerade nichts läuft. */
const DEMO_NOW: OverlayNow = {
  title: 'Beispiel-Song',
  artist: 'MoinBeats',
  requestedBy: 'zuschauer123',
  source: 'demo',
  sourceLabel: 'Vorschau',
  durationMs: 200_000,
  positionMs: 72_000,
  paused: false,
};
const DEMO_NEXT = ['Nächster Song', 'Noch ein Wunsch', 'Und noch einer'].map(
  (title, index): QueueItem => ({
    id: -index - 1,
    position: index,
    status: 'queued',
    provider: 'local',
    trackId: '',
    title,
    artist: 'Beispiel',
    durationMs: 0,
    requestedBy: { name: `zuschauer${index + 1}`, source: 'twitch' },
    addedAt: 0,
  }),
);

const clock = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / MS_PER_SECOND));
  return `${Math.floor(total / SECONDS_PER_MINUTE)}:${String(total % SECONDS_PER_MINUTE).padStart(2, '0')}`;
};

const isKind = (value: string | null): value is OverlayKind => value === 'laeuft' || value === 'warteschlange' || value === 'hinweis';

/** Browser-Quelle für OBS: durchsichtiger Hintergrund, holt sich alle 1,5 s den Stand. */
export function OverlayView({ playerKey, kind, demo }: { readonly playerKey: string; readonly kind: string | null; readonly demo: boolean }): ReactElement {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [receivedAt, setReceivedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    document.documentElement.classList.add('overlay-page');
    let stop = false;
    const load = async (): Promise<void> => {
      try {
        const response = await fetch(`/api/play/overlay?key=${encodeURIComponent(playerKey)}`);
        if (!response.ok) throw new Error(String(response.status));
        const data = (await response.json()) as Snapshot;
        if (stop) return;
        setSnapshot(data);
        setReceivedAt(Date.now());
        setFailed(false);
      } catch {
        if (!stop) setFailed(true);
      }
    };
    void load();
    const poll = setInterval(() => void load(), POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => {
      stop = true;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [playerKey]);

  if (!isKind(kind)) return <p className="ov-error">Unbekanntes Overlay – erlaubt: typ=laeuft, warteschlange oder hinweis.</p>;
  if (!snapshot) return failed ? <p className="ov-error">MoinBeats nicht erreichbar oder Link veraltet.</p> : <></>;

  const { settings } = snapshot;
  const style = { '--ov-accent': settings.accent } as CSSProperties;
  const className = `ov ov-${kind} ov-theme-${settings.theme}`;

  if (kind === 'hinweis') {
    return (
      <div className={className} style={style}>
        <div className={`ov-card ov-hint${snapshot.requestsOpen ? '' : ' closed'}`} id="ov-hint">
          {snapshot.hint}
        </div>
      </div>
    );
  }

  if (kind === 'warteschlange') {
    const next = snapshot.next.length === 0 && demo ? DEMO_NEXT : snapshot.next;
    if (next.length === 0 && settings.hideWhenIdle) return <div className={className} style={style} />;
    return (
      <div className={className} style={style}>
        <div className="ov-card ov-list" id="ov-queue">
          <div className="ov-head">🎶 Als Nächstes</div>
          {next.length === 0 && <div className="ov-empty">Noch keine Wünsche – {snapshot.hint}</div>}
          <ol>
            {next.slice(0, settings.queueCount).map((item) => (
              <li key={item.id}>
                <span className="ov-title">{item.title}</span>
                <span className="ov-artist">{item.artist}</span>
                {settings.showRequester && item.requestedBy && <span className="ov-by">von {item.requestedBy.name}</span>}
              </li>
            ))}
          </ol>
        </div>
      </div>
    );
  }

  const current = snapshot.now ?? (demo ? DEMO_NOW : undefined);
  const hidden = !current || (current.paused && settings.hideWhenIdle);
  if (!current || hidden) return <div className={className} style={style} />;
  const elapsed = current.paused ? 0 : now - receivedAt;
  const position = current.durationMs > 0 ? Math.min(current.durationMs, current.positionMs + elapsed) : 0;
  const progress = current.durationMs > 0 ? (position / current.durationMs) * PERCENT : 0;
  return (
    <div className={className} style={style}>
      <div className="ov-card ov-now" key={`${current.title}|${current.artist}`} id="ov-now">
        {settings.showCover && (current.image ? <img className="ov-cover" src={current.image} alt="" /> : <div className="ov-cover ov-cover-empty">🎵</div>)}
        <div className="ov-text">
          <div className="ov-label">
            Läuft gerade · {current.sourceLabel}
            {current.paused && ' · Pause'}
          </div>
          <div className="ov-title">{current.title}</div>
          <div className="ov-artist">{current.artist}</div>
          {settings.showRequester && current.requestedBy && <div className="ov-by">gewünscht von {current.requestedBy}</div>}
          {settings.showProgress && current.durationMs > 0 && (
            <div className="ov-progress">
              <span>{clock(position)}</span>
              <div className="ov-bar">
                <i style={{ width: `${progress}%` }} />
              </div>
              <span>{clock(current.durationMs)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
