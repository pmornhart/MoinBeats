import type { ReactElement } from 'react';
import type { PageId } from '../Layout.tsx';

interface Step {
  readonly page: PageId;
  readonly title: string;
  readonly text: string;
}

const STEPS: readonly Step[] = [
  { page: 'anbieter', title: '1. Musik-Anbieter wählen', text: 'Spotify, Apple Music, YouTube, Deezer, TIDAL, SoundCloud, Amazon Music oder eigene Dateien.' },
  { page: 'befehle', title: '2. Chat verbinden', text: 'Twitch und Kick: !sr, !song, !queue, !skip und viele mehr.' },
  { page: 'player', title: '3. Player öffnen', text: 'Im Browser oder als OBS-Quelle – dort läuft die Musik.' },
  { page: 'dj', title: '4. KI-DJ ausprobieren', text: '„Spiel was Ruhiges“ – Julia sucht passende Songs aus.' },
];

export function StartPage({ onNavigate }: { readonly onNavigate: (page: PageId) => void }): ReactElement {
  return (
    <>
      <h1>Moin! 👋</h1>
      <p className="muted">MoinBeats ist deine Musik-Zentrale für den Stream: Song-Wünsche aus dem Chat, „Läuft gerade“ im Overlay und ein KI-DJ.</p>
      <div className="grid">
        {STEPS.map((step) => (
          <button key={step.page} className="card step" onClick={() => onNavigate(step.page)}>
            <strong>{step.title}</strong>
            <span className="muted">{step.text}</span>
          </button>
        ))}
      </div>
    </>
  );
}
