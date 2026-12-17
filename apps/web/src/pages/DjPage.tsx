import { useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { api } from '../api.ts';

interface DjSettings {
  readonly provider: 'claude' | 'openai';
  readonly baseUrl: string;
  readonly model: string;
  readonly chatSongs: number;
  readonly hasKey: boolean;
}

interface DjResult {
  readonly added: readonly string[];
  readonly failed: readonly string[];
}

/** Name, Adresse und ein Startmodell (leer = Modell bleibt, wie es ist). */
const PRESETS = [
  ['NVIDIA (kostenlos)', 'https://integrate.api.nvidia.com/v1', 'moonshotai/kimi-k3.1-pro'],
  ['OpenAI', 'https://api.openai.com/v1', ''],
  ['Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', ''],
  ['Groq', 'https://api.groq.com/openai/v1', ''],
  ['OpenRouter', 'https://openrouter.ai/api/v1', ''],
  ['Ollama (lokal)', 'http://127.0.0.1:11434/v1', ''],
] as const;

const IDEAS = ['was Ruhiges zum Chillen', '90er Eurodance', 'Deutschrap für Bossfights', 'Lo-Fi zum Arbeiten', 'Songs wie Daft Punk'];
const DEFAULT_COUNT = 5;
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** KI-DJ: Wunsch eingeben, die KI sucht passende Songs, MoinBeats stellt sie in die Warteschlange. */
export function DjPage(): ReactElement {
  const [settings, setSettings] = useState<DjSettings>();
  const [apiKey, setApiKey] = useState('');
  const [prompt, setPrompt] = useState('');
  const [count, setCount] = useState(DEFAULT_COUNT);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DjResult>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        setSettings((await api<{ settings: DjSettings }>('/api/dj')).settings);
      } catch (err) {
        setError(errorText(err));
      }
    };
    void load();
  }, []);

  if (!settings) return <p className="muted">Lädt …</p>;

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setMessage('');
    setError('');
    try {
      const next = await api<{ settings: DjSettings }>('/api/dj/settings', { ...settings, apiKey });
      setSettings(next.settings);
      setApiKey('');
      setMessage('Gespeichert.');
    } catch (err) {
      setError(errorText(err));
    }
  };

  const play = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setResult(undefined);
    setError('');
    try {
      setResult(await api<DjResult>('/api/dj/play', { prompt, count }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <h1>🤖 KI-DJ</h1>
      <p className="muted">Sag dem DJ, worauf du Lust hast – er sucht passende Songs bei deinen Musik-Anbietern und stellt sie in die Warteschlange. Im Chat: <code>!dj was Ruhiges</code>.</p>

      <section className="card">
        <h2>Wunsch an den DJ</h2>
        <form className="row wrap" onSubmit={(event) => void play(event)}>
          <input id="dj-prompt" className="grow" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="z. B. was Ruhiges zum Chillen" />
          <label>
            Songs
            <input id="dj-count" className="short" type="number" min={1} max={10} value={count} onChange={(event) => setCount(Number(event.target.value))} />
          </label>
          <button id="dj-play" className="primary" type="submit" disabled={busy || !prompt.trim()}>
            {busy ? 'DJ sucht …' : '🎧 Auflegen'}
          </button>
        </form>
        <div className="row wrap small">
          {IDEAS.map((idea) => (
            <button key={idea} type="button" className="ghost" onClick={() => setPrompt(idea)}>
              {idea}
            </button>
          ))}
        </div>
        {result && (
          <div id="dj-result">
            {result.added.length > 0 && <p className="ok">✅ In der Warteschlange: {result.added.join(' · ')}</p>}
            {result.failed.length > 0 && <p className="muted small">Nicht gefunden: {result.failed.join(' · ')}</p>}
          </div>
        )}
      </section>

      <section className="card">
        <h2>KI einrichten</h2>
        <form className="grid-form" onSubmit={(event) => void save(event)}>
          <label>
            KI-Anbieter
            <select id="dj-provider" value={settings.provider} onChange={(event) => setSettings({ ...settings, provider: event.target.value as DjSettings['provider'], model: '' })}>
              <option value="claude">Claude (Anthropic)</option>
              <option value="openai">OpenAI-kompatibel (NVIDIA kostenlos, OpenAI, Gemini, Groq, OpenRouter, Ollama …)</option>
            </select>
          </label>
          {settings.provider === 'openai' && (
            <>
              <label>
                Adresse
                <input id="dj-baseUrl" value={settings.baseUrl} onChange={(event) => setSettings({ ...settings, baseUrl: event.target.value })} placeholder="https://…/v1" />
              </label>
              <div className="row wrap small">
                {PRESETS.map(([name, url, model]) => (
                  <button key={name} type="button" className="ghost" onClick={() => setSettings({ ...settings, baseUrl: url, model: model || settings.model })}>
                    {name}
                  </button>
                ))}
              </div>
            </>
          )}
          <label>
            Modell
            <input
              id="dj-model"
              value={settings.model}
              onChange={(event) => setSettings({ ...settings, model: event.target.value })}
              placeholder={settings.provider === 'claude' ? 'claude-opus-5-5' : 'Modellname des Anbieters, z. B. bei Ollama „llama3.1“'}
            />
          </label>
          <label>
            API-Schlüssel {settings.provider === 'openai' && <span className="muted small">(bei Ollama leer lassen)</span>}
            <input id="dj-key" type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={settings.hasKey ? '•••••• gespeichert' : ''} autoComplete="off" />
          </label>
          <label>
            Songs pro <code>!dj</code> im Chat
            <input className="short" type="number" min={1} max={10} value={settings.chatSongs} onChange={(event) => setSettings({ ...settings, chatSongs: Number(event.target.value) })} />
          </label>
          <button className="primary" type="submit">
            Speichern
          </button>
        </form>
        <p className="muted small">
          Claude: Schlüssel auf <a href="https://console.anthropic.com" target="_blank" rel="noreferrer">console.anthropic.com</a> anlegen (kostet pro Anfrage ein paar Cent-Bruchteile). Kostenlos: einen NVIDIA-Schlüssel auf <a href="https://build.nvidia.com/settings/api-keys" target="_blank" rel="noreferrer">build.nvidia.com</a> holen (Anmeldung mit Handynummer, beginnt mit „nvapi-“), Knopf „NVIDIA (kostenlos)“ drücken und den Schlüssel eintragen. Oder Ollama auf deinem PC bzw. die Gratis-Stufen von Gemini, Groq oder OpenRouter.
        </p>
        {message && <p className="ok">{message}</p>}
      </section>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
