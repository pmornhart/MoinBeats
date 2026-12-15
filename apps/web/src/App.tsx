import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { api, type Status } from './api.ts';
import { AuthPage } from './pages/AuthPage.tsx';
import { Layout, PAGES, type PageId } from './Layout.tsx';

/*
 * Führender Schrägstrich eines Pfads.
 * Matches: "/anbieter" (das "/")
 * Rejects: "anbieter"
 * https://regex101.com/?regex=%5E%5C%2F
 */
const LEADING_SLASH = /^\//;

const pageFromPath = (path: string): PageId => {
  const id = path.replace(LEADING_SLASH, '') || 'start';
  return PAGES.some((p) => p.id === id) ? (id as PageId) : 'start';
};

export function App(): ReactElement {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState<PageId>(() => pageFromPath(window.location.pathname));

  const load = useCallback(async () => {
    try {
      setStatus(await api<Status>('/api/status'));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void load();
    const onPop = (): void => setPage(pageFromPath(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [load]);

  const go = (next: PageId): void => {
    window.history.pushState(null, '', next === 'start' ? '/' : `/${next}`);
    setPage(next);
  };

  if (error) return <div className="center"><p className="error">MoinBeats ist nicht erreichbar: {error}</p></div>;
  if (!status) return <div className="center"><p className="muted">Lädt …</p></div>;
  if (!status.loggedIn) return <AuthPage setUp={status.setUp} version={status.version} onDone={load} />;
  return <Layout page={page} onNavigate={go} version={status.version} onLogout={load} />;
}
