/**
 * Abspielen über die offiziellen Einbett-Player von SoundCloud, Deezer und TIDAL.
 * SoundCloud hat eine Steuer-API (https://developers.soundcloud.com/docs/api/html5-widget).
 * Deezer und TIDAL haben keine: dort zählt ein Zeitgeber die Songlänge herunter.
 */

export interface ScWidget {
  bind(event: string, listener: (data?: { currentPosition?: number }) => void): void;
  play(): void;
  pause(): void;
  setVolume(volume: number): void;
  isPaused(callback: (paused: boolean) => void): void;
  getPosition(callback: (positionMs: number) => void): void;
}

interface ScNamespace {
  readonly Widget: ((iframe: HTMLIFrameElement) => ScWidget) & {
    readonly Events: { readonly READY: string; readonly FINISH: string; readonly PLAY: string; readonly PAUSE: string; readonly ERROR: string };
  };
}

declare global {
  interface Window {
    SC?: ScNamespace;
  }
}

const SC_API = 'https://w.soundcloud.com/player/api.js';
let scLoading: Promise<ScNamespace> | undefined;

/** Lädt die SoundCloud-Widget-API genau einmal. */
export function loadSoundCloudApi(): Promise<ScNamespace> {
  if (window.SC?.Widget) return Promise.resolve(window.SC);
  scLoading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SC_API;
    script.addEventListener('load', () => (window.SC ? resolve(window.SC) : reject(new Error('SoundCloud-API fehlt'))));
    script.addEventListener('error', () => reject(new Error('SoundCloud-API nicht erreichbar')));
    document.head.append(script);
  });
  return scLoading;
}

/** Adresse des SoundCloud-Players für einen Song-Pfad („kuenstler/titel“). */
export function soundcloudEmbedUrl(trackPath: string): string {
  const params = new URLSearchParams({
    url: `https://soundcloud.com/${trackPath}`,
    auto_play: 'true',
    visual: 'true',
    show_comments: 'false',
  });
  return `https://w.soundcloud.com/player/?${params}`;
}

/** Einbett-Adressen der Anbieter ohne Steuer-API. */
export const EMBED_URLS: Readonly<Record<string, (id: string) => string>> = {
  deezer: (id) => `https://widget.deezer.com/widget/dark/track/${encodeURIComponent(id)}?autoplay=true`,
  tidal: (id) => `https://embed.tidal.com/tracks/${encodeURIComponent(id)}?layout=gridify`,
};
