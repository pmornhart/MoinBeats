import { useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { formatDuration, trackLabel, type ProviderCapabilities, type ProviderId, type ProviderInfo, type Track } from '@moinbeats/core';
import { api } from '../api.ts';
import { SpotifyBox } from './SpotifyBox.tsx';

interface PublicField {
  readonly key: string;
  readonly label: string;
  readonly secret: boolean;
  readonly help: string;
  readonly optional?: boolean;
  readonly multiline?: boolean;
  readonly value?: string;
  readonly set: boolean;
}

interface PublicProvider extends ProviderInfo {
  readonly enabled: boolean;
  readonly available: boolean;
  readonly searchReady: boolean;
  readonly fields: readonly PublicField[];
}

interface ProvidersData {
  readonly providers: PublicProvider[];
  readonly defaultSearch: string;
  readonly searchOrder: ProviderId[];
}

const CAPABILITY_LABELS: ReadonlyArray<readonly [keyof ProviderCapabilities, string]> = [
  ['nowPlaying', 'Läuft gerade'],
  ['search', 'Wünsche per Suche'],
  ['links', 'Wünsche per Link'],
  ['control', 'Steuerung'],
  ['volume', 'Lautstärke'],
];

const PLAYBACK_LABELS: Record<ProviderInfo['playback'], string> = {
  'web-player': 'Spielt im MoinBeats-Player',
  remote: 'Spielt in der eigenen App',
  desktop: 'Über den Desktop-Helfer',
};

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function ProvidersPage(): ReactElement {
  const [data, setData] = useState<ProvidersData>();
  const [error, setError] = useState('');

  const load = async (): Promise<void> => {
    try {
      setData(await api<ProvidersData>('/api/providers'));
    } catch (err) {
      setError(errorText(err));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const setDefault = async (provider: string): Promise<void> => {
    await api('/api/providers-default', { provider });
    await load();
  };

  const names = new Map(data?.providers.map((p) => [p.id, p.name]));
  const searchable = data?.providers.filter((p) => p.available && p.capabilities.search) ?? [];

  return (
    <>
      <h1>🎵 Musik-Anbieter</h1>
      <p className="muted">Schalte die Dienste ein, die du nutzen willst. Links erkennt MoinBeats automatisch, Suchbegriffe gehen an den ersten Anbieter, der suchen kann.</p>
      {error && <p className="error">{error}</p>}
      {data && (
        <section className="card">
          <div className="row between wrap">
            <h2>Suche für Wünsche</h2>
            <label className="inline">
              Zuerst suchen bei
              <select id="default-search" value={data.defaultSearch} onChange={(e) => void setDefault(e.target.value)}>
                <option value="auto">automatisch</option>
                {searchable.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="muted small">
            Reihenfolge gerade: {data.searchOrder.length ? data.searchOrder.map((id) => names.get(id)).join(' → ') : 'niemand kann suchen'}
          </p>
          <TestBox />
        </section>
      )}
      <div className="grid">
        {data?.providers.map((p) => <ProviderCard key={p.id} provider={p} onSaved={load} />)}
      </div>
    </>
  );
}

function TestBox(): ReactElement {
  const [text, setText] = useState('');
  const [result, setResult] = useState<Track>();
  const [error, setError] = useState('');

  const test = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError('');
    setResult(undefined);
    try {
      setResult((await api<{ track: Track }>('/api/providers-test', { text })).track);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <form className="row wrap" onSubmit={(e) => void test(e)}>
      <input id="provider-test" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ausprobieren: Link oder Suchbegriff" aria-label="Suche ausprobieren" required />
      <button>Ausprobieren</button>
      {result && (
        <p className="ok full">
          Gefunden: {trackLabel(result)} ({formatDuration(result.durationMs)})
        </p>
      )}
      {error && <p className="error full">{error}</p>}
    </form>
  );
}

function ProviderCard({ provider: p, onSaved }: { readonly provider: PublicProvider; readonly onSaved: () => Promise<void> }): ReactElement {
  const [enabled, setEnabled] = useState(p.enabled);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(p.fields.map((f) => [f.key, f.value ?? ''])));
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const save = async (event: FormEvent, clear: readonly string[] = []): Promise<void> => {
    event.preventDefault();
    setMessage('');
    setError('');
    try {
      await api(`/api/providers/${p.id}`, { enabled, values, clear });
      setValues(Object.fromEntries(p.fields.map((f) => [f.key, f.secret ? '' : (values[f.key] ?? '')])));
      setMessage(clear.length ? 'Entfernt.' : 'Gespeichert.');
      await onSaved();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <section className="card provider" data-provider={p.id}>
      <div className="row between">
        <h2>{p.name}</h2>
        {p.id === 'local' ? <span className="pill on">immer an</span> : p.available && <span className={p.enabled ? 'pill on' : 'pill off'}>{p.enabled ? 'an' : 'aus'}</span>}
      </div>
      <p className="tag">{PLAYBACK_LABELS[p.playback]}</p>
      <ul className="caps">
        {CAPABILITY_LABELS.map(([key, label]) => (
          <li key={key} className={p.capabilities[key] ? 'yes' : 'no'}>
            {p.capabilities[key] ? '✅' : '—'} {label}
          </li>
        ))}
      </ul>
      <p className="small">
        <strong>Du brauchst:</strong> {p.needs}
      </p>
      <p className="small muted">{p.note}</p>
      {!p.available && <p className="small muted">🚧 Kommt in einem späteren Baustein.</p>}
      {p.available && p.id !== 'local' && (
        <form className="setup" onSubmit={(e) => void save(e)}>
          <label className="check">
            <input id={`enable-${p.id}`} type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            Einschalten
          </label>
          {p.fields.map((field) => (
            <label key={field.key}>
              {field.label}
              {field.optional ? ' (freiwillig)' : ''}
              {field.multiline ? (
                <textarea
                  id={`${p.id}-${field.key}`}
                  rows={4}
                  spellCheck={false}
                  value={values[field.key] ?? ''}
                  placeholder={field.set ? '•••••• gespeichert – leer lassen zum Behalten' : '-----BEGIN PRIVATE KEY-----'}
                  onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
                />
              ) : (
                <input
                  id={`${p.id}-${field.key}`}
                  type={field.secret ? 'password' : 'text'}
                  autoComplete="off"
                  value={values[field.key] ?? ''}
                  placeholder={field.secret && field.set ? '•••••• gespeichert – leer lassen zum Behalten' : ''}
                  onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
                />
              )}
              <span className="small muted">{field.help}</span>
              {field.secret && field.set && (
                <button type="button" className="ghost small-btn" onClick={(e) => void save(e, [field.key])}>
                  Schlüssel entfernen
                </button>
              )}
            </label>
          ))}
          {message && <p className="ok">{message}</p>}
          {error && <p className="error">{error}</p>}
          <button className="primary">Speichern</button>
        </form>
      )}
      {p.id === 'spotify' && p.available && <SpotifyBox ready={p.enabled && p.fields.every((f) => f.set)} />}
    </section>
  );
}
