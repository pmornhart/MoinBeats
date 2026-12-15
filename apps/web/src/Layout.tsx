import type { ReactElement } from 'react';
import { api } from './api.ts';
import { StartPage } from './pages/StartPage.tsx';
import { ProvidersPage } from './pages/ProvidersPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { ComingPage } from './pages/ComingPage.tsx';
import { PlayerPage } from './pages/PlayerPage.tsx';
import { WishesPage } from './pages/WishesPage.tsx';
import { ChatPage } from './pages/ChatPage.tsx';
import { DjPage } from './pages/DjPage.tsx';
import { OverlayPage } from './pages/OverlayPage.tsx';

export const PAGES = [
  { id: 'start', icon: '🏠', label: 'Übersicht' },
  { id: 'anbieter', icon: '🎵', label: 'Musik-Anbieter' },
  { id: 'player', icon: '▶️', label: 'Player' },
  { id: 'wuensche', icon: '🙋', label: 'Song-Wünsche' },
  { id: 'befehle', icon: '💬', label: 'Chat & Befehle' },
  { id: 'dj', icon: '🤖', label: 'KI-DJ' },
  { id: 'overlay', icon: '🖼️', label: 'Overlays' },
  { id: 'einstellungen', icon: '⚙️', label: 'Einstellungen' },
] as const;

export type PageId = (typeof PAGES)[number]['id'];

interface Props {
  readonly page: PageId;
  readonly version: string;
  readonly onNavigate: (page: PageId) => void;
  readonly onLogout: () => Promise<void>;
}

const renderPage = (page: PageId, onNavigate: (page: PageId) => void): ReactElement => {
  if (page === 'start') return <StartPage onNavigate={onNavigate} />;
  if (page === 'anbieter') return <ProvidersPage />;
  if (page === 'einstellungen') return <SettingsPage />;
  if (page === 'player') return <PlayerPage />;
  if (page === 'wuensche') return <WishesPage />;
  if (page === 'befehle') return <ChatPage />;
  if (page === 'dj') return <DjPage />;
  if (page === 'overlay') return <OverlayPage />;
  return <ComingPage page={page} />;
};

export function Layout({ page, version, onNavigate, onLogout }: Props): ReactElement {
  const logout = async (): Promise<void> => {
    await api('/api/logout', {});
    await onLogout();
  };

  return (
    <div className="layout">
      <nav className="sidebar">
        <div className="brand">🎧 MoinBeats</div>
        {PAGES.map((p) => (
          <a
            key={p.id}
            href={p.id === 'start' ? '/' : `/${p.id}`}
            className={p.id === page ? 'active' : ''}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(p.id);
            }}
          >
            <span>{p.icon}</span> {p.label}
          </a>
        ))}
        <div className="spacer" />
        <button className="ghost" onClick={() => void logout()}>
          Abmelden
        </button>
        <p className="muted small">Version {version}</p>
      </nav>
      <main className="content">{renderPage(page, onNavigate)}</main>
    </div>
  );
}
