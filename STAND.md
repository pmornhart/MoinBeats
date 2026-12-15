# Stand: MoinBeats

## Was es ist
Selbst gehostete Webseite für Streamer: Musik aus (fast) jedem Anbieter, Song-Wünsche aus dem Twitch-/Kick-Chat, „Läuft gerade“-Overlay und ein KI-DJ, dem man per Prompt Wünsche gibt („spiel was Ruhiges“). Schwesterprojekt von Moin_Julia.

## Aktueller Stand
- Version **0.7.0**: Chat-Bot – Twitch (OAuth, EventSub per WebSocket, Antworten über Helix), Kick (OAuth mit PKCE, Webhook mit RSA-Signaturprüfung, Antworten über /public/v1/chat), 15 Befehle mit Rechten, eigenen Namen, Wartezeit und Test-Chat im Dashboard.
- 0.6.0: Deezer (öffentliche API, Suche + Links), TIDAL (Client-Credentials, openapi v2), SoundCloud (oEmbed, nur Links); Abspielen über Einbett-Player, SoundCloud mit Widget-API, Deezer/TIDAL mit Zeitgeber nach Songlänge.
- 0.5.0: Apple Music (Developer-Token ES256 aus .p8, Katalog-Links/Suche, Abspielen mit MusicKit JS im Player-Fenster nach einmaliger Anmeldung).
- 0.4.0: Spotify (PKCE-Anmeldung, Links/Suche, „Dirigent“ startet Spotify-Songs aus der gemischten Warteschlange und erkennt das Ende, Pause/Weiter/Lautstärke).
- 0.3.0: YouTube/YouTube Music (Links per oEmbed ohne Schlüssel, Suche mit API-Schlüssel), Anbieter einschalten/einrichten, Such-Reihenfolge, Player spielt YouTube.
- 0.2.0: Warteschlange mit Regeln, eigene Musik, Player-Fenster für Browser/OBS mit geheimem Link, Live-Aktualisierung (Server-Sent Events).
- 0.1.0: Grundgerüst – Server (Fastify, SQLite in Node eingebaut), Webseite (React/Vite), Einrichtung mit Code + Passwort, Anmeldung mit Bremse gegen Passwort-Raten, Anbieter-Übersicht mit 9 Anbietern, Link-Erkennung für alle Anbieter.
- Tests: 36 Unit/API, Klick-Test 24/24 (`scripts/klicktest.mjs`, YouTube-/Deezer-/SoundCloud-Schritte brauchen echtes Netz).

## Offen / Nächste Schritte
- Bausteine laut `FORTSCHRITT.md`, als Nächstes B8 Windows-Helfer (Apple-Music-App, Amazon Music, jeder Player am PC).
- Philip hat die Fragen zu Server-Ort, Chat-Bot und KI-Anbieter noch nicht beantwortet. Annahme bis dahin: Webseite auf Proxmox-LXC **und** Docker, eigener Chat-Bot in MoinBeats (Anbindung an Moin_Julia später zusätzlich), KI-Anbieter wählbar.
- Philips bisheriges Tool („MrBoostLive“?) ist unbekannt – Befehlsliste von ihm erfragen und abgleichen.

## Wichtige Infos
- Start: `pnpm install && pnpm build && pnpm start` (Port 3100, `.env` siehe `.env.example`). Beim ersten Start steht der Einrichtungs-Code im Log.
- Tests: `pnpm test` · Typen: `pnpm typecheck` · Klick-Test: Server frisch mit `SETUP_CODE=TEST-1234` starten, dann `node scripts/klicktest.mjs --url http://localhost:3101` (Cloud: `PLAYWRIGHT_BROWSERS_PATH` auf die vorhandenen Browser setzen).
- Fortschrittsseite (nach jedem Baustein aktualisieren): https://claude.ai/artifact/2u5sw1KHxmZQXr62d2BgCf
- Anbieter auf dem Server: `apps/server/src/providers/` (Schnittstelle `ProviderAdapter`, `ProviderRegistry` mit Einstellungen `provider.<id>` in der Datenbank). Neuer Anbieter = Adapter schreiben + in `app.ts` eintragen + Abspielart im `PlayerView`.
- Aufbau: `packages/core` (Anbieter, Links, Befehle – reine Logik), `apps/server` (API), `apps/web` (Webseite).
