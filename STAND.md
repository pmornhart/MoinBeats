# Stand: MoinBeats

## Was es ist
Selbst gehostete Webseite für Streamer: Musik aus (fast) jedem Anbieter, Song-Wünsche aus dem Twitch-/Kick-Chat, „Läuft gerade“-Overlay und ein KI-DJ, dem man per Prompt Wünsche gibt („spiel was Ruhiges“). Schwesterprojekt von Moin_Julia.

## Aktueller Stand
- Version **0.12.1**: KI-DJ mit kostenlosem NVIDIA-Schlüssel (Vorlage mit Adresse + Modell, `<think>` wird entfernt, 403 = falscher Schlüssel).
- 0.12.0: Anbindung an Moin_Julia (`apps/server/src/link.ts`, `routes/link.ts`): Schlüssel `mb_…` in `link.settings`, `/api/ext/status` und `/api/ext/chat` nur mit Bearer-Schlüssel; Moin_Julia 0.78.0 reicht Musik-Befehle weiter. **Alle Bausteine B1–B12 fertig.**
- 0.11.0: Installation & Update. `proxmox/moinbeats.sh` (Host: legt LXC an, holt `install.sh`), `install.sh` (Debian/Ubuntu: Node 24 von NodeSource, Code nach `/opt/moinbeats`, Dienst `moinbeats` als Benutzer `moinbeats`, `.env` mit `MB_INSTALL=lxc`), `update.sh` → `/usr/bin/update` (Sicherung nach `data/backups`, Bau, Healthcheck, Rückfall). Update-Knopf: Server legt `data/.update-request` an, `moinbeats-update.path` startet `moinbeats-update.service` als root (kein sudo). Docker: `Dockerfile` + `docker-compose.yml` (Volume `/data`, `MB_INSTALL=docker`). Versionsprüfung gegen `VERSION` auf GitHub (`apps/server/src/system.ts`).
- 0.10.0: Overlays für OBS (`/overlay?typ=laeuft|warteschlange|hinweis&key=<Player-Schlüssel>`, Daten von `/api/play/overlay`, alle 1,5 s abgefragt). Logik in `packages/core/src/overlay.ts` (Einstellungen, „was läuft“: erst Warteschlange, dann Helfer am PC), Server `apps/server/src/overlay.ts`, Einstellungen `overlay.settings`. Seite „Overlays“ mit Live-Vorschau (`&demo=1` zeigt Beispiel-Daten).
- 0.9.0: KI-DJ (`apps/server/src/dj.ts`): Wunsch → KI-Songliste (JSON) → Suche über die Anbieter → Warteschlange (Quelle „dj“). Claude über `@anthropic-ai/sdk` (Standard `claude-opus-5-5`, effort low, JSON-Schema, Server-Fallback `fallbacks: "default"`), sonst OpenAI-kompatibles `/chat/completions`. `!dj` im Chat.
- 0.8.0: Desktop-Helfer für Windows (`desktop/MoinBeats-Helfer.ps1`, Download als .cmd mit eingetragener Adresse und Player-Schlüssel). Liest über SMTC, was am PC läuft, meldet es an `/api/play/desktop` und holt sich Befehle ab; `!song`, `!skip`, `!pause` und `!play` nutzen ihn, wenn die Warteschlange leer ist.
- 0.7.0: Chat-Bot – Twitch (OAuth, EventSub per WebSocket, Antworten über Helix), Kick (OAuth mit PKCE, Webhook mit RSA-Signaturprüfung, Antworten über /public/v1/chat), 15 Befehle mit Rechten, eigenen Namen, Wartezeit und Test-Chat im Dashboard.
- 0.6.0: Deezer (öffentliche API, Suche + Links), TIDAL (Client-Credentials, openapi v2), SoundCloud (oEmbed, nur Links); Abspielen über Einbett-Player, SoundCloud mit Widget-API, Deezer/TIDAL mit Zeitgeber nach Songlänge.
- 0.5.0: Apple Music (Developer-Token ES256 aus .p8, Katalog-Links/Suche, Abspielen mit MusicKit JS im Player-Fenster nach einmaliger Anmeldung).
- 0.4.0: Spotify (PKCE-Anmeldung, Links/Suche, „Dirigent“ startet Spotify-Songs aus der gemischten Warteschlange und erkennt das Ende, Pause/Weiter/Lautstärke).
- 0.3.0: YouTube/YouTube Music (Links per oEmbed ohne Schlüssel, Suche mit API-Schlüssel), Anbieter einschalten/einrichten, Such-Reihenfolge, Player spielt YouTube.
- 0.2.0: Warteschlange mit Regeln, eigene Musik, Player-Fenster für Browser/OBS mit geheimem Link, Live-Aktualisierung (Server-Sent Events).
- 0.1.0: Grundgerüst – Server (Fastify, SQLite in Node eingebaut), Webseite (React/Vite), Einrichtung mit Code + Passwort, Anmeldung mit Bremse gegen Passwort-Raten, Anbieter-Übersicht mit 9 Anbietern, Link-Erkennung für alle Anbieter.
- Tests: 51 Unit/API, Klick-Test 29/29, echt zusammen mit Moin_Julia geprüft; install.sh echt in Debian 13 (Docker) getestet, update.sh mit Update und Rückfall, Docker-Image gebaut und gestartet, Proxmox-Skript mit nachgestellten pct/pveam-Befehlen (Helfer-Schleife zusätzlich mit PowerShell 7 unter Linux gegen den echten Server geprüft, Windows-Teil simuliert) (`scripts/klicktest.mjs`, YouTube-/Deezer-/SoundCloud-Schritte brauchen echtes Netz).

