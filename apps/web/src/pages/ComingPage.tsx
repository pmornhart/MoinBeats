import type { ReactElement } from 'react';
import { PAGES, type PageId } from '../Layout.tsx';

const PLANS: Partial<Record<PageId, string>> = {
  player: 'Der Player spielt Apple Music, YouTube, Deezer, TIDAL, SoundCloud und eigene Dateien – im Browser oder als OBS-Quelle.',
  wuensche: 'Hier siehst du die Warteschlange mit allen Wünschen aus dem Chat und kannst sie sortieren, löschen oder sperren.',
  befehle: 'Twitch und Kick verbinden und alle Befehle einstellen: !sr, !song, !queue, !wrongsong, !skip, !voteskip …',
  dj: 'Schreib Julia, was du hören willst („spiel was Ruhiges“) – sie sucht passende Songs aus.',
  overlay: '„Läuft gerade“, Warteschlange und Wunsch-Hinweis als Browser-Quelle für OBS.',
};

export function ComingPage({ page }: { readonly page: PageId }): ReactElement {
  const info = PAGES.find((p) => p.id === page);
  return (
    <>
      <h1>
        {info?.icon} {info?.label}
      </h1>
      <div className="card narrow">
        <p>🚧 Kommt in einem der nächsten Bausteine.</p>
        <p className="muted">{PLANS[page]}</p>
      </div>
    </>
  );
}
