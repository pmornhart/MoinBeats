import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { trackLabel, type QueueItem } from '@moinbeats/core';
import { api, quiet } from '../api.ts';
import { useLive, type PlayerCommand } from '../live.ts';
import { YT_ENDED, YT_PAUSED, loadYouTubeApi, type YtPlayer } from '../engines/youtube.ts';
import { EMBED_URLS, loadSoundCloudApi, soundcloudEmbedUrl } from '../engines/embeds.ts';
import { MK_COMPLETED, MK_ENDED, MK_PAUSED, getMusicKit, type MusicKitInstance } from '../engines/musickit.ts';

const REPORT_MS = 5000;
const PERCENT = 100;
const SKIP_UNPLAYABLE_MS = 3000;
const MS_PER_SECOND = 1000;
const DEFAULT_VOLUME = 70;
/** Ohne bekannte Länge (Deezer/TIDAL) wird nach dieser Zeit weitergeschaltet. */
const FALLBACK_SONG_MS = 4 * 60 * 1000;
/** Kleiner Puffer, weil der Einbett-Player erst laden muss. */
const EMBED_LOAD_MS = 4000;

/** Gemeinsame Steuerung für alle Abspielarten (Audio-Datei, YouTube …). */
interface Engine {
  play(): void;
  pause(): void;
  setVolume(volume: number): void;
  paused(): boolean;
  positionMs(): number;
}

const PLAYABLE = new Set(['local', 'youtube', 'applemusic', 'soundcloud', 'deezer', 'tidal']);
/** Läuft in einer anderen App (der Server steuert sie), das Fenster zeigt nur an. */
const REMOTE = new Set(['spotify']);

/**
 * Das Player-Fenster: läuft im Browser oder als OBS-Browserquelle (/play?key=…).
 * Spielt den aktuellen Song der Warteschlange ab und meldet, wenn er fertig ist.
 */
