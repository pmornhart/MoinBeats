import { useEffect, useState, type ReactElement } from 'react';
import type { ProviderCapabilities, ProviderInfo } from '@moinbeats/core';
import { api } from '../api.ts';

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

export function ProvidersPage(): ReactElement {
  const [providers, setProviders] = useState<readonly ProviderInfo[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const data = await api<{ providers: ProviderInfo[] }>('/api/providers');
        setProviders(data.providers);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    };
    void load();
  }, []);

  return (
    <>
      <h1>🎵 Musik-Anbieter</h1>
      <p className="muted">Das kann MoinBeats mit welchem Dienst. Verbinden kommt Schritt für Schritt dazu.</p>
      {error && <p className="error">{error}</p>}
      <div className="grid">
        {providers.map((p) => (
          <section key={p.id} className="card provider" data-provider={p.id}>
            <h2>{p.name}</h2>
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
          </section>
        ))}
      </div>
    </>
  );
}
