/** Minimaler Zugriff auf MusicKit JS v3 (https://js-cdn.music.apple.com/musickit/v3/docs). */

export interface MusicKitInstance {
  readonly isAuthorized: boolean;
  volume: number;
  readonly currentPlaybackTime: number;
  readonly playbackState: number;
  authorize(): Promise<string>;
  unauthorize(): Promise<void>;
  setQueue(options: { song: string; startPlaying?: boolean }): Promise<unknown>;
  play(): Promise<void>;
  pause(): void;
  stop(): void;
  addEventListener(name: string, handler: (event: { state: number }) => void): void;
}

interface MusicKitNamespace {
  configure(options: { developerToken: string; app: { name: string; build: string }; storefrontId?: string }): Promise<MusicKitInstance>;
  getInstance(): MusicKitInstance;
}

declare global {
  interface Window {
    MusicKit?: MusicKitNamespace;
  }
}

/** Zustände von MusicKit.PlaybackStates. */
export const MK_PLAYING = 2;
export const MK_PAUSED = 3;
export const MK_ENDED = 5;
export const MK_COMPLETED = 10;

const SCRIPT = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';

let loading: Promise<MusicKitNamespace> | undefined;

function loadScript(): Promise<MusicKitNamespace> {
  if (window.MusicKit) return Promise.resolve(window.MusicKit);
  loading ??= new Promise((resolve, reject) => {
    document.addEventListener('musickitloaded', () => {
      if (window.MusicKit) resolve(window.MusicKit);
    });
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.dataset.webComponents = '';
    script.addEventListener('error', () => reject(new Error('MusicKit konnte nicht geladen werden.')));
    document.head.append(script);
  });
  return loading;
}

let instance: Promise<MusicKitInstance> | undefined;

async function setUp(tokenUrl: string): Promise<MusicKitInstance> {
  try {
    const response = await fetch(tokenUrl, { credentials: 'same-origin' });
    const data = (await response.json()) as { token?: string; storefront?: string; version?: string; error?: string };
    if (!response.ok || !data.token) throw new Error(data.error ?? 'Apple Music ist nicht eingerichtet.');
    const MusicKit = await loadScript();
    return await MusicKit.configure({ developerToken: data.token, app: { name: 'MoinBeats', build: data.version ?? '1' }, storefrontId: data.storefront });
  } catch (err) {
    // Beim nächsten Mal neu versuchen
    instance = undefined;
    throw err;
  }
}

/** MusicKit einmal laden und mit dem Developer-Token vom Server einrichten. */
export function getMusicKit(tokenUrl: string): Promise<MusicKitInstance> {
  instance ??= setUp(tokenUrl);
  return instance;
}
