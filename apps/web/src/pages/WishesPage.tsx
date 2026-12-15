import { useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { formatDuration, providerInfo, type QueueItem, type QueueRules } from '@moinbeats/core';
import { api } from '../api.ts';
import { useLive } from '../live.ts';

interface QueueData {
  readonly history: QueueItem[];
  readonly rules: QueueRules;
}

const SOURCE_ICONS: Record<string, string> = { twitch: '🟣', kick: '🟢', web: '🖥️', dj: '🤖' };

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function WishesPage(): ReactElement {
  const { items } = useLive();
  const [data, setData] = useState<QueueData>();
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const load = async (): Promise<void> => {
    try {
      setData(await api<QueueData>('/api/queue'));
    } catch (err) {
      setError(errorText(err));
    }
  };

  useEffect(() => {
    void load();
  }, [items]);

  const run = async (path: string, body: unknown = {}, done = ''): Promise<boolean> => {
    setError('');
    setMessage('');
    try {
      await api(path, body);
      setMessage(done);
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  const add = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (await run('/api/queue/add', { text }, 'Hinzugefügt.')) setText('');
  };

  const current = items.find((item) => item.status === 'playing');
  const queued = items.filter((item) => item.status === 'queued');

  return (
    <>
      <h1>🙋 Song-Wünsche</h1>
      <form className="card row" onSubmit={(e) => void add(e)}>
        <input
          id="add-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Link oder Suchbegriff (z. B. Titel aus deiner Musik)"
          aria-label="Song hinzufügen"
          required
        />
        <button className="primary">Hinzufügen</button>
      </form>
      {message && <p className="ok">{message}</p>}
      {error && <p className="error">{error}</p>}

      <section className="card">
        <div className="row between">
          <h2>Läuft gerade</h2>
          <div className="row">
            <button onClick={() => void run('/api/queue/start', {}, '')}>▶️ Starten</button>
            <button onClick={() => void run('/api/queue/skip', {}, 'Übersprungen.')}>⏭️ Überspringen</button>
          </div>
        </div>
        {current ? <Item item={current} /> : <p className="muted">Gerade läuft nichts.</p>}
      </section>

      <section className="card">
        <div className="row between">
          <h2>Warteschlange ({queued.length})</h2>
          {queued.length > 0 && (
            <button
              className={confirmClear ? 'danger' : 'ghost'}
              onClick={() => {
                if (!confirmClear) return setConfirmClear(true);
                setConfirmClear(false);
                void run('/api/queue/clear', {}, 'Warteschlange geleert.');
              }}
              onBlur={() => setConfirmClear(false)}
            >
              {confirmClear ? 'Wirklich alle löschen?' : '🗑️ Alle löschen'}
            </button>
          )}
        </div>
        {queued.length === 0 && <p className="muted">Noch keine Wünsche.</p>}
        <ol className="queue">
          {queued.map((item, index) => (
            <li key={item.id}>
              <span className="pos">{index + 1}</span>
              <Item item={item} />
              <div className="actions">
                <button title="Nach oben" aria-label="Nach oben" disabled={index === 0} onClick={() => void run(`/api/queue/${item.id}/up`)}>⬆️</button>
                <button title="Nach unten" aria-label="Nach unten" disabled={index === queued.length - 1} onClick={() => void run(`/api/queue/${item.id}/down`)}>⬇️</button>
                <button title="Als Nächstes" aria-label="Als Nächstes" onClick={() => void run(`/api/queue/${item.id}/front`)}>⏫</button>
                <button title="Entfernen" aria-label="Entfernen" onClick={() => void run(`/api/queue/${item.id}/remove`)}>✖️</button>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {data && <RulesCard rules={data.rules} onSaved={load} />}

      <section className="card">
        <h2>Zuletzt gespielt</h2>
        {data?.history.length === 0 && <p className="muted">Noch nichts gespielt.</p>}
        <ol className="queue">
          {data?.history.map((item) => (
            <li key={item.id} className="played">
              <Item item={item} />
              <span className="muted small">{item.status === 'skipped' ? 'übersprungen' : 'gespielt'}</span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

function Item({ item }: { readonly item: QueueItem }): ReactElement {
  return (
    <div className="item">
      <strong>{item.title}</strong>
      <span className="muted">
        {item.artist || '–'} · {formatDuration(item.durationMs)} · {providerInfo(item.provider).name}
      </span>
      {item.requestedBy && (
        <span className="small muted">
          {SOURCE_ICONS[item.requestedBy.source]} {item.requestedBy.name}
        </span>
      )}
    </div>
  );
}

function RulesCard({ rules, onSaved }: { readonly rules: QueueRules; readonly onSaved: () => Promise<void> }): ReactElement {
  const [form, setForm] = useState({ ...rules, blockedText: rules.blocked.join('\n') });
  const [message, setMessage] = useState('');

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const { blockedText, ...rest } = form;
    await api('/api/queue/rules', { ...rest, blocked: blockedText.split('\n') });
    setMessage('Gespeichert.');
    await onSaved();
  };

  const num = (key: 'maxPerUser' | 'maxMinutes' | 'maxQueue', label: string): ReactElement => (
    <label>
      {label}
      <input id={`rule-${key}`} type="number" min={0} value={form[key]} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} />
    </label>
  );

  return (
    <form className="card" onSubmit={(e) => void save(e)}>
      <h2>Regeln für Wünsche</h2>
      <p className="muted small">0 bedeutet: keine Grenze. Mods und du selbst dürfen über die Grenzen pro Person und Warteschlange hinaus.</p>
      <div className="grid three">
        {num('maxPerUser', 'Offene Wünsche pro Person')}
        {num('maxMinutes', 'Höchstlänge (Minuten)')}
        {num('maxQueue', 'Größe der Warteschlange')}
      </div>
      <label className="check">
        <input id="rule-noDuplicates" type="checkbox" checked={form.noDuplicates} onChange={(e) => setForm({ ...form, noDuplicates: e.target.checked })} />
        Kein Song doppelt in der Warteschlange
      </label>
      <label className="check">
        <input id="rule-blockExplicit" type="checkbox" checked={form.blockExplicit} onChange={(e) => setForm({ ...form, blockExplicit: e.target.checked })} />
        Songs mit anstößigem Text sperren (wenn der Anbieter das kennzeichnet)
      </label>
      <label>
        Gesperrte Wörter oder Song-IDs (eins pro Zeile)
        <textarea id="rule-blocked" rows={4} value={form.blockedText} onChange={(e) => setForm({ ...form, blockedText: e.target.value })} />
      </label>
      {message && <p className="ok">{message}</p>}
      <button className="primary">Regeln speichern</button>
    </form>
  );
}