export function PlayerView({ playerKey }: { readonly playerKey: string }): ReactElement {
  const audio = useRef<HTMLAudioElement>(null);
  const ytBox = useRef<HTMLDivElement>(null);
  const yt = useRef<YtPlayer | null>(null);
  const ytCreating = useRef(false);
  const apple = useRef<MusicKitInstance | null>(null);
  const [embedUrl, setEmbedUrl] = useState('');
  const embedFrame = useRef<HTMLIFrameElement>(null);
  const [appleLogin, setAppleLogin] = useState(false);
  const engine = useRef<Engine | null>(null);
  const volume = useRef(DEFAULT_VOLUME);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState('');
  const q = `key=${encodeURIComponent(playerKey)}`;

  const onCommand = useCallback((command: PlayerCommand) => {
    if (command.type === 'reload') window.location.reload();
    if (command.type === 'volume') volume.current = command.value;
    const current = engine.current;
    if (!current) return;
    if (command.type === 'pause') current.pause();
    if (command.type === 'play') current.play();
    if (command.type === 'volume') current.setVolume(command.value);
  }, []);

  const { items, player, connected } = useLive(playerKey, { onCommand });
  const current = items.find((item) => item.status === 'playing');
  const hasQueued = items.some((item) => item.status === 'queued');
  const currentRef = useRef<QueueItem | undefined>(undefined);
  currentRef.current = current;

  const report = useCallback(async () => {
    const active = engine.current;
    if (!active) return;
    await quiet(api(`/api/play/report?${q}`, { paused: active.paused(), volume: volume.current, positionMs: active.positionMs() }));
  }, [q]);

  /** Song beenden – mit der ID, die beim Start galt, damit nichts doppelt weiterspringt. */
  const finish = useCallback(
    async (id: number, skipped: boolean) => {
      await quiet(api(`/api/play/ended?${q}`, { id, skipped }));
    },
    [q],
  );

  useEffect(() => {
    if (player) volume.current = player.volume;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur der erste Zustand zählt
  }, [player === undefined]);

  // Läuft nichts, aber es gibt Wünsche → Wiedergabe starten.
  useEffect(() => {
    if (started && !current && hasQueued) void quiet(api(`/api/play/start?${q}`, {}));
  }, [started, current, hasQueued, q]);

  // Neuer Song → passende Abspielart wählen.
  useEffect(() => {
    if (!started) return undefined;
    setError('');
    audio.current?.pause();
    yt.current?.pauseVideo();
    apple.current?.stop();
    setAppleLogin(false);
    setEmbedUrl('');
    engine.current = null;
    if (!current) return undefined;
    const id = current.id;
    if (REMOTE.has(current.provider)) return undefined;
    if (!PLAYABLE.has(current.provider) || (current.provider === 'local' && !current.url)) {
      setError(`${trackLabel(current)} kann dieser Player noch nicht abspielen – wird übersprungen.`);
      const timer = setTimeout(() => void finish(id, true), SKIP_UNPLAYABLE_MS);
      return () => clearTimeout(timer);
    }
    if (current.provider === 'youtube') {
      void startYouTube(current.trackId, id);
      return undefined;
    }
    if (current.provider === 'applemusic') {
      void startApple(current.trackId, id);
      return undefined;
    }
    if (current.provider === 'soundcloud') {
      setEmbedUrl(soundcloudEmbedUrl(current.trackId));
      return undefined;
    }
    const embed = EMBED_URLS[current.provider];
    if (embed) return startTimedEmbed(embed(current.trackId), current.durationMs, id);
    startAudio(`${current.url}?${q}`);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur bei neuem Song neu starten
  }, [current?.id, started]);

  const startAudio = (src: string): void => {
    const el = audio.current;
    if (!el) return;
    el.src = src;
    el.volume = volume.current / PERCENT;
    engine.current = {
      play: () => void quiet(el.play()),
      pause: () => el.pause(),
      setVolume: (value) => {
        el.volume = value / PERCENT;
      },
      paused: () => el.paused,
      positionMs: () => Math.round(el.currentTime * MS_PER_SECOND),
    };
    const play = async (): Promise<void> => {
      try {
        await el.play();
      } catch {
        setError('Der Browser hat das Abspielen blockiert – bitte einmal klicken.');
      }
    };
    void play();
  };

  /** Deezer/TIDAL: Player einbetten, Ende über die Songlänge erkennen, Pause hält den Zeitgeber an. */
  const startTimedEmbed = (src: string, durationMs: number, itemId: number): (() => void) => {
    setEmbedUrl(src);
    let remaining = (durationMs > 0 ? durationMs : FALLBACK_SONG_MS) + EMBED_LOAD_MS;
    let startedAt = Date.now();
    let paused = false;
    let timer = setTimeout(() => void finish(itemId, false), remaining);
    engine.current = {
      play: () => {
        if (!paused) return;
        paused = false;
        startedAt = Date.now();
        timer = setTimeout(() => void finish(itemId, false), remaining);
      },
      pause: () => {
        if (paused) return;
        paused = true;
        clearTimeout(timer);
        remaining -= Date.now() - startedAt;
      },
      setVolume: () => undefined,
      paused: () => paused,
      positionMs: () => Math.max(0, Date.now() - startedAt - EMBED_LOAD_MS),
    };
    return () => clearTimeout(timer);
  };

  /** SoundCloud: echte Steuerung über die Widget-API, sobald das iframe da ist. */
  const bindSoundCloud = async (): Promise<void> => {
    const frame = embedFrame.current;
    const now = currentRef.current;
    if (!frame || now?.provider !== 'soundcloud') return;
    const itemId = now.id;
    try {
      const SC = await loadSoundCloudApi();
      const widget = SC.Widget(frame);
      let paused = false;
      let position = 0;
      widget.bind(SC.Widget.Events.READY, () => {
        widget.setVolume(volume.current);
        widget.play();
      });
      widget.bind(SC.Widget.Events.FINISH, () => void finish(itemId, false));
      widget.bind(SC.Widget.Events.ERROR, () => skipLater(itemId, 'SoundCloud kann diesen Song hier nicht abspielen'));
      widget.bind(SC.Widget.Events.PLAY, (data) => {
        paused = false;
        position = data?.currentPosition ?? position;
        void report();
      });
      widget.bind(SC.Widget.Events.PAUSE, (data) => {
        paused = true;
        position = data?.currentPosition ?? position;
        void report();
      });
      engine.current = {
        play: () => widget.play(),
        pause: () => widget.pause(),
        setVolume: (value) => widget.setVolume(value),
        paused: () => paused,
        positionMs: () => {
          widget.getPosition((ms) => {
            position = ms;
          });
          return Math.round(position);
        },
      };
    } catch (err) {
      skipLater(itemId, `SoundCloud: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const skipLater = (itemId: number, message: string): void => {
    setError(`${message} – wird übersprungen.`);
    setTimeout(() => void finish(itemId, true), SKIP_UNPLAYABLE_MS);
  };

  const startApple = async (songId: string, itemId: number): Promise<void> => {
    try {
      const firstTime = apple.current === null;
      const mk = await getMusicKit(`/api/play/apple-token?${q}`);
      apple.current = mk;
      if (firstTime) {
        mk.addEventListener('playbackStateDidChange', ({ state }) => {
          const now = currentRef.current;
          if ((state === MK_ENDED || state === MK_COMPLETED) && now?.provider === 'applemusic') void finish(now.id, false);
          void report();
        });
      }
      if (currentRef.current?.id !== itemId) return;
      if (!mk.isAuthorized) {
        setAppleLogin(true);
        return;
      }
      await mk.setQueue({ song: songId });
      mk.volume = volume.current / PERCENT;
      await mk.play();
      engine.current = {
        play: () => void quiet(mk.play()),
        pause: () => mk.pause(),
        setVolume: (value) => {
          mk.volume = value / PERCENT;
        },
        paused: () => mk.playbackState === MK_PAUSED,
        positionMs: () => Math.round(mk.currentPlaybackTime * MS_PER_SECOND),
      };
    } catch (err) {
      skipLater(itemId, `Apple Music: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const appleSignIn = async (): Promise<void> => {
    const now = currentRef.current;
    try {
      await apple.current?.authorize();
      setAppleLogin(false);
      if (now?.provider === 'applemusic') await startApple(now.trackId, now.id);
    } catch {
      setError('Die Anmeldung bei Apple Music hat nicht geklappt. Bitte nochmal versuchen.');
    }
  };

  const startYouTube = async (videoId: string, itemId: number): Promise<void> => {
    const YT = await loadYouTubeApi();
    const box = ytBox.current;
    if (!box || currentRef.current?.id !== itemId) return;
    const bind = (target: YtPlayer): void => {
      target.setVolume(volume.current);
      engine.current = {
        play: () => target.playVideo(),
        pause: () => target.pauseVideo(),
        setVolume: (value) => target.setVolume(value),
        paused: () => target.getPlayerState() === YT_PAUSED,
        positionMs: () => Math.round(target.getCurrentTime() * MS_PER_SECOND),
      };
      target.playVideo();
    };
    if (yt.current) {
      yt.current.loadVideoById(videoId);
      bind(yt.current);
      return;
    }
    // Wird der Player gerade erst gebaut, übernimmt onReady den dann aktuellen Song.
    if (ytCreating.current) return;
    ytCreating.current = true;
    const inner = document.createElement('div');
    box.replaceChildren(inner);
    new YT.Player(inner, {
      videoId,
      width: '100%',
      height: '100%',
      playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
      events: {
        onReady: (event) => {
          // Erst jetzt hat das Objekt seine Methoden (playVideo, pauseVideo …).
          yt.current = event.target;
          ytCreating.current = false;
          const now = currentRef.current;
          if (now?.provider !== 'youtube') return event.target.pauseVideo();
          if (now.trackId !== videoId) event.target.loadVideoById(now.trackId);
          return bind(event.target);
        },
        onStateChange: (event) => {
          const now = currentRef.current;
          if (event.data === YT_ENDED && now?.provider === 'youtube') void finish(now.id, false);
          void report();
        },
        onError: () => {
          const now = currentRef.current;
          if (now?.provider !== 'youtube') return;
          setError('YouTube kann dieses Video hier nicht abspielen – wird übersprungen.');
          setTimeout(() => void finish(now.id, true), SKIP_UNPLAYABLE_MS);
        },
      },
    });
  };

  useEffect(() => {
    const timer = setInterval(() => void report(), REPORT_MS);
    return () => clearInterval(timer);
  }, [report]);

  const next = items.find((item) => item.status === 'queued');
  const showVideo = started && current?.provider === 'youtube';

  return (
    <div className="player-view" onClick={() => setStarted(true)}>
      <audio
        ref={audio}
        onEnded={() => current && void finish(current.id, false)}
        onError={() => current?.provider === 'local' && void finish(current.id, true)}
        onPlay={() => void report()}
        onPause={() => void report()}
      />
      {!started ? (
        <button className="primary big-start" onClick={() => setStarted(true)}>
          ▶️ Player starten
        </button>
      ) : (
        <div className="now">
          <p className="muted small">{connected ? 'Läuft gerade' : 'Verbindung wird hergestellt …'}</p>
          <h1>{current ? current.title : 'Keine Wünsche in der Warteschlange'}</h1>
          {current && <p className="artist">{current.artist}</p>}
          {current?.requestedBy && <p className="muted">gewünscht von {current.requestedBy.name}</p>}
          {current && REMOTE.has(current.provider) && <p className="muted small">🎧 Läuft in deiner Spotify-App</p>}
          {appleLogin && (
            <div className="apple-login">
              <p>Für Apple Music einmal in diesem Fenster anmelden (in OBS: Rechtsklick → „Interagieren“).</p>
              <button className="primary" onClick={() => void appleSignIn()}>
                🍎 Mit Apple Music anmelden
              </button>
            </div>
          )}
          {error && <p className="error">{error}</p>}
          {embedUrl && (
            <iframe
              key={embedUrl}
              ref={embedFrame}
              className="embed-player"
              src={embedUrl}
              title="Einbett-Player"
              allow="autoplay; encrypted-media"
              onLoad={() => void bindSoundCloud()}
            />
          )}
          {next && <p className="muted small">Als Nächstes: {trackLabel(next)}</p>}
        </div>
      )}
      <div className={showVideo ? 'yt-box' : 'yt-box hidden-video'} ref={ytBox} />
    </div>
  );
}
