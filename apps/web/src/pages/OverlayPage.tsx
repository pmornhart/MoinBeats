import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { MAX_OVERLAY_QUEUE, OVERLAY_THEMES, OVERLAY_THEME_LABELS, type OverlayKind, type OverlaySettings, type OverlayTheme } from '@moinbeats/core';
import { api } from '../api.ts';

interface OverlayInfo {
  readonly kind: OverlayKind;
  readonly name: string;
  readonly text: string;
  readonly width: number;
  readonly height: number;
}

const OVERLAYS: readonly OverlayInfo[] = [
  { kind: 'laeuft', name: '🎵 Läuft gerade', text: 'Titel, Künstler, Cover, wer sich den Song gewünscht hat und wie weit er ist. Auch für Apple Music & Co. über den Helfer am PC.', width: 640, height: 160 },
  { kind: 'warteschlange', name: '🎶 Als Nächstes', text: 'Die nächsten Wünsche aus der Warteschlange.', width: 440, height: 420 },
  { kind: 'hinweis', name: '🙋 Wunsch-Hinweis', text: 'Zeigt den Zuschauern, wie sie sich etwas wünschen – oder dass Wünsche gerade zu sind.', width: 760, height: 90 },
];

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Overlays für OBS einrichten: Aussehen, Links, Live-Vorschau. */
export function OverlayPage(): ReactElement {
  const [settings, setSettings] = useState<OverlaySettings>();
  const [key, setKey] = useState('');
  const [revision, setRevision] = useState(0);
  const [shown, setShown] = useState<OverlayKind>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const [overlay, player] = await Promise.all([api<{ settings: OverlaySettings }>('/api/overlay'), api<{ key: string }>('/api/player')]);
        setSettings(overlay.settings);
        setKey(player.key);
      } catch (err) {
        setError(errorText(err));
      }
    };
    void load();
  }, []);

  if (!settings) return error ? <p className="error">{error}</p> : <p className="muted">Lädt …</p>;

  const link = (kind: OverlayKind, demo = false): string =>
    `${window.location.origin}/overlay?typ=${kind}&key=${encodeURIComponent(key)}${demo ? `&demo=1&r=${revision}` : ''}`;

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setMessage('');
    setError('');
    try {
      setSettings((await api<{ settings: OverlaySettings }>('/api/overlay/settings', settings)).settings);
      setRevision((value) => value + 1);
      setMessage('Gespeichert – die Overlays in OBS übernehmen das von selbst.');
    } catch (err) {
      setError(errorText(err));
    }
  };

  const copy = async (kind: OverlayKind): Promise<void> => {
    try {
      await navigator.clipboard.writeText(link(kind));
      setMessage('Link kopiert – in OBS als Browserquelle einfügen.');
    } catch {
      setShown(kind);
      setMessage('Kopieren ging nicht – Link steht jetzt im Feld, bitte von Hand kopieren.');
    }
  };

  const toggle = (name: keyof OverlaySettings, label: string): ReactElement => (
    <label className="check">
      <input type="checkbox" checked={settings[name] === true} onChange={(event) => setSettings({ ...settings, [name]: event.target.checked })} />
      {label}
    </label>
  );

  return (
    <div className="page">
      <h1>🖼️ Overlays</h1>
      <p className="muted">
        In OBS: <strong>Quelle hinzufügen → Browser</strong>, Link einfügen, Breite und Höhe wie angegeben. Der Hintergrund ist durchsichtig. Die Links sind geheim (sie enthalten den Player-Schlüssel) – nicht im Stream zeigen.
      </p>

      <div className="overlay-grid">
        {OVERLAYS.map((overlay) => (
          <section className="card" key={overlay.kind} id={`overlay-${overlay.kind}`}>
            <h2>{overlay.name}</h2>
            <p className="muted small">{overlay.text}</p>
            <ScaledPreview title={`Vorschau ${overlay.name}`} src={link(overlay.kind, true)} width={overlay.width} height={overlay.height} />
            <p className="small">
              Größe in OBS: <strong>{overlay.width} × {overlay.height}</strong>
            </p>
            <div className="row wrap">
              <button className="primary" type="button" onClick={() => void copy(overlay.kind)}>
                📋 Link kopieren
              </button>
              <button className="ghost" type="button" onClick={() => setShown(shown === overlay.kind ? undefined : overlay.kind)}>
                {shown === overlay.kind ? 'Link verstecken' : 'Link zeigen'}
              </button>
            </div>
            {shown === overlay.kind && <input className="overlay-link" readOnly value={link(overlay.kind)} onFocus={(event) => event.target.select()} aria-label="Overlay-Link" />}
          </section>
        ))}
      </div>

      <section className="card">
        <h2>Aussehen</h2>
        <form className="grid-form" onSubmit={(event) => void save(event)}>
          <div className="row wrap">
            <label>
              Stil
              <select id="overlay-theme" value={settings.theme} onChange={(event) => setSettings({ ...settings, theme: event.target.value as OverlayTheme })}>
                {OVERLAY_THEMES.map((theme) => (
                  <option key={theme} value={theme}>
                    {OVERLAY_THEME_LABELS[theme]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Akzentfarbe
              <input id="overlay-accent" className="color-pick" type="color" value={settings.accent} onChange={(event) => setSettings({ ...settings, accent: event.target.value })} />
            </label>
            <label>
              Songs in „Als Nächstes“
              <input
                id="overlay-count"
                className="short"
                type="number"
                min={1}
                max={MAX_OVERLAY_QUEUE}
                value={settings.queueCount}
                onChange={(event) => setSettings({ ...settings, queueCount: Number(event.target.value) })}
              />
            </label>
          </div>
          <div className="row wrap">
            {toggle('showCover', 'Cover zeigen')}
            {toggle('showRequester', 'Wer es gewünscht hat')}
            {toggle('showProgress', 'Fortschritt')}
            {toggle('hideWhenIdle', 'Ausblenden, wenn nichts läuft')}
          </div>
          <label>
            Wunsch-Hinweis <span className="muted small">({'{prefix}'} wird zum Befehls-Zeichen, z. B. „!“)</span>
            <input id="overlay-hint" value={settings.hintText} onChange={(event) => setSettings({ ...settings, hintText: event.target.value })} />
          </label>
          <label>
            Hinweis, wenn Wünsche geschlossen sind
            <input id="overlay-closed" value={settings.closedText} onChange={(event) => setSettings({ ...settings, closedText: event.target.value })} />
          </label>
          <button id="overlay-save" className="primary" type="submit">
            Speichern
          </button>
        </form>
        {message && <p className="ok">{message}</p>}
      </section>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Zeigt das Overlay in Original-Größe (wie in OBS), verkleinert auf die Kartenbreite. */
function ScaledPreview({ title, src, width, height }: { readonly title: string; readonly src: string; readonly width: number; readonly height: number }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(() => setScale(Math.min(1, element.clientWidth / width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [width]);

  return (
    <div className="overlay-preview" ref={box} style={{ height: height * scale }}>
      <iframe title={title} src={src} width={width} height={height} style={{ transform: `scale(${scale})` }} />
    </div>
  );
}
