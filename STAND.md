# Stand: MoinBeats

## Was es ist
Selbst gehostete Webseite für Streamer: Musik aus (fast) jedem Anbieter, Song-Wünsche aus dem Twitch-/Kick-Chat, „Läuft gerade“-Overlay und ein KI-DJ, dem man per Prompt Wünsche gibt („spiel was Ruhiges“). Schwesterprojekt von Moin_Julia.

## Aktueller Stand
- Version **0.1.0**: Grundgerüst – Server (Fastify, SQLite in Node eingebaut), Webseite (React/Vite), Einrichtung mit Code + Passwort, Anmeldung mit Bremse gegen Passwort-Raten, Anbieter-Übersicht mit 9 Anbietern, Link-Erkennung für alle Anbieter.
- Tests: 6 (Unit + API).

## Offen / Nächste Schritte
- Bausteine laut `FORTSCHRITT.md`, als Nächstes B2 Warteschlange und Player.
- Philip hat die Fragen zu Server-Ort, Chat-Bot und KI-Anbieter noch nicht beantwortet. Annahme bis dahin: Webseite auf Proxmox-LXC **und** Docker, eigener Chat-Bot in MoinBeats (Anbindung an Moin_Julia später zusätzlich), KI-Anbieter wählbar.
- Philips bisheriges Tool („MrBoostLive“?) ist unbekannt – Befehlsliste von ihm erfragen und abgleichen.

## Wichtige Infos
- Start: `pnpm install && pnpm build && pnpm start` (Port 3100, `.env` siehe `.env.example`). Beim ersten Start steht der Einrichtungs-Code im Log.
- Tests: `pnpm test` · Typen: `pnpm typecheck`.
- Aufbau: `packages/core` (Anbieter, Links, Befehle – reine Logik), `apps/server` (API), `apps/web` (Webseite).
