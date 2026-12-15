# 01 – Grundgerüst (0.1.0)

**Datum:** 15.12.2026

## Was gebaut wurde
- pnpm-Monorepo: `packages/core` (reine Logik), `apps/server` (Fastify-API), `apps/web` (React + Vite).
- Node 24 führt den Server-TypeScript-Code direkt aus – kein Build-Schritt für den Server.
- Datenbank: SQLite, in Node eingebaut (`node:sqlite`), Datei `data/moinbeats.db`, Migrationen über `user_version`.
- Erster Start: Einrichtungs-Code (aus `SETUP_CODE` oder zufällig, steht im Log) + eigenes Passwort. Passwort mit scrypt gespeichert, Sitzungen als Hash in der Datenbank (30 Tage), Cookie `httpOnly`, über HTTPS `secure`.
- Bremse gegen Passwort-Raten: 5 Fehlversuche je Adresse, dann 15 Minuten Pause.
- Webseite: Einrichtung/Anmeldung, Seitenleiste mit allen geplanten Bereichen, Übersicht, Anbieter-Seite, Passwort ändern (meldet alle anderen Geräte ab).
- Anbieter-Katalog mit 9 Anbietern und ehrlichen Grenzen; Link-Erkennung für Spotify, Apple Music, YouTube (auch Music/Shorts/youtu.be), SoundCloud, Deezer, TIDAL.

## Warum so
- Webseite statt Windows-App (Philip: „es soll eine webseite werden“). Apple Music, YouTube, Deezer und TIDAL können direkt im Browser abspielen – der Player läuft als Browser- oder OBS-Quelle. Nur Dienste ohne Schnittstelle (Amazon Music) brauchen später den Desktop-Helfer.

## Tests
- 6 Tests (Link-Erkennung, Katalog, Einrichtung/Anmeldung/Schutz, Passwort-Bremse, Passwort ändern).
- Klick-Test im Browser: Einrichtung → Anbieter-Seite (9 Karten) → Unterseite neu laden.

![Anbieter-Seite](img/01-anbieter.png)