## Offen / Nächste Schritte
- Alle Bausteine fertig. Neue Wünsche von Philip ans Ende von `FORTSCHRITT.md`.
- Von Philip echt zu testen: Proxmox-Einzeiler auf seinem Server, echte Konten (Twitch/Kick, Spotify, Apple Music, TIDAL), Desktop-Helfer unter Windows, Anbindung mit seiner Moin_Julia-Instanz.
- Philip hat die Fragen zu Server-Ort, Chat-Bot und KI-Anbieter noch nicht beantwortet. Annahme bis dahin: Webseite auf Proxmox-LXC **und** Docker, eigener Chat-Bot in MoinBeats (Anbindung an Moin_Julia später zusätzlich), KI-Anbieter wählbar.
- Philips bisheriges Tool („MrBoostLive“?) ist unbekannt – Befehlsliste von ihm erfragen und abgleichen.

## Wichtige Infos
- Start: `pnpm install && pnpm build && pnpm start` (Port 3100, `.env` siehe `.env.example`). Beim ersten Start steht der Einrichtungs-Code im Log.
- Tests: `pnpm test` · Typen: `pnpm typecheck` · Klick-Test: Server frisch mit `SETUP_CODE=TEST-1234 MB_INSTALL=lxc MB_VERSION_URL=http://127.0.0.1:3198/VERSION` starten, dann `node scripts/klicktest.mjs --url http://localhost:3101` (Cloud: `PLAYWRIGHT_BROWSERS_PATH` auf die vorhandenen Browser setzen).
- Fortschrittsseite (nach jedem Baustein aktualisieren): https://claude.ai/artifact/2u5sw1KHxmZQXr62d2BgCf
- Anbieter auf dem Server: `apps/server/src/providers/` (Schnittstelle `ProviderAdapter`, `ProviderRegistry` mit Einstellungen `provider.<id>` in der Datenbank). Neuer Anbieter = Adapter schreiben + in `app.ts` eintragen + Abspielart im `PlayerView`.
- Aufbau: `packages/core` (Anbieter, Links, Befehle – reine Logik), `apps/server` (API), `apps/web` (Webseite).
